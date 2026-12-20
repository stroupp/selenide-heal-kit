#!/usr/bin/env node
// Everything the kit can do for a page before the assistant starts, in one go:
//
//   node tools/basla.mjs --sayfa limitler [--etiket @limitler] [--entry src/pages/Limits/index.tsx]
//
//   1. finds the page's entry file in the UI project and the scenario tag, when they are not given
//   2. runs the tagged scenario and records the service answers and the screens (servis.mjs --kaydet)
//   3. has the local model draft the rules from the code (kural.mjs); the draft is kept for the assistant
//   4. prints the command to give the assistant
//
// A step that cannot run is skipped with the reason; the rest still runs. The panel's "Sayfa için
// başlat" button calls this and then opens the assistant's chat with the printed command.

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, journal, loadEnv, parseArgs, startRun, testsRoot } from './lib.mjs';
import { llmConfigured } from './llm.mjs';

loadEnv();
startRun('basla');
const settings = config();
const { options } = parseArgs();
const tools = path.dirname(fileURLToPath(import.meta.url));

if (typeof options.sayfa !== 'string' || !/^[\w-]+$/.test(options.sayfa)) {
  console.error('Kullanım: node tools/basla.mjs --sayfa <ad> [--etiket @etiket] [--entry <sayfa dosyası>]');
  process.exit(2);
}
const page = options.sayfa;
const plain = text => text.toLowerCase().replace(/[^a-z0-9]/g, '');
const steps = [];
const note = (name, state, detail) => {
  steps.push({ name, state, detail });
  console.log(`  [${state}] ${name}: ${detail}`);
};
const run = (script, args) => spawnSync(process.execPath, [path.join(tools, script), ...args], { cwd: testsRoot, stdio: 'inherit', timeout: 3600000 }).status;

function walk(dir, visit, depth = 0) {
  if (depth > 14 || !existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || ['node_modules', 'target', 'build', 'dist', 'coverage'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, visit, depth + 1);
    else visit(full);
  }
}

console.log(`SAYFA İÇİN BAŞLAT: ${page}\n`);

// ---------- 1. the entry file ----------

const uiRoot = process.env.HEAL_UI_ROOT;
let entry = typeof options.entry === 'string' ? options.entry.replace(/\\/g, '/') : undefined;
if (entry && uiRoot && !existsSync(path.resolve(uiRoot, entry))) {
  note('Giriş dosyası', 'EKSİK', `${entry} UI projesinde yok; yol UI projesinin köküne göre olmalı`);
  entry = undefined;
} else if (entry) {
  note('Giriş dosyası', 'TAMAM', entry);
} else if (!uiRoot || !existsSync(uiRoot)) {
  note('Giriş dosyası', 'EKSİK', 'UI projesinin klasörü tanımlı değil (panel: React projesinin klasörü)');
} else {
  // A source file named like the page, or the index file of a folder named like the page.
  const wanted = plain(page);
  const found = [];
  walk(uiRoot, file => {
    if (!/\.(tsx|jsx|ts|js|vue)$/.test(file) || /\.(test|spec|stories|d)\.[a-z]+$/.test(file)) return;
    const base = plain(path.basename(file).replace(/\.[a-z]+$/, ''));
    const folder = plain(path.basename(path.dirname(file)));
    const strip = name => name.replace(/(page|screen|view|container|sayfa|ekran)$/, '');
    if (strip(base) === wanted || (strip(folder) === wanted && /^(index|app|main)$/.test(base))) found.push(path.relative(uiRoot, file).replace(/\\/g, '/'));
  });
  // The page itself comes before its parts: index files first, then the shortest path.
  found.sort((a, b) => Number(/\/index\.[a-z]+$/.test(b)) - Number(/\/index\.[a-z]+$/.test(a)) || a.length - b.length);
  if (found.length === 1) {
    entry = found[0];
    note('Giriş dosyası', 'TAMAM', `${entry} (sayfa adından bulundu)`);
  } else if (found.length > 1) {
    note('Giriş dosyası', 'SEÇİN', `sayfa adına uyan ${found.length} dosya var; birini "Sayfanın giriş dosyası" alanına yazın:`);
    found.slice(0, 8).forEach(file => console.log(`            ${file}`));
  } else {
    note('Giriş dosyası', 'EKSİK', `UI projesinde "${page}" adında bir dosya ya da klasör bulunamadı; yolu "Sayfanın giriş dosyası" alanına yazın`);
  }
}

// ---------- 2. the scenario tag ----------

let tag = typeof options.etiket === 'string' ? options.etiket.trim() : undefined;
if (tag && !tag.startsWith('@')) tag = `@${tag}`;
const tags = new Set();
walk(path.join(testsRoot, settings.featureRoot), file => {
  if (!file.endsWith('.feature')) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (/^\s*@/.test(line)) line.trim().split(/\s+/).forEach(item => tags.add(item));
  }
});
if (!tag) {
  tag = [...tags].find(item => plain(item) === plain(page));
  if (tag) note('Senaryo etiketi', 'TAMAM', `${tag} (sayfa adından bulundu)`);
  else note('Senaryo etiketi', 'YOK', `"${page}" adına uyan etiket yok; kayıt atlanıyor. Sayfayı açan bir senaryo yazıp etiketini "Senaryo etiketi" alanına yazın`);
} else if (!tags.has(tag)) {
  note('Senaryo etiketi', 'EKSİK', `${tag} hiçbir .feature dosyasında yok; kayıt atlanıyor`);
  tag = undefined;
} else {
  note('Senaryo etiketi', 'TAMAM', tag);
}

// ---------- 3. recording ----------

let recorded = false;
if (tag) {
  console.log(`\n--- Servis cevapları ve ekranlar kaydediliyor (${tag}) ---`);
  recorded = run('servis.mjs', ['--kaydet', '--etiket', tag]) === 0;
  console.log('');
  note('Kayıt', recorded ? 'TAMAM' : 'EKSİK', recorded ? 'servis cevapları ve ekranlar kaydedildi' : 'senaryo koşmadı ya da kayıt boş; ayrıntı yukarıda');
}

// ---------- 4. the draft ----------

let drafted = false;
if (!entry) {
  note('Taslak kurallar', 'ATLANDI', 'giriş dosyası belli değil');
} else if (!llmConfigured()) {
  note('Taslak kurallar', 'ATLANDI', 'yerel model tanımlı değil; kuralları Copilot koddan kendisi çıkarır');
} else {
  console.log('\n--- Yerel model taslak kuralları çıkarıyor (sayfanın büyüklüğüne göre birkaç dakika sürebilir) ---');
  drafted = run('kural.mjs', ['--entry', entry, '--taze']) === 0;
  console.log('');
  note('Taslak kurallar', drafted ? 'TAMAM' : 'EKSİK', drafted ? 'çıkarıldı; Copilot aynı taslağı heal_rules (action: draft) ile alır' : 'çıkarılamadı; ayrıntı yukarıda');
}

// ---------- 5. what to give the assistant ----------

const table = path.join(testsRoot, 'is-kurallari', `${page}.md`);
const parts = [`/is-kurallari-cikar ${page}`];
if (entry) parts.push(`giriş dosyası: ${entry}`);
if (recorded) parts.push(`kayıt alındı (${tag}): heal_service (action: record) çağırma, heal_service (action: profile) ve heal_page (action: profile) ile oku`);
else if (tag) parts.push(`kayıt etiketi: ${tag}`);
if (drafted) parts.push('taslak hazır: heal_rules (action: draft) aynı taslağı verir');
if (existsSync(table)) parts.push('kural tablosu zaten var: üzerine yazmadan önce farkı göster');
const prompt = parts.join(' · ');

console.log('\nCopilot sohbetine (Agent modunda) verilecek komut:');
console.log(`  ${prompt}`);
console.log('\nSonra: kural tablosunu gözden geçirip onaylayın, ardından /is-testi-yaz ' + page);
console.log(`HEAL-BASLA komut: ${prompt}`);
journal({ tool: 'basla', entry: Boolean(entry), tag: Boolean(tag), recorded, drafted });
