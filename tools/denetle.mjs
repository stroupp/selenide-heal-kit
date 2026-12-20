#!/usr/bin/env node
// Does each scenario really test its rule? The local model reads the rule (condition, expected result)
// next to the scenario and the code of its steps, and says whether the scenario would fail if the rule
// were broken. Checks that need no model run first: a scenario without a Then step, a step without a
// definition, a Then step whose code asserts nothing.
//
//   node tools/denetle.mjs --sayfa limitler [--kural K03]
//
// Only test code and the rule table are read; no service answer, no table row.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { config, journal, loadEnv, parseArgs, startRun, testsRoot } from './lib.mjs';
import { chat, llmConfigured, parseAnswer } from './llm.mjs';
import { readRules, ruleKey, scenariosOf } from './kurallar.mjs';

loadEnv();
startRun('denetle');
const settings = config();
const { options } = parseArgs();

if (typeof options.sayfa !== 'string' || !/^[\w-]+$/.test(options.sayfa)) {
  console.error('Kullanım: node tools/denetle.mjs --sayfa <ad> [--kural K03]');
  process.exit(2);
}
const page = options.sayfa;
const table = readRules(page);
if (!table || table.rules.length === 0) {
  console.error(`is-kurallari/${page}.md yok ya da içinde kural satırı yok.`);
  process.exit(2);
}
const only = typeof options.kural === 'string' ? ruleKey(options.kural) : undefined;

// ---------- step definitions and helper methods of the test project ----------

function javaFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) javaFiles(full, out);
    else if (entry.name.endsWith('.java')) out.push(full);
  }
  return out;
}

/** The text from the first "{" at or after `from` to its matching "}". */
function block(source, from) {
  const open = source.indexOf('{', from);
  if (open < 0) return '';
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    const char = source[i];
    if (char === '"') {
      for (i++; i < source.length && source[i] !== '"'; i++) if (source[i] === '\\') i++;
    } else if (char === '{') depth++;
    else if (char === '}' && --depth === 0) return source.slice(open, i + 1);
  }
  return source.slice(open);
}

/** A Cucumber expression (or a regular expression between ^ and $) as a RegExp. */
function matcher(expression) {
  const text = expression.replace(/\\\\/g, '\\').replace(/\\"/g, '"');
  if (text.startsWith('^') || text.endsWith('$')) {
    try { return new RegExp(text); } catch { return undefined; }
  }
  const escaped = text.replace(/[.*+?^$|[\]\\]/g, '\\$&')
    .replace(/\\?\{int\}|\\?\{long\}|\\?\{short\}|\\?\{byte\}|\\?\{biginteger\}/g, '-?\\d+')
    .replace(/\{float\}|\{double\}|\{bigdecimal\}/g, '-?\\d*[.,]?\\d+')
    .replace(/\{string\}/g, '(?:"[^"]*"|\'[^\']*\')')
    .replace(/\{word\}/g, '\\S+')
    .replace(/\{[^}]*\}/g, '.*')
    .replace(/\(([^)]*)\)/g, '(?:$1)?');
  try { return new RegExp(`^${escaped}$`); } catch { return undefined; }
}

const definitions = [];
const methods = new Map(); // name -> [{ file, code }]
const sources = javaFiles(path.join(testsRoot, settings.javaTestRoot)).map(file => ({ file: path.relative(testsRoot, file).replace(/\\/g, '/'), source: readFileSync(file, 'utf8') }));
for (const { file, source } of sources) {
  for (const found of source.matchAll(/@(Given|When|Then|And|But)\(\s*"((?:[^"\\]|\\.)*)"\s*\)/g)) {
    definitions.push({ keyword: found[1], pattern: matcher(found[2]), file, code: block(source, found.index + found[0].length) });
  }
  for (const found of source.matchAll(/(?:public|protected|private|static|\s)+[\w<>\[\],.? ]+\s+(\w+)\s*\([^)]*\)\s*(?:throws [\w., ]+)?\s*\{/g)) {
    if (/^(if|for|while|switch|catch|return|new)$/.test(found[1])) continue;
    if (!methods.has(found[1])) methods.set(found[1], []);
    methods.get(found[1]).push({ file, code: block(source, found.index + found[0].length - 1) });
  }
}
const ASSERTS = /\bshould(?:Be|Have|NotBe|NotHave|Not)?\s*\(|\bassert\w*\s*\(|\bAssert\w*\.|\bverify\w*\s*\(|\bexpect\w*\s*\(|\bfail\s*\(|\bthrow new AssertionError|\bcheck\w*\s*\(|\bensure\w*\s*\(/;

function stepsOf(scenario) {
  let keyword = 'Given';
  return scenario.steps.filter(line => /^(Given|When|Then|And|But|\*|Diyelim ki|Eğer ki|O zaman|Ve|Ama)\s/i.test(line)).map(line => {
    const word = /^(\S+(?: ki)?)\s+/i.exec(line)[1];
    const text = line.slice(word.length).trim();
    if (/^(Given|Diyelim ki)$/i.test(word)) keyword = 'Given';
    else if (/^(When|Eğer ki)$/i.test(word)) keyword = 'When';
    else if (/^(Then|O zaman)$/i.test(word)) keyword = 'Then';
    const definition = definitions.find(item => item.pattern?.test(text));
    return { keyword, text, definition };
  });
}

/** The helper methods a step calls, one level deep, as far as they are in the test sources. */
function helpersOf(code, seen) {
  const out = [];
  for (const found of code.matchAll(/\b(\w+)\s*\(/g)) {
    const name = found[1];
    if (seen.has(name) || !methods.has(name) || methods.get(name).length > 2) continue;
    seen.add(name);
    for (const item of methods.get(name)) {
      const lines = item.code.split(/\r?\n/);
      out.push(`// ${item.file}: ${name}\n${lines.slice(0, 40).join('\n')}${lines.length > 40 ? '\n  // ...' : ''}`);
    }
    if (out.length >= 8) break;
  }
  return out;
}

// ---------- the review ----------

const model = llmConfigured();
const budget = Math.max(4000, Number(settings.llmCodeChars) || 24000);
const WORD = { siniyor: 'SINIYOR', zayif: 'ZAYIF', sinamiyor: 'SINAMIYOR' };
const counts = { siniyor: 0, zayif: 0, sinamiyor: 0, belirsiz: 0 };
let asked = 0;

console.log(`SENARYO DENETİMİ: ${page}${model ? '' : '   (yerel model tanımlı değil: yalnızca kural gerektirmeyen kontroller)'}\n`);
const scenarios = scenariosOf(page);
for (const rule of table.rules) {
  if (only && rule.no !== only) continue;
  const own = scenarios.filter(scenario => scenario.rules.includes(rule.no));
  if (own.length === 0) continue;
  for (const scenario of own) {
    const steps = stepsOf(scenario);
    const problems = [];
    const undefinedSteps = steps.filter(step => !step.definition);
    if (undefinedSteps.length) problems.push(`tanımı bulunamayan adım: ${undefinedSteps.map(step => `"${step.text}"`).join(', ')}`);
    const thens = steps.filter(step => step.keyword === 'Then');
    if (thens.length === 0) problems.push('Then adımı yok: senaryo hiçbir şeyi doğrulamıyor');
    const seen = new Set();
    const parts = steps.filter(step => step.definition).map(step => ({ step, helpers: helpersOf(step.definition.code, seen) }));
    const blind = parts.filter(part => part.step.keyword === 'Then' && !ASSERTS.test(part.step.definition.code) && !part.helpers.some(helper => ASSERTS.test(helper)));
    if (blind.length) problems.push(`doğrulama içermeyen Then adımı: ${blind.map(part => `"${part.step.text}"`).join(', ')}`);

    let verdict = problems.some(problem => /Then adımı yok/.test(problem)) ? 'sinamiyor' : problems.length ? 'zayif' : undefined;
    let reason = problems.join('; ');
    let advice = '';
    if (model && thens.length > 0) {
      let code = parts.map(part => `// ${part.step.keyword}: ${part.step.text}   (${part.step.definition.file})\n${part.step.definition.code}${part.helpers.length ? `\n${part.helpers.join('\n')}` : ''}`).join('\n\n');
      if (code.length > budget) code = `${code.slice(0, budget)}\n// ...(kesildi)`;
      const messages = [
        {
          role: 'system',
          content: 'Bir test mühendisine yardım ediyorsun. Sana bir iş kuralı, onu sınadığı söylenen bir Cucumber senaryosu ve senaryonun adımlarının Java kodu verilecek. '
            + 'Soru tek: kural bozulsaydı (koşul sağlandığı hâlde beklenen sonuç ekranda oluşmasaydı) bu senaryo DÜŞER miydi? '
            + 'Yalnızca JSON döndür: {"karar":"siniyor|zayif|sinamiyor","neden":"en çok iki cümle","oneri":"eksik doğrulamayı tek cümleyle yaz, yoksa boş"}. '
            + '"siniyor": senaryo koşulu kuruyor ve beklenen sonucu doğrudan doğruluyor. "zayif": ilgili ekrana bakıyor ama beklenen sonucun kendisini değil daha genel bir şeyi doğruluyor '
            + '(yalnızca sayfanın açıldığını, yalnızca öğenin var olduğunu) ya da koşulu kurmuyor. "sinamiyor": doğrulama kuralla ilgisiz. '
            + 'Kodda görmediğin bir doğrulamayı var sayma. Türkçe yaz.'
        },
        {
          role: 'user',
          content: `KURAL ${rule.no}: ${rule.rule}\nKoşul: ${rule.when || '-'}\nBeklenen sonuç: ${rule.then || '-'}\n\nSENARYO: ${scenario.name}\n${scenario.steps.join('\n')}\n\nADIMLARIN KODU:\n${code}`
        }
      ];
      asked++;
      const answer = await chat(messages, { title: `denetim ${rule.no}`, timeoutMs: 180000, maxTokens: 400 });
      const parsed = answer.ok ? parseAnswer(answer.content).json : undefined;
      const said = String(parsed?.karar ?? '').toLocaleLowerCase('tr').replace(/ı/g, 'i');
      if (WORD[said]) {
        // The model cannot make a scenario better than the checks above found it.
        const order = ['siniyor', 'zayif', 'sinamiyor'];
        verdict = verdict && order.indexOf(verdict) > order.indexOf(said) ? verdict : said;
        reason = [reason, String(parsed.neden ?? '').trim()].filter(Boolean).join('; ');
        advice = String(parsed.oneri ?? '').trim();
      } else if (!verdict) {
        reason = `yerel model kullanılabilir cevap vermedi (${answer.hint ?? 'JSON yok'})`;
      }
    }
    const key = verdict ?? 'belirsiz';
    counts[key]++;
    console.log(`${rule.no}  ${(WORD[key] ?? (model ? 'BELİRSİZ' : 'BAKILMADI')).padEnd(10)} ${rule.rule.length > 70 ? `${rule.rule.slice(0, 67)}...` : rule.rule}`);
    console.log(`       senaryo: ${scenario.name}  (${scenario.file}:${scenario.line})`);
    if (reason) console.log(`       neden: ${reason}`);
    if (advice) console.log(`       öneri: ${advice}`);
  }
}

const total = counts.siniyor + counts.zayif + counts.sinamiyor + counts.belirsiz;
if (total === 0) {
  console.log(only ? `${only} için senaryo yok.` : 'Kural numarası taşıyan senaryo yok (senaryo adının başına K.. yazın ya da @K.. etiketi verin).');
} else {
  console.log(`\nÖzet: ${total} senaryo; ${counts.siniyor} kuralını sınıyor, ${counts.zayif} zayıf, ${counts.sinamiyor} sınamıyor${counts.belirsiz ? `, ${counts.belirsiz} ${model ? 'belirsiz' : 'model olmadan bakılamadı'}` : ''}.`);
  if (counts.zayif + counts.sinamiyor > 0) console.log('ZAYIF ve SINAMIYOR olanlarda senaryonun Then adımını kuralın "beklenen sonuç" kolonunu doğrudan doğrulayacak şekilde düzeltin, sonra yeniden denetleyin.');
  console.log('Not: karar yerel modelin yorumudur; senaryoyu değiştirmeden önce nedeni kodda doğrulayın.');
}
journal({ tool: 'denetle', scenarios: total, requests: asked, ...counts });
