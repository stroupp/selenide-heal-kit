#!/usr/bin/env node
// Test data tools for business scenarios. Nothing here reads table rows.
//
//   node tools/db.mjs --yapi --db <database> --sema <schema> --tablo T1,T2
//       Table structure only: column names, types, keys. Runs the kit scenario @heal-db-schema
//       through the project's own test command, so the database is reached the same way the
//       tests reach it (TestData.Gateway). Result is cached in heal-db-yapi.json.
//   node tools/db.mjs --yapi                     what is cached so far
//   node tools/db.mjs --artik                    rows inserted by tests and not removed (count per table)
//   node tools/db.mjs --artik --temizle          remove them (runs @heal-db-cleanup)
//   node tools/db.mjs --tarifler                 named data recipes found in the test sources

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { config, journal, loadEnv, parseArgs, resolveTestCommand, runLog, startRun, testsRoot } from './lib.mjs';

loadEnv();
startRun('db');
const settings = config();
const { options } = parseArgs();
const cacheFile = path.join(testsRoot, 'heal-db-yapi.json');
const ledgerFile = path.join(testsRoot, 'heal-db-defter.jsonl');
const NAME = /^[A-Za-z0-9_$#]+$/;

if (options.tarifler) recipes();
else if (options.artik) leftovers();
else structure();

function runScenario(tag, properties) {
  const command = [resolveTestCommand(settings.testCommand), `${settings.tagArgument}${tag}`, ...properties, ...settings.extraTestArgs].join(' ');
  const result = spawnSync(command, { cwd: testsRoot, shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  runLog(`komut: ${command}\ncikis kodu: ${result.status}\n${output}`, `kit senaryosu ${tag}`);
  return { ok: result.status === 0, output };
}

function failureOf(output) {
  const known = /HEAL-DB ([\w-]+): ([^\r\n]*)/.exec(output);
  if (known) return `${known[1]}: ${known[2]}`;
  if (/UndefinedStepException|Undefined scenarios|None of the features|No features found|0 Scenarios/i.test(output)) {
    return 'kit senaryosu bulunamadı: heal-db.feature ve HealDbSteps.java test projesine kopyalanmalı (glue yolu steps paketini kapsamalı)';
  }
  return 'test komutu başarısız; ayrıntı: node tools/rapor.mjs --log son';
}

function structure() {
  const cache = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, 'utf8')) : {};
  if (typeof options.tablo === 'string') {
    const database = String(options.db ?? '');
    const schema = String(options.sema ?? '');
    const tables = options.tablo.split(',').map(name => name.trim().toUpperCase()).filter(Boolean);
    if (!database || !schema || tables.length === 0 || ![database, schema, ...tables].every(name => NAME.test(name))) {
      console.error('Kullanım: node tools/db.mjs --yapi --db <veritabanı> --sema <şema> --tablo T1,T2 (adlar yalnızca harf, rakam, _)');
      process.exit(2);
    }
    const run = runScenario('@heal-db-schema', [`-Dheal.db.database=${database}`, `-Dheal.db.schema=${schema}`, `-Dheal.db.tables=${tables.join(',')}`]);
    const outFile = path.join(testsRoot, 'target', 'flow', 'db-schema.json');
    if (!run.ok || !existsSync(outFile)) {
      console.error(`Tablo yapısı okunamadı: ${failureOf(run.output)}`);
      journal({ tool: 'db', action: 'yapi', status: 'failed', tables: tables.length });
      process.exit(1);
    }
    const fresh = JSON.parse(readFileSync(outFile, 'utf8'));
    for (const [table, info] of Object.entries(fresh.tables)) {
      cache[`${database}.${schema}.${table}`.toUpperCase()] = info;
    }
    writeFileSync(cacheFile, `${JSON.stringify(cache, null, 1)}\n`, 'utf8');
    journal({ tool: 'db', action: 'yapi', status: 'ok', tables: tables.length, empty: Object.values(fresh.tables).filter(info => info.columns.length === 0).length });
    print(Object.fromEntries(tables.map(table => [`${database}.${schema}.${table}`.toUpperCase(), fresh.tables[table] ?? { columns: [] }])));
    return;
  }
  if (Object.keys(cache).length === 0) {
    console.log('Henüz okunmuş tablo yapısı yok. Örnek: node tools/db.mjs --yapi --db <veritabanı> --sema <şema> --tablo T1,T2');
    return;
  }
  print(cache);
}

function print(tables) {
  console.log('TABLO YAPISI (yalnızca kolon adları, tipler ve anahtarlar; satır verisi yok)');
  for (const [name, info] of Object.entries(tables)) {
    console.log('');
    if (info.columns.length === 0) {
      console.log(`${name}: bulunamadı (ad ya da şema yanlış, ya da kullanıcının bu tabloyu görme yetkisi yok)`);
      continue;
    }
    console.log(`${name}`);
    for (const column of info.columns) {
      const key = column.key.includes('P') ? ' PK' : '';
      const reference = column.key.includes('R') ? ' FK' : '';
      const unique = column.key.includes('U') ? ' UNIQUE' : '';
      const length = column.length && column.length !== 'null' ? `(${column.length})` : '';
      console.log(`  ${column.name.padEnd(30)} ${`${column.type}${length}`.padEnd(22)} ${column.nullable ? 'boş olabilir' : 'ZORUNLU'}${key}${reference}${unique}`);
    }
  }
}

function leftovers() {
  if (options.temizle) {
    const run = runScenario('@heal-db-cleanup', ['-Dheal.db.clean=true']);
    const cleaned = /HEAL-DB temizlenen: (\d+)/.exec(run.output)?.[1];
    if (!run.ok || cleaned === undefined) {
      console.error(`Temizlik çalışmadı: ${failureOf(run.output)}`);
      journal({ tool: 'db', action: 'temizle', status: 'failed' });
      process.exit(1);
    }
    console.log(`Temizlenen kayıt: ${cleaned}`);
    journal({ tool: 'db', action: 'temizle', status: 'ok', cleaned: Number(cleaned) });
  }
  const lines = existsSync(ledgerFile) ? readFileSync(ledgerFile, 'utf8').split(/\r?\n/).filter(Boolean) : [];
  const perTable = new Map();
  for (const line of lines) {
    try {
      const entry = JSON.parse(line);
      const key = String(entry.table).includes('.') ? `${entry.db}.${entry.table}` : `${entry.db}.${entry.schema}.${entry.table}`;
      perTable.set(key, (perTable.get(key) ?? 0) + 1);
    } catch { /* a damaged line is counted below */ }
  }
  if (lines.length === 0) {
    console.log('Testlerden kalan kayıt yok.');
  } else {
    console.log(`Testlerden kalan kayıt: ${lines.length} (yarıda kesilen ya da temizliği başarısız olan koşulardan)`);
    for (const [table, count] of perTable) console.log(`  ${table}: ${count}`);
    if (!options.temizle) console.log('Silmek için: node tools/db.mjs --artik --temizle');
  }
  if (!options.temizle) journal({ tool: 'db', action: 'artik', left: lines.length });
}

function recipes() {
  const root = path.join(testsRoot, settings.javaTestRoot);
  const found = [];
  for (const file of walk(root)) {
    const source = readFileSync(file, 'utf8');
    if (!/TestData\.(find|findOne|insert)\(/.test(source)) continue;
    const methods = [...source.matchAll(/public\s+(?:static\s+)?[\w<>, ?\[\]]+\s+(\w+)\s*\(([^)]*)\)\s*(?:throws [\w., ]+)?\{/g)]
      .map(match => `${match[1]}(${match[2].replace(/\s+/g, ' ').trim()})`);
    found.push({ file: path.relative(root, file).replaceAll('\\', '/'), methods });
  }
  if (found.length === 0) {
    console.log('TestData kullanan sınıf yok. Veri tarifleri (adlandırılmış sorgu ve ekleme metotları) tek bir sınıfta toplanmalı, örneğin support/DataRecipes.java.');
    return;
  }
  console.log('VERİ TARİFLERİ (TestData kullanan metotlar; yeni sorgu yazmadan önce buradakileri kullan)');
  for (const { file, methods } of found) {
    console.log(`\n${file}`);
    for (const method of methods) console.log(`  ${method}`);
  }
  journal({ tool: 'db', action: 'tarifler', classes: found.length, methods: found.reduce((sum, item) => sum + item.methods.length, 0) });
}

function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap(name => {
    const entry = path.join(dir, name);
    return statSync(entry).isDirectory() ? walk(entry) : entry.endsWith('.java') ? [entry] : [];
  });
}
