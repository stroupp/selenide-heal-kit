#!/usr/bin/env node
// Runs the tests and heals missing locators.
//
//   node tools/heal.mjs [--apply] [--max 3] [--tags @cards] [--cmd "<test command>"] [-- <extra test args>]
//
// Loop: run the suite -> if a locator was not found, read the DOM snapshot written by FailureHooks ->
// pick the replacement test id -> (with --apply) patch that one line and rerun.
// Without --apply nothing is changed; the proposal is only reported.
// Changes are kept only if the run ends green; otherwise every patch is reverted.
// Any other kind of failure is classified, written to engeller.md, and left to a person.
//
// Matching is deterministic first. An LLM is asked only when the scores are ambiguous, and only if
// HEAL_LLM_ENDPOINT (OpenAI-compatible chat completions URL) is set. Optional: HEAL_LLM_MODEL, HEAL_LLM_API_KEY.
// The LLM may only choose among test ids that exist on the failed page; anything else is rejected.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ensureDir, healDir, journal, loadEnv, parseArgs, recordObstacle, testsRoot } from './lib.mjs';

loadEnv();
const { options, rest } = parseArgs();
const apply = Boolean(options.apply);
const maxRuns = Number(options.max) || 3;
const testCommand = options.cmd ?? process.env.HEAL_TEST_CMD
  ?? (existsSync(path.join(testsRoot, 'run-tests.cmd')) ? '.\\run-tests.cmd' : 'mvn -q -B test');
const testArgs = [
  '-Dheal.snapshot=always',
  ...(typeof options.tags === 'string' ? [`-Dcucumber.filter.tags=${options.tags}`] : []),
  ...rest
];
const commandLine = [testCommand, ...testArgs].join(' ');
const testSourceRoot = path.join(testsRoot, 'src', 'test', 'java');

const INTERACTIVE_TAGS = ['input', 'select', 'textarea', 'button', 'a'];
const CONTEXT_TAGS = ['label', 'legend', 'h1', 'h2', 'h3', 'h4', 'th', 'summary'];
const CONFIDENT_SCORE = 0.55;
const CONFIDENT_MARGIN = 0.15;
const KINDS = {
  input: ['input', 'textarea', 'field'],
  button: ['button', 'btn', 'submit'],
  select: ['select', 'dropdown', 'combo'],
  checkbox: ['checkbox', 'switch', 'toggle'],
  link: ['a', 'link']
};

// Failures that are not a missing locator. First match wins.
const FAILURE_KINDS = [
  ['bagimlilik-indirilemedi', /Could not (resolve dependencies|transfer artifact|find artifact)|Non-resolvable/],
  ['derleme-hatasi', /COMPILATION ERROR|cannot find symbol/],
  ['uygulama-acilmiyor', /ERR_CONNECTION_REFUSED|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION_TIMED_OUT|ERR_CERT_/],
  ['tarayici-baslamadi', /SessionNotCreatedException|Could not start a new session|DevToolsActivePort|cannot find Chrome binary|Unable to obtain: chromedriver/],
  ['tanimsiz-step', /UndefinedStepException|Undefined scenarios|You can implement (this|these) step/],
  ['belirsiz-step', /AmbiguousStepDefinitionsException|DuplicateStepDefinitionException/],
  ['tiklanamiyor', /ElementClickInterceptedException|element click intercepted/],
  ['dogrulama-hatasi', /ElementShould|Element should|expected:|AssertionError/],
  ['zaman-asimi', /TimeoutException|Timeout: /]
];

const log = [];
const originals = new Map(); // file -> content before the first patch
const patches = [];
let status = 'failed';
let lastOutput = '';
let runCount = 0;
let llmCalls = 0;
let llmUseful = 0;

for (let run = 1; run <= maxRuns; run++) {
  runCount = run;
  rmSync(healDir, { recursive: true, force: true }); // never heal from a stale snapshot
  const result = runTests();
  lastOutput = result.output;
  say(`\n## Koşu ${run}: ${result.passed ? 'GEÇTİ' : 'DÜŞTÜ'}`);

  if (result.passed) {
    status = 'passed';
    break;
  }

  const failure = parseFailure(result.output);
  if (!failure) {
    status = FAILURE_KINDS.find(([, pattern]) => pattern.test(result.output))?.[0]
      ?? (/Tests run:/.test(result.output) ? 'bilinmeyen-test-hatasi' : 'test-komutu-calismadi');
    say(`Bu bir eksik locator hatası değil (sınıf: ${status}). Healing uygulanmaz; bir kişinin bakması gerekir.`);
    break;
  }
  say(`Eksik test-id: \`${failure.testId}\`, ${failure.file ? `${rel(failure.file)}:${failure.line}` : 'kaynak satırı bulunamadı'}`);

  if (patches.at(-1)?.to === failure.testId || patches.some(patch => patch.from === failure.testId)) {
    say('Önceki yama işe yaramadı. Duruluyor.');
    status = 'yama-ise-yaramadi';
    break;
  }

  const snapshotFile = path.join(healDir, 'failed-candidates.json');
  if (!failure.file || !existsSync(snapshotFile)) {
    say('Bu hata için kaynak satırı ya da DOM dökümü yok. Duruluyor.');
    status = 'dokum-yok';
    break;
  }

  const snapshot = JSON.parse(readFileSync(snapshotFile, 'utf8'));
  const source = readFileSync(failure.file, 'utf8');
  const ranked = rank(failure.testId, snapshot.candidates, source);
  say('Adaylar (düşen sayfadaki, bu Page Object\'in henüz kullanmadığı test-id\'ler):');
  ranked.slice(0, 4).forEach(c => say(`- \`${c.testId}\` puan ${c.score.toFixed(2)} (<${c.tag}>${c.label ? `, etiket "${c.label}"` : ''}${c.shadowPath.length ? `, ${c.shadowPath.join(' > ')} içinde` : ''})`));

  let choice = decide(ranked);
  if (!choice) {
    // The rule could not decide: cut out the part of the page where the element should be.
    const snippet = buildSnippet(failure, source);
    if (snippet) {
      writeFileSync(path.join(healDir, 'snippet.txt'), `${snippet.text}\n`, 'utf8');
      say(`Sayfanın ilgili bölümü çıkarıldı (${snippet.text.length} karakter, komşular: ${snippet.anchors.join(', ') || 'yok'}): target/heal/snippet.txt`);
    }
    if (process.env.HEAL_LLM_ENDPOINT) {
      choice = await askLlm(failure, ranked, source, snippet);
    }
  }
  if (choice?.unlabelled) {
    say(`Aranan eleman sayfada duruyor ama test-id'si yok: ${choice.unlabelled}`);
    say(`Test onarılamaz; UI'a \`data-test-id="${choice.suggestedTestId}"\` eklenmeli (akışın \`sadece-id\` modu).`);
    status = 'id-eksik';
    break;
  }
  if (!choice) {
    const planned = plannedItem(failure.testId);
    if (planned) {
      say(`Bu id test-id planında var (${planned.file}:${planned.line}, <${planned.tag}>) ama sayfanın DOM'unda yok. `
        + (planned.status === 'component' ? 'Bileşen bu prop\'u DOM\'a aktarmıyor olabilir.' : 'UI yeniden derlenmemiş ya da eleman bu durumda görünmüyor olabilir.'));
      status = 'id-dom-da-yok';
      break;
    }
    say(ranked.length === 0
      ? 'Sayfada kullanılmamış test-id kalmamış: eleman kaldırılmış ya da test-id\'si hiç yok.'
      : 'Hiçbir aday diğerlerinden açıkça iyi değil. Tahmin yürütülmüyor; bir kişi karar vermeli.');
    status = 'aday-belirsiz';
    break;
  }
  say(`Öneri (${choice.by}): \`${failure.testId}\` -> \`${choice.testId}\``);

  if (!apply) {
    status = 'proposed';
    break;
  }

  const lines = source.split('\n');
  const index = failure.line - 1;
  if (!lines[index]?.includes(failure.testId)) {
    say(`${failure.line}. satırda test-id düz metin olarak geçmiyor (dinamik üretiliyor olabilir). Yama yapılmıyor.`);
    status = 'satir-eslesmedi';
    break;
  }
  if (!originals.has(failure.file)) {
    originals.set(failure.file, source);
  }
  // The same id means the same element, so every use in this Page Object is renamed together.
  const changed = [];
  for (const quote of ['"', "'"]) {
    lines.forEach((line, number) => {
      if (line.includes(`${quote}${failure.testId}${quote}`)) {
        lines[number] = line.replaceAll(`${quote}${failure.testId}${quote}`, `${quote}${choice.testId}${quote}`);
        changed.push({ number: number + 1, before: line.trim(), after: lines[number].trim() });
      }
    });
  }
  writeFileSync(failure.file, lines.join('\n'), 'utf8');
  patches.push({ file: failure.file, from: failure.testId, to: choice.testId });
  say('```diff', ...changed.flatMap(change => [`- ${change.before}   (satır ${change.number})`, `+ ${change.after}`]), '```');
}

if (status === 'failed') {
  status = 'deneme-siniri-doldu';
}
if (patches.length > 0 && status !== 'passed') {
  for (const [file, content] of originals) {
    writeFileSync(file, content, 'utf8');
  }
  say('\nKoşu yeşil bitmedi, bu yüzden bütün yamalar geri alındı. Yukarıdaki öneriler öneri olarak kalır.');
}

say(`\n**Sonuç: ${status}**${status === 'passed' && patches.length ? `, ${patches.length} locator onarıldı. Commit etmeden önce diff'i inceleyin.` : ''}`);
ensureDir(healDir);
writeFileSync(path.join(healDir, 'heal-report.md'), `# Heal raporu\n${log.join('\n')}\n`, 'utf8');

if (status !== 'passed' && status !== 'proposed') {
  recordObstacle({ step: '6-7 (koş ve onar)', kind: status, command: commandLine, detail: failureExcerpt(lastOutput) });
}
journal({
  tool: 'heal',
  tags: typeof options.tags === 'string' ? options.tags : 'hepsi',
  apply,
  status,
  runs: runCount,
  healed: status === 'passed' ? patches.map(patch => `${patch.from}>${patch.to}`) : [],
  llmCalls,
  llmUseful
});
process.exitCode = status === 'passed' ? 0 : 1;

function runTests() {
  const result = spawnSync(commandLine, { cwd: testsRoot, shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { passed: result.status === 0, output: `${result.stdout ?? ''}\n${result.stderr ?? ''}` };
}

function parseFailure(output) {
  const notFound = /Element not found \{[^}\n]*data-test-id=['"]([^'"\]]+)['"]/.exec(output);
  if (!notFound) {
    return undefined;
  }

  // First stack frame after the error that points into this project's test sources.
  const frames = output.slice(notFound.index).matchAll(/^\s*at ([\w.$]+)\.[\w$<>]+\((\w+\.java):(\d+)\)/gm);
  for (const [, className, , line] of frames) {
    const file = path.join(testSourceRoot, `${className.split('$')[0].replaceAll('.', path.sep)}.java`);
    if (existsSync(file) && !file.includes(`${path.sep}support${path.sep}`)) {
      return { testId: notFound[1], file, line: Number(line) };
    }
  }
  return { testId: notFound[1] };
}

/** The lines a person needs: the error and the project's own stack frames, not the framework's. */
function failureExcerpt(output) {
  const lines = output.split(/\r?\n/).map(line => line.trimEnd()).filter(Boolean);
  const start = lines.findIndex(line => /ERROR|Exception|Element (not found|should)|FAILED|Undefined|is not recognized/.test(line));
  const relevant = (start >= 0 ? lines.slice(start) : lines.slice(-30))
    .filter(line => !/^\s*at (org\.|java\.|jdk\.|io\.cucumber|com\.codeborne|sun\.)/.test(line))
    .filter(line => !/Re-run Maven|\[Help 1\]|For more information|cwiki\.apache|For documentation on this error|^(Build|Driver) info:/.test(line));
  return relevant.slice(0, 30).join('\n');
}

function rank(brokenId, candidates, source) {
  const brokenTokens = tokens(brokenId);
  const brokenKind = kindOf(brokenTokens.at(-1));
  return candidates
    .filter(c => c.visible && c.testId !== brokenId)
    // An id the Page Object already uses belongs to another element, so it cannot be the missing one.
    .filter(c => !source.includes(`'${c.testId}'`) && !source.includes(`"${c.testId}"`))
    .map(c => {
      const candidateTokens = tokens(c.testId);
      const shared = brokenTokens.filter(token => candidateTokens.includes(token)).length;
      const union = new Set([...brokenTokens, ...candidateTokens]).size;
      const candidateKind = kindOf(c.type) ?? kindOf(c.tag) ?? kindOf(candidateTokens.at(-1));
      const kindScore = !brokenKind || !candidateKind ? 0.5 : brokenKind === candidateKind ? 1 : 0;
      return { ...c, score: 0.6 * (shared / union) + 0.4 * kindScore };
    })
    .sort((a, b) => b.score - a.score);
}

function decide(ranked) {
  const [first, second] = ranked;
  if (first && first.score >= CONFIDENT_SCORE && first.score - (second?.score ?? 0) >= CONFIDENT_MARGIN) {
    return { testId: first.testId, by: 'kural tabanlı eşleşme' };
  }
  return undefined;
}

function isInteractive(node) {
  if (node.t === 'shadow-root') return false;
  return INTERACTIVE_TAGS.includes(node.t) || node.t.includes('-') || /^(button|checkbox|radio|switch|combobox|textbox|link|tab)$/.test(node.a.role ?? '');
}

/**
 * Cuts the relevant part out of the failed page instead of sending the whole DOM.
 * Anchors are the test ids used near the failing line that still exist on the page; the smallest
 * element containing them is where the missing element should be. Elements without a test id get
 * a ref (e1, e2...) so they can be pointed at.
 */
function buildSnippet(failure, source) {
  const treeFile = path.join(healDir, 'failed-tree.json');
  if (!existsSync(treeFile)) return undefined;
  const root = JSON.parse(readFileSync(treeFile, 'utf8'));
  const budget = Number(process.env.HEAL_SNIPPET_CHARS) || 4000;

  const parent = new Map();
  const byId = new Map();
  (function index(node, above) {
    parent.set(node, above);
    if (node.a['data-test-id']) byId.set(node.a['data-test-id'], node);
    node.c.forEach(child => index(child, node));
  })(root, undefined);

  // Test ids in the Page Object, nearest to the failing line first.
  const near = [];
  source.split('\n').forEach((line, number) => {
    for (const match of line.matchAll(/["']([a-z0-9]+(?:-[a-z0-9]+)+)["']/g)) {
      if (match[1] !== failure.testId && byId.has(match[1]) && !near.some(anchor => anchor.id === match[1])) {
        near.push({ id: match[1], distance: Math.abs(number + 1 - failure.line) });
      }
    }
  });
  near.sort((a, b) => a.distance - b.distance);
  const anchors = (near.filter(anchor => anchor.distance <= 15).length >= 2 ? near.filter(anchor => anchor.distance <= 15) : near).slice(0, 4);

  const pathTo = node => {
    const chain = [];
    for (let at = node; at; at = parent.get(at)) chain.unshift(at);
    return chain;
  };
  let region = root;
  if (anchors.length > 0) {
    const chains = anchors.map(anchor => pathTo(byId.get(anchor.id)));
    let depth = 0;
    while (chains.every(chain => chain[depth] && chain[depth] === chains[0][depth])) depth++;
    region = chains[0][depth - 1] ?? root;
  }
  const countInteractive = node => (isInteractive(node) ? 1 : 0) + node.c.reduce((sum, child) => sum + countInteractive(child), 0);
  while (parent.get(region) && countInteractive(region) < 3) {
    region = parent.get(region); // a single field is too narrow; widen to its container
  }

  const refs = new Map();
  const worthKeeping = node => isInteractive(node) || node.a['data-test-id'] || CONTEXT_TAGS.includes(node.t) || node.c.some(worthKeeping);
  const render = (node, depth, prune) => {
    if (prune && !worthKeeping(node)) return [];
    if (node.t === 'option') return [];
    const attributes = Object.entries(node.a).map(([name, value]) => `${name}="${value}"`);
    if (isInteractive(node) && !node.a['data-test-id']) {
      const ref = [...refs].find(([, known]) => known === node)?.[0] ?? `e${refs.size + 1}`;
      refs.set(ref, node);
      attributes.push(`ref="${ref}"`);
    }
    const options = node.t === 'select' ? ` options: ${node.c.filter(child => child.t === 'option').slice(0, 4).map(option => option.x).join(' | ')}` : '';
    const line = `${'  '.repeat(depth)}<${[node.t, ...attributes].join(' ')}>${node.x ? ` ${node.x}` : ''}${options}`;
    return [line, ...node.c.flatMap(child => render(child, depth + 1, prune))];
  };

  let text = render(region, 0, false).join('\n');
  if (text.length > budget) {
    refs.clear();
    text = render(region, 0, true).join('\n');
  }
  if (text.length > budget) {
    text = `${text.slice(0, budget)}\n... (kesildi)`;
  }
  return { text, refs, anchors: anchors.map(anchor => anchor.id) };
}

function describe(node) {
  const attributes = Object.entries(node.a).map(([name, value]) => `${name}="${value}"`);
  return `<${[node.t, ...attributes].join(' ')}>${node.x ? ` "${node.x}"` : ''}`;
}

async function askLlm(failure, ranked, source, snippet) {
  llmCalls++;
  const lines = source.split('\n');
  const context = lines.slice(Math.max(0, failure.line - 8), failure.line + 4).join('\n');
  const allowed = ranked.slice(0, 15).map(({ testId, tag, type, label, placeholder, text, shadowPath }) => ({ testId, tag, type, label, placeholder, text, shadowPath }));
  const body = {
    model: process.env.HEAL_LLM_MODEL ?? 'default',
    temperature: 0,
    messages: [
      {
        role: 'system',
        content: 'You repair a broken UI test locator. A test looked for an element by data-test-id and did not find it. '
          + 'Decide which element on the page is the one the test meant. Answer only JSON: {"testId": string|null, "ref": string|null, "reason": string}. '
          + 'If the element now has a different data-test-id, return that testId; it must be one of the candidates. '
          + 'If the element is on the page but has no data-test-id, return its ref (e1, e2...) from the page snippet. '
          + 'If nothing clearly fits, return both as null. Never invent an id or a selector.'
      },
      {
        role: 'user',
        content: `Missing test id: ${failure.testId}\n\nPage Object code around the failing line:\n${context}\n\n`
          + `Candidates (test ids on the page that this Page Object does not use yet):\n${JSON.stringify(allowed, null, 1)}\n\n`
          + `Page snippet around the neighbouring elements (indented outline; elements without a test id carry a ref):\n${snippet?.text ?? 'not available'}`
      }
    ]
  };
  const headers = { 'Content-Type': 'application/json' };
  if (process.env.HEAL_LLM_API_KEY) {
    headers.Authorization = `Bearer ${process.env.HEAL_LLM_API_KEY}`;
  }

  try {
    const response = await fetch(process.env.HEAL_LLM_ENDPOINT, { method: 'POST', headers, body: JSON.stringify(body) });
    const content = (await response.json()).choices?.[0]?.message?.content ?? '';
    const answer = JSON.parse(content.slice(content.indexOf('{'), content.lastIndexOf('}') + 1));
    if (allowed.some(c => c.testId === answer.testId)) {
      say(`LLM gerekçesi: ${answer.reason}`);
      llmUseful++;
      return { testId: answer.testId, by: 'LLM, sayfadaki adaylar arasından' };
    }
    if (snippet?.refs.has(answer.ref)) {
      say(`LLM gerekçesi: ${answer.reason}`);
      llmUseful++;
      return { unlabelled: describe(snippet.refs.get(answer.ref)), suggestedTestId: failure.testId };
    }
    say(`LLM geçerli bir aday seçmedi (testId: ${JSON.stringify(answer.testId)}, ref: ${JSON.stringify(answer.ref)}).`);
  } catch (error) {
    say(`LLM çağrısı başarısız: ${error.message}`);
  }
  return undefined;
}

/** The entry for this id in the test id plan, if the audit step produced one. */
function plannedItem(testId) {
  const planFile = path.join(testsRoot, 'target', 'flow', 'testid-plan.json');
  if (!existsSync(planFile)) return undefined;
  return JSON.parse(readFileSync(planFile, 'utf8')).items.find(item => (item.existing ?? item.proposed) === testId);
}

function tokens(value) {
  return value.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

function kindOf(word) {
  return Object.keys(KINDS).find(kind => KINDS[kind].includes(word));
}

function rel(file) {
  return path.relative(testsRoot, file).replaceAll('\\', '/');
}

function say(...lines) {
  for (const line of lines) {
    log.push(line);
    console.log(line);
  }
}
