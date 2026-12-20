#!/usr/bin/env node
// Rule coverage of a page: which rule of is-kurallari/<page>.md has a scenario, what its last result
// was, which rule nobody tests, and which rule rests on code that changed since the table was made.
//
//   node tools/kapsam.mjs --sayfa limitler            the report
//   node tools/kapsam.mjs --sayfa limitler --kos      run the page's scenarios first
//   node tools/kapsam.mjs --sayfa limitler --muhurle  take the code as it is now as the basis of the rules
//
// A scenario belongs to a rule when its name starts with the rule number ("K03 ...", "K03, K04 ...") or
// it carries the tag @K03. Results come from target/heal/senaryo-sonuclari.jsonl, which the kit's
// ServiceCalls.java writes after every scenario of every run.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { config, journal, loadEnv, parseArgs, resolveTestCommand, runLog, startRun, testsRoot } from './lib.mjs';
import { compareRef, fingerprint, lastResults, readRules, resultKey, ruleFile, scenariosOf, sourceRefs, tagOf } from './kurallar.mjs';

loadEnv();
startRun('kapsam');
const settings = config();
const { options } = parseArgs();

if (typeof options.sayfa !== 'string' || !/^[\w-]+$/.test(options.sayfa)) {
  console.error('Kullanım: node tools/kapsam.mjs --sayfa <ad> [--kos] [--muhurle]');
  process.exit(2);
}
const page = options.sayfa;
const table = readRules(page);
if (!table) {
  console.error(`is-kurallari/${page}.md yok. Önce kural tablosunu çıkarın: /is-kurallari-cikar ${page}`);
  process.exit(2);
}
if (table.rules.length === 0) {
  console.error(`is-kurallari/${page}.md içinde kural satırı bulunamadı (No kolonunda K01, K02 ... olmalı).`);
  process.exit(2);
}

// ---------- optional run ----------

if (options.kos) {
  const tag = tagOf(page);
  if (!tag) {
    console.error(`@${page} etiketli senaryo yok; koşulacak bir şey bulunamadı.`);
    process.exit(2);
  }
  const command = [resolveTestCommand(settings.testCommand), `${settings.tagArgument}${tag}`, ...settings.extraTestArgs].join(' ');
  process.stderr.write(`  ${tag} senaryoları koşuluyor...\n`);
  const run = spawnSync(command, { cwd: testsRoot, shell: true, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  runLog(`komut: ${command}\ncikis kodu: ${run.status}\n${run.stdout ?? ''}${run.stderr ?? ''}`, 'kapsam: test kosusu');
  console.log(`Koşu bitti (${tag}; çıkış kodu ${run.status}).\n`);
}

// ---------- the basis of the rules: fingerprints of their source lines ----------

const sealFile = path.join(path.dirname(ruleFile(page)), `${page}.kaynak.json`);
let seal;
try {
  seal = JSON.parse(readFileSync(sealFile, 'utf8'));
} catch {
  seal = undefined;
}
function makeSeal() {
  const rules = {};
  for (const rule of table.rules) {
    const refs = sourceRefs(rule.source).map(ref => ({ ...ref, ...fingerprint(ref) })).filter(ref => ref.hash);
    if (refs.length) rules[rule.no] = refs;
  }
  writeFileSync(sealFile, `${JSON.stringify({ sealedAt: new Date().toISOString().slice(0, 10), rules }, null, 1)}\n`, 'utf8');
  return { sealedAt: new Date().toISOString().slice(0, 10), rules };
}
let sealNote;
if (options.muhurle || !seal) {
  seal = makeSeal();
  sealNote = options.muhurle ? 'Kaynak satırları şimdiki hâliyle esas alındı.' : 'Kaynak satırlarının parmak izi ilk kez alındı; kod değişirse sonraki raporlar işaretler.';
}
const stale = new Map(); // rule no -> notes
for (const rule of table.rules) {
  const sealed = seal.rules[rule.no] ?? [];
  const notes = [];
  for (const ref of sourceRefs(rule.source)) {
    const before = sealed.find(item => item.file === ref.file && item.start === ref.start && item.end === ref.end);
    const name = `${ref.file}:${ref.start}${ref.end !== ref.start ? `-${ref.end}` : ''}`;
    if (!before) {
      if (!fingerprint(ref)) notes.push(`kaynak bulunamadı: ${name}`);
      else notes.push(`kaynak tabloya sonradan yazılmış: ${name} (esas almak için --muhurle)`);
      continue;
    }
    const state = compareRef(ref, before);
    if (state === 'degisti') notes.push(`KAYNAK DEĞİŞTİ: ${name}`);
    else if (state === 'yok') notes.push(`kaynak dosyası artık yok: ${name}`);
    else if (state.startsWith('tasindi')) notes.push(`kaynak taşındı: ${name} → satır ${state.split(':')[1]} (kod aynı)`);
  }
  if (notes.length) stale.set(rule.no, notes);
}

// ---------- scenarios and results ----------

const scenarios = scenariosOf(page);
const results = lastResults();
const known = new Set(table.rules.map(rule => rule.no));
const STATE = { PASSED: 'GEÇTİ', FAILED: 'DÜŞTÜ', SKIPPED: 'ATLANDI', UNDEFINED: 'ADIM TANIMSIZ', PENDING: 'BEKLİYOR', AMBIGUOUS: 'ADIM BELİRSİZ' };
const counts = { gecti: 0, dustu: 0, kosulmadi: 0, yok: 0, istenmedi: 0 };
let alteredUsed = false;
let newest = 0;

console.log(`KURAL KAPSAMI: ${page}   (${table.rules.length} kural; onay: ${table.approved ?? 'YOK'}; ${scenarios.length} senaryo)\n`);
for (const rule of table.rules) {
  const own = scenarios.filter(scenario => scenario.rules.includes(rule.no));
  const unwanted = /^hay[ıi]r/i.test(rule.test);
  const title = rule.rule.length > 70 ? `${rule.rule.slice(0, 67)}...` : rule.rule;
  let state;
  const lines = [];
  if (own.length === 0) {
    state = unwanted ? 'İSTENMEDİ' : 'TEST YOK';
    counts[unwanted ? 'istenmedi' : 'yok']++;
  } else {
    const states = own.map(scenario => {
      const result = results.get(resultKey(scenario.file, scenario.name));
      if (result) newest = Math.max(newest, result.at);
      const altered = result?.altered || scenario.tags.some(tag => /degistirilmis/i.test(tag));
      if (altered) alteredUsed = true;
      const text = result ? (STATE[result.status] ?? result.status) : 'KOŞULMADI';
      lines.push(`       ${text}${altered ? '*' : ''}  ${scenario.name}  (${scenario.file}:${scenario.line})`);
      return text;
    });
    state = states.includes('DÜŞTÜ') ? 'DÜŞTÜ' : states.every(text => text === 'GEÇTİ') ? 'GEÇTİ' : states.includes('KOŞULMADI') ? 'KOŞULMADI' : states[0];
    counts[state === 'GEÇTİ' ? 'gecti' : state === 'DÜŞTÜ' ? 'dustu' : 'kosulmadi']++;
  }
  console.log(`${rule.no}  ${state.padEnd(10)} ${title}${state === 'TEST YOK' && rule.confidence ? `   (güven: ${rule.confidence})` : ''}`);
  lines.forEach(line => console.log(line));
  (stale.get(rule.no) ?? []).forEach(note => console.log(`       ! ${note}`));
}

const wanted = table.rules.length - counts.istenmedi;
console.log(`\nÖzet: test edilecek ${wanted} kuraldan ${counts.gecti} geçti, ${counts.dustu} düştü, ${counts.kosulmadi} koşulmadı ya da bitmedi, ${counts.yok} kuralın testi yok.`
  + `${counts.istenmedi ? ` ${counts.istenmedi} kural için test istenmedi.` : ''}`);
if (newest) console.log(`Son sonuç: ${new Date(newest).toLocaleString('tr-TR')}. Güncel sonuç için: --kos`);
else if (scenarios.length) console.log('Hiç sonuç kaydı yok: senaryoları bir kez koşun (--kos). Kayıt için test projesinde güncel ServiceCalls.java gerekir.');
if (alteredUsed) console.log('* değiştirilmiş servis cevabıyla koşan senaryo: ekranın kuralını sınar, servisin o cevabı verdiğini sınamaz.');

const changed = [...stale.entries()].filter(([, notes]) => notes.some(note => /DEĞİŞTİ|artık yok/.test(note)));
if (changed.length) {
  console.log(`\nKodu değişen ${changed.length} kural: ${changed.map(([no]) => no).join(', ')}. Kaynağı açıp kuralı yeniden doğrulayın; tablo doğruysa: --muhurle`);
}
const loose = scenarios.filter(scenario => scenario.rules.length === 0);
if (loose.length) {
  console.log(`\nKural numarası taşımayan ${loose.length} senaryo (adının başına K.. yazın ya da @K.. etiketi verin):`);
  loose.slice(0, 15).forEach(scenario => console.log(`  ${scenario.name}  (${scenario.file}:${scenario.line})`));
}
const unknown = [...new Set(scenarios.flatMap(scenario => scenario.rules))].filter(no => !known.has(no));
if (unknown.length) console.log(`\nTabloda olmayan kural numarası kullanan senaryo var: ${unknown.join(', ')}`);
if (sealNote) console.log(`\n${sealNote}`);
if (!table.approved) console.log('\nKural tablosu onaylanmamış (ilk satır "Onay: evet (...)" değil).');

journal({ tool: 'kapsam', rules: table.rules.length, ...counts, changed: changed.length });
