#!/usr/bin/env node
// Status report made to be photographed.
//
//   node tools/rapor.mjs                 one-screen summary: environment, what works, what is stuck
//   node tools/rapor.mjs --engel E07     one obstacle in full
//   node tools/rapor.mjs --bilesenler    every UI component the flow met: usage, DOM shape, actions
//   node tools/rapor.mjs --bilesen Ad    one component in full: declared props, props passed, DOM, advice
//   node tools/rapor.mjs --loglar        list of the detailed run logs (R0001, R0002...)
//   node tools/rapor.mjs --log R0012     one run log, paged; "son" means the newest
//        [--sayfa 3]                     print only that page (default: the last one)
//        [--ara metin]                   only the lines that contain the text
//        [--ham]                         keep framework stack frames (dropped by default)
//   node tools/rapor.mjs --not "metin"   add a note of your own to the journal
//   node tools/rapor.mjs --sifirla       start a new journal (the old one is kept with a date suffix)
//
// The report is built from heal-gunluk.jsonl, which every script appends to. It is plain ASCII, at
// most 96 columns wide and split into pages of 38 lines, so a photo of the screen stays readable.
// It contains no source code, hosts, paths or field values. It is also written to target/rapor.html
// with a large font; open that file in a browser and photograph each page.

import { existsSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { loadCatalog, summarize } from './catalog.mjs';
import { compareWithManifest, configOverrides, configProblem, ensureDir, journal, journalFile, KIT_VERSION, logDir, obstacleFile, parseArgs, stamp, testsRoot } from './lib.mjs';

const WIDTH = 96;
const PAGE = 38;
const { options } = parseArgs();

if (typeof options.not === 'string') {
  journal({ tool: 'not', text: options.not.slice(0, 300) });
  console.log('Not eklendi.');
  process.exit(0);
}
if (options.sifirla) {
  if (existsSync(journalFile)) renameSync(journalFile, journalFile.replace(/\.jsonl$/, `-${stamp().replace(/[: ]/g, '')}.jsonl`));
  console.log('Yeni gunluk baslatildi.');
  process.exit(0);
}

const events = existsSync(journalFile)
  ? readFileSync(journalFile, 'utf8').split('\n').filter(Boolean).map(line => { try { return JSON.parse(line); } catch { return undefined; } }).filter(Boolean)
  : [];

let title = 'HEAL RAPOR';
let onlyPage;
let lines;
if (options.loglar) {
  lines = logList();
} else if (options.bilesenler) {
  title = 'BILESENLER';
  lines = componentList();
} else if (typeof options.bilesen === 'string') {
  title = 'BILESEN';
  lines = componentDetail(options.bilesen);
} else if (options.log) {
  const found = findLog(options.log === true ? 'son' : String(options.log));
  if (!found) {
    console.log('Kayit bulunamadi. Liste: node tools/rapor.mjs --loglar');
    process.exit(1);
  }
  title = 'LOG ' + found.name.replace(/\.log$/, '');
  lines = logLines(found.file);
  onlyPage = Number(options.sayfa) || 'son';
} else {
  lines = typeof options.engel === 'string' ? obstacleDetail(options.engel.toUpperCase()) : summary();
}
const pages = [];
for (let i = 0; i < lines.length; i += PAGE - 1) pages.push(lines.slice(i, i + PAGE - 1));
if (pages.length === 0) pages.push(['(bos)']);
const output = pages.map((page, index) => [
  title + '  kit ' + KIT_VERSION + '  ' + stamp() + '  olay:' + events.length + '  SAYFA ' + (index + 1) + '/' + pages.length,
  ...page
]);

const shown = onlyPage === undefined ? output : [output[Math.min(output.length, onlyPage === 'son' ? output.length : onlyPage) - 1]];
console.log(shown.map(page => page.join('\n')).join('\n' + '='.repeat(WIDTH) + '\n'));
if (onlyPage !== undefined && output.length > 1) {
  console.log('\n(' + output.length + ' sayfa var; baska sayfa: --sayfa N, satir suzme: --ara metin)');
}
writeHtml(output);

// ---------- summary ----------

function summary() {
  const out = [];
  const of = tool => events.filter(event => event.tool === tool);
  const short = time => (time ?? '').slice(5);

  // Environment, from the last doctor run.
  const doctor = of('doctor').at(-1);
  out.push(`== ORTAM ==${doctor ? ` (son kontrol ${short(doctor.t)})` : ''}`);
  if (!doctor) {
    out.push('kontrol calistirilmamis: node tools/doctor.mjs');
  } else {
    const code = { 'Node.js': 'NODE', Java: 'JAVA', Maven: 'MVN', 'Maven deposu': 'REPO', 'Selenide indirilmiş mi': 'SELENIDE', Chrome: 'CHROME', ChromeDriver: 'DRIVER', 'pom.xml': 'POM', "Hata hook'u": 'HOOK', 'Shell yardımcısı': 'SHELL', 'heal.env': 'ENV', 'UI projesi': 'UI', 'LLM modelleri': 'MODEL', 'Yerel LLM': 'LLM', 'Test koşusu': 'KOSU' };
    const state = { ok: 'OK', warn: 'UYARI', fail: 'HATA' };
    const version = detail => /s[uü]r[uü]m (\d+(?:\.\d+)*)/.exec(detail)?.[1];
    const cells = doctor.checks.map(item => [code[item.name] ?? ascii(item.name).toUpperCase(), version(item.detail), state[item.state]].filter(Boolean).join(' '));
    out.push(...wrapCells(cells));
    for (const item of doctor.checks.filter(item => item.state === 'fail')) {
      out.push(`  ! ${code[item.name] ?? item.name}: ${item.detail}`);
    }
  }

  // What was adapted on this machine: settings that differ from the defaults, and edited kit files.
  const overrides = configOverrides();
  const integrity = compareWithManifest();
  out.push('== UYARLAMA ==');
  if (configProblem()) out.push('  ! heal.config.json okunamadi: ' + configProblem());
  out.push(...wrap('ayar (varsayilandan farkli): ' + (overrides.map(([key, value]) => key + '=' + JSON.stringify(value)).join(' | ') || 'yok'), WIDTH));
  if (!integrity) {
    out.push('kit dosyalari: manifest.json yok, karsilastirilamadi');
  } else {
    const touched = integrity.changed.length + integrity.missing.length + integrity.extra.length;
    out.push('kit dosyalari: ' + (touched === 0 ? 'yayindaki ile ayni' : integrity.changed.length + ' degismis, ' + integrity.missing.length + ' eksik, ' + integrity.extra.length + ' ek') + (integrity.kit !== KIT_VERSION ? ' (manifest surumu ' + integrity.kit + ')' : ''));
    for (const item of integrity.changed.slice(0, 8)) out.push(('  ~ ' + item.file + ' +' + item.added + ' -' + item.removed + (item.originalLines ? ' eski satir ' + item.originalLines : '')).slice(0, WIDTH));
    if (integrity.missing.length) out.push(...wrap('  eksik: ' + integrity.missing.join(', '), WIDTH).slice(0, 2));
    if (integrity.extra.length) out.push(...wrap('  ek: ' + integrity.extra.join(', '), WIDTH).slice(0, 2));
  }

  const profile = of('profil').at(-1);
  out.push('== PROJE PROFILI ==' + (profile ? ' (' + short(profile.t) + ')' : ''));
  if (!profile) out.push('cikarilmamis: node tools/profil.mjs');
  else out.push(...wrapCells(Object.entries(profile.facts).map(([name, value]) => name + '=' + value)));

  const components = summarize();
  if (components.length > 0) {
    const notReached = components.filter(item => item.verified && item.reached < item.withId);
    const wrapped = components.filter(item => [...item.advice.keys()].some(text => /ic elemana|iç elemana/.test(text)));
    out.push('== BILESENLER == ' + components.length + ' tur   (ayrinti: node tools/rapor.mjs --bilesenler)');
    out.push(...wrapCells([...new Set(components.map(item => item.source))].map(source => source + ': ' + components.filter(item => item.source === source).length)));
    if (notReached.length) out.push(...wrap('  id DOM\'a ulasmayan: ' + notReached.map(item => item.name).join(', '), WIDTH).slice(0, 2));
    if (wrapped.length) out.push(...wrap('  ic elemana inmek gereken: ' + wrapped.map(item => item.name).join(', '), WIDTH).slice(0, 2));
  }

  const llmTest = of('llm-test').at(-1);
  if (llmTest) {
    out.push('== LLM TESTI == (' + short(llmTest.t) + ')');
    out.push(('sonuc=' + llmTest.status + ' | vaka=' + (llmTest.cases ?? '-') + ' | ping=' + llmTest.ping + ' | ort=' + (llmTest.avgMs ?? '-') + 'ms | model listesi=' + (llmTest.models ?? 0)
      + ' | sarma=' + ((llmTest.wrapping ?? []).join('+') || 'yok') + (llmTest.reasoningField ? ' | dusunme alani var' : '')).slice(0, WIDTH));
  }

  // Flow steps: how often each ran, how often it ended well, and the last outcome.
  out.push('== ADIMLAR ==        calisti / iyi   son sonuc');
  const row = (label, list, good, last) => {
    if (list.length === 0) return `${label.padEnd(20)} hic calismadi`;
    return `${label.padEnd(20)} ${String(list.length).padStart(4)} / ${String(list.filter(good).length).padEnd(4)}  ${short(list.at(-1).t)}  ${last(list.at(-1))}`;
  };
  out.push(row('1 DENETIM (audit)', of('audit'), () => true, e => `${e.page}: eleman=${e.total} eksik=${e.missing} adsiz=${e.unnamed} altdosya=${e.subFiles ?? '-'} bilesen=${e.components ?? '-'}`));
  out.push(row('3 ID UYGULA (apply)', of('apply'), e => e.inserted > 0, e => `${e.page}: +${e.inserted} id, atlanan=${e.skipped}`));
  out.push(row('6 KOS-ONAR (heal)', of('heal'), e => e.status === 'passed', e => `${e.tags}: ${e.status} (${e.runs} kosu)${e.missing ? ` id=${e.missing}` : ''}${e.where ? ` ${e.where}` : ''}`));
  out.push(row('7 DOGRULA (verify)', of('verify'), e => e.found === e.expected, e => `${e.page}: ${e.found}/${e.expected} id DOM'da${e.missing?.length ? ` eksik: ${e.missing.slice(0, 2).join(',')}` : ''}${e.wrapped?.length ? ` sarmali: ${e.wrapped.length}` : ''}`));

  const heals = of('heal');
  if (heals.length > 0) {
    const counts = {};
    for (const heal of heals) counts[heal.status] = (counts[heal.status] ?? 0) + 1;
    out.push('== KOS-ONAR SONUCLARI ==');
    out.push(...wrapCells(Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([status, count]) => `${status} ${count}`)));
    const healed = heals.flatMap(heal => heal.healed ?? []);
    const llmCalls = heals.reduce((sum, heal) => sum + (heal.llmCalls ?? 0), 0);
    const llmUseful = heals.reduce((sum, heal) => sum + (heal.llmUseful ?? 0), 0);
    out.push(`onarilan locator: ${healed.length} | LLM cagrisi: ${llmCalls}, ise yarayan: ${llmUseful}`);
    for (const pair of healed.slice(-3)) out.push(`  ${pair.replace('>', ' -> ')}`);
    const llmNotes = heals.flatMap(heal => heal.llm ?? []).slice(-3);
    if (llmNotes.length) out.push(`  LLM: ${llmNotes.join(' ; ')}`.slice(0, WIDTH));
  }

  // Obstacles, newest first.
  const obstacles = of('engel');
  out.push(`== ENGELLER == toplam ${obstacles.length}${obstacles.length > 6 ? ', son 6' : ''}   (ayrinti: node tools/rapor.mjs --engel E..)`);
  for (const obstacle of obstacles.slice(-6).reverse()) {
    out.push(`${obstacle.id} ${short(obstacle.t)} adim ${obstacle.step} | ${obstacle.kind}`);
    out.push(...wrap(obstacle.gist ?? '', WIDTH - 4).slice(0, 2).map(line => `    ${line}`));
    if (obstacle.tried) out.push(`    denenen: ${obstacle.tried}`.slice(0, WIDTH));
  }
  if (obstacles.length === 0) out.push('kayitli engel yok');

  const notes = of('not');
  if (notes.length > 0) {
    out.push('== NOTLAR ==');
    for (const note of notes.slice(-5)) out.push(...wrap(`${short(note.t)} ${note.text}`, WIDTH));
  }

  out.push('== SON OLAYLAR ==');
  out.push('(ayrinti: node tools/rapor.mjs --log R....)');
  for (const event of events.filter(event => event.tool !== 'not').slice(-10)) {
    out.push(`${short(event.t)} ${String(event.run ?? '').padEnd(5)} ${String(event.tool).padEnd(8)} ${eventLine(event)}`.slice(0, WIDTH));
  }
  if (events.length === 0) out.push('gunluk bos');
  return out.map(ascii);
}

function eventLine(event) {
  switch (event.tool) {
    case 'doctor': return `hata=${event.failed} uyari=${event.warned}`;
    case 'audit': return `${event.page} eksik=${event.missing} mod=${event.mode}`;
    case 'apply': return `${event.page} +${event.inserted}`;
    case 'heal': return `${event.tags} ${event.status}${event.healed?.length ? ` onarilan=${event.healed.length}` : ''}`;
    case 'verify': return `${event.page} ${event.found}/${event.expected}`;
    case 'engel': return `${event.id} ${event.kind}`;
    case 'llm-test': return `${event.status} ${event.cases ?? ''}`;
    case 'profil': return 'cikarildi';
    case 'mcp': return `${event.call} kod=${event.code} ${event.ms}ms`;
    case 'catalog': return `step=${event.steps} page=${event.pages}`;
    case 'eklenti': return `${event.status} ${event.detail ?? ''}`;
    case 'betik-hatasi': return event.gist ?? '';
    default: return [event.status, event.detail ?? event.gist].filter(Boolean).join(' ');
  }
}

// ---------- one obstacle in full ----------

function obstacleDetail(id) {
  if (!existsSync(obstacleFile)) return ['engeller.md yok'];
  const record = readFileSync(obstacleFile, 'utf8').split(/^(?=## )/m).find(part => part.startsWith(`## ${id} `));
  if (!record) return [`${id} bulunamadi`];
  return record.split(/\r?\n/)
    .filter(line => line.trim() && !line.startsWith('```'))
    .filter(line => !/^\s*at \?\./.test(line) && !/^Capabilities \{|^Session ID:|^Command: \[/.test(line))
    .flatMap(line => wrap(ascii(line.replace(/^## /, '')), WIDTH))
    .slice(0, 110);
}

// ---------- component catalog ----------

function componentList() {
  const components = summarize();
  if (components.length === 0) return ['katalog bos: once bir sayfa denetimi calistirin (node tools/audit-testids.mjs ...)'];
  const out = [];
  let source;
  for (const item of components) {
    if (item.source !== source) {
      source = item.source;
      out.push('== ' + source + ' ==');
    }
    out.push((item.name + ' [' + ([...item.kinds].join('/') || '-') + '] kullanim=' + item.usages + ' sayfa=' + item.pages.size
      + ' | id=' + item.withId + (item.verified ? ' DOM\'da=' + item.reached : ' (dogrulanmadi)')).slice(0, WIDTH));
    const props = [...item.props.entries()].sort((a, b) => b[1].count - a[1].count).map(([name, info]) => name + ':' + [...info.kinds].join('/'));
    if (props.length || item.spread) out.push(...wrap('    prop: ' + (props.join(', ') || '-') + (item.spread ? ' (+yayma)' : ''), WIDTH).slice(0, 3));
    for (const shape of item.shapes.keys()) out.push(('    DOM: ' + shape).slice(0, WIDTH));
    if (item.actions.size) out.push(('    eylem: ' + [...item.actions.entries()].map(([name, count]) => name + ' x' + count).join(', ')).slice(0, WIDTH));
    for (const advice of item.advice.keys()) out.push(...wrap('    -> ' + advice, WIDTH).slice(0, 2));
  }
  return out.map(ascii);
}

function componentDetail(wanted) {
  const catalog = loadCatalog();
  const item = summarize(catalog).find(entry => entry.name.toLowerCase() === wanted.toLowerCase() || entry.key.toLowerCase() === wanted.toLowerCase());
  if (!item) return [wanted + ' katalogda yok. Liste: node tools/rapor.mjs --bilesenler'];
  const out = ['== ' + item.name + ' (' + item.source + ') =='];
  out.push('tur: ' + ([...item.kinds].join(', ') || '-') + ' | kullanim: ' + item.usages + ' | sayfalar: ' + [...item.pages].join(', '));
  out.push('id verilen: ' + item.withId + (item.verified ? ' | DOM\'a ulasan: ' + item.reached : ' | henuz dogrulanmadi (testi kosup verify calistirin)'));
  out.push('icerik (children) ile kullanim: ' + item.children + ' | prop yayma ({...x}): ' + item.spread);

  const declared = catalog.declared[item.key];
  out.push('== KUTUPHANENIN TANIMLADIGI PROPLAR ==');
  if (!declared) out.push('aranmadi (yerel bilesen ya da custom element)');
  else if (!declared.found) out.push('bulunamadi: ' + declared.why);
  else {
    out.push('kaynak: ' + declared.from + (declared.extends ? ' | genisletir: ' + declared.extends : ''));
    for (const prop of declared.props) out.push(('  ' + prop).slice(0, WIDTH));
    if (declared.props.length === 0) out.push('  (govde bos; proplar genisletilen tipten geliyor)');
  }

  out.push('== SAYFALARDA VERILEN PROPLAR ==  (ad: deger turu x kac kez; degerler tutulmaz)');
  for (const [name, info] of [...item.props.entries()].sort((a, b) => b[1].count - a[1].count)) {
    out.push('  ' + name + ': ' + [...info.kinds].join('/') + ' x' + info.count);
  }
  if (item.props.size === 0) out.push('  (prop verilmemis)');

  out.push('== DOM\'DA NEYE DONUSUYOR ==');
  for (const [shape, count] of item.shapes) out.push(('  ' + shape + '  x' + count).slice(0, WIDTH));
  if (item.shapes.size === 0) out.push('  bilinmiyor: testi kosup verify calistirin');
  out.push('== TESTTE KULLANILAN EYLEMLER ==');
  out.push('  ' + ([...item.actions.entries()].map(([name, count]) => name + ' x' + count).join(', ') || 'yok'));
  out.push('== SONUC ==');
  for (const advice of item.advice.keys()) out.push(...wrap('  ' + advice, WIDTH));
  if (item.advice.size === 0) out.push('  henuz yok');

  const failures = events.filter(event => event.tool === 'heal' && event.failedId)
    .filter(event => Object.values(catalog.pages).some(page => (page.usages ?? []).some(usage => usage.id === event.failedId && usage.name === item.name)));
  if (failures.length) {
    out.push('== BU BILESENDE DUSEN KOSULAR ==');
    for (const event of failures.slice(-5)) out.push(('  ' + (event.t ?? '').slice(5) + ' ' + (event.run ?? '') + ' ' + event.status + ' id=' + event.failedId).slice(0, WIDTH));
  }
  return out.map(ascii);
}

// ---------- detailed run logs ----------

function logFiles() {
  if (!existsSync(logDir)) return [];
  return readdirSync(logDir).filter(name => /^R\d+-.*\.log$/.test(name)).sort();
}

function findLog(id) {
  const names = logFiles();
  const name = id.toLowerCase() === 'son' ? names.at(-1) : names.find(candidate => candidate.toUpperCase().startsWith(id.toUpperCase() + '-'));
  return name ? { name, file: path.join(logDir, name) } : undefined;
}

function logList() {
  const out = ['== KAYITLAR ==  (ac: node tools/rapor.mjs --log R....)'];
  for (const name of logFiles().slice(-60).reverse()) {
    const file = path.join(logDir, name);
    const text = readFileSync(file, 'utf8');
    const end = /# bitti: cikis kodu (\S+), sure (\S+)/.exec(text);
    const started = /^# \S+ \S+ \| ([\d-]+ [\d:]+)/.exec(text)?.[1] ?? '';
    out.push((name.replace(/\.log$/, '').padEnd(18) + ' ' + started.slice(5) + '  ' + String(Math.ceil(statSync(file).size / 1024)).padStart(5) + ' KB  '
      + String(text.split('\n').length).padStart(6) + ' satir  ' + (end ? 'kod ' + end[1] + ', ' + end[2] + ' sn' : 'bitmemis')).slice(0, WIDTH));
  }
  if (out.length === 1) out.push('kayit yok');
  return out;
}

function logLines(file) {
  let raw = readFileSync(file, 'utf8').split(/\r?\n/);
  if (!options.ham) {
    // Framework stack frames and Maven boilerplate say nothing about the project; drop them.
    raw = raw.filter(line => !/^\s*at (org\.|java\.|jdk\.|io\.cucumber|com\.codeborne|sun\.|com\.sun\.|\?\.)/.test(line)
      && !/Re-run Maven|\[Help 1\]|For more information|cwiki\.apache|For documentation on this error|^(Build|Driver|System) info:|^\s*\.\.\. \d+ more/.test(line));
  }
  if (typeof options.ara === 'string') {
    const needle = options.ara.toLowerCase();
    raw = raw.map((line, index) => [index + 1, line]).filter(([, line]) => line.toLowerCase().includes(needle)).map(([number, line]) => number + ': ' + line);
  }
  return raw.filter((line, index) => line.trim() || raw[index - 1]?.trim()).flatMap(line => wrap(ascii(line), WIDTH));
}

// ---------- formatting ----------

function ascii(text) {
  const map = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', Ç: 'C', Ğ: 'G', İ: 'I', Ö: 'O', Ş: 'S', Ü: 'U' };
  return String(text).replace(/[çğıöşüÇĞİÖŞÜ]/g, char => map[char]).replace(/\t/g, '  ').replace(/[^\x20-\x7E]/g, '?');
}

function wrap(text, width) {
  const out = [];
  let rest = String(text);
  while (rest.length > width) {
    let cut = rest.lastIndexOf(' ', width);
    if (cut < width * 0.5) cut = width;
    out.push(rest.slice(0, cut));
    rest = `  ${rest.slice(cut).trimStart()}`;
  }
  out.push(rest);
  return out;
}

function wrapCells(cells) {
  const out = [];
  let line = '';
  for (const cell of cells) {
    const next = line ? `${line} | ${cell}` : cell;
    if (next.length > WIDTH) {
      out.push(line);
      line = cell;
    } else {
      line = next;
    }
  }
  if (line) out.push(line);
  return out;
}

function writeHtml(pagesOfLines) {
  const escape = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>HEAL RAPOR</title><style>
body{margin:0;background:#fff;color:#000;font:600 clamp(13px,1.5vw,26px)/1.32 Consolas,"Courier New",monospace}
pre{margin:0;padding:14px 18px;height:100vh;box-sizing:border-box;border-bottom:3px solid #000;font:inherit;white-space:pre}
pre b{background:#000;color:#fff;font-weight:600}
</style></head><body>
${pagesOfLines.map(page => `<pre>${page.map((line, index) => (index === 0 || line.startsWith('== ') ? `<b>${escape(line.padEnd(WIDTH))}</b>` : escape(line))).join('\n')}</pre>`).join('\n')}
</body></html>`;
  const file = path.join(ensureDir(path.join(testsRoot, 'target')), 'rapor.html');
  writeFileSync(file, html, 'utf8');
  console.log(`\n(buyuk yazili surum: target/rapor.html, ${pagesOfLines.length} sayfa)`);
}
