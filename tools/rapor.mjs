#!/usr/bin/env node
// Status report made to be photographed.
//
//   node tools/rapor.mjs                 one-screen summary: environment, what works, what is stuck
//   node tools/rapor.mjs --engel E07     one obstacle in full
//   node tools/rapor.mjs --not "metin"   add a note of your own to the journal
//   node tools/rapor.mjs --sifirla       start a new journal (the old one is kept with a date suffix)
//
// The report is built from heal-gunluk.jsonl, which every script appends to. It is plain ASCII, at
// most 96 columns wide and split into pages of 38 lines, so a photo of the screen stays readable.
// It contains no source code, hosts, paths or field values. It is also written to target/rapor.html
// with a large font; open that file in a browser and photograph each page.

import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ensureDir, journal, journalFile, KIT_VERSION, obstacleFile, parseArgs, stamp, testsRoot } from './lib.mjs';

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

const lines = typeof options.engel === 'string' ? obstacleDetail(options.engel.toUpperCase()) : summary();
const pages = [];
for (let i = 0; i < lines.length; i += PAGE - 1) pages.push(lines.slice(i, i + PAGE - 1));
const output = pages.map((page, index) => [
  `HEAL RAPOR  kit ${KIT_VERSION}  ${stamp()}  olay:${events.length}  SAYFA ${index + 1}/${pages.length}`,
  ...page
]);

console.log(output.map(page => page.join('\n')).join(`\n${'='.repeat(WIDTH)}\n`));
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

  // Flow steps: how often each ran, how often it ended well, and the last outcome.
  out.push('== ADIMLAR ==        calisti / iyi   son sonuc');
  const row = (label, list, good, last) => {
    if (list.length === 0) return `${label.padEnd(20)} hic calismadi`;
    return `${label.padEnd(20)} ${String(list.length).padStart(4)} / ${String(list.filter(good).length).padEnd(4)}  ${short(list.at(-1).t)}  ${last(list.at(-1))}`;
  };
  out.push(row('1 DENETIM (audit)', of('audit'), () => true, e => `${e.page}: eleman=${e.total} eksik=${e.missing} adsiz=${e.unnamed} mod=${e.mode}`));
  out.push(row('3 ID UYGULA (apply)', of('apply'), e => e.inserted > 0, e => `${e.page}: +${e.inserted} id, atlanan=${e.skipped}`));
  out.push(row('6 KOS-ONAR (heal)', of('heal'), e => e.status === 'passed', e => `${e.tags}: ${e.status} (${e.runs} kosu)`));
  out.push(row('7 DOGRULA (verify)', of('verify'), e => e.found === e.expected, e => `${e.page}: ${e.found}/${e.expected} id DOM'da${e.missing?.length ? ` eksik: ${e.missing.slice(0, 2).join(',')}` : ''}`));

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
  for (const event of events.filter(event => event.tool !== 'not').slice(-8)) {
    out.push(`${short(event.t)} ${String(event.tool).padEnd(7)} ${eventLine(event)}`.slice(0, WIDTH));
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
    default: return '';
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
