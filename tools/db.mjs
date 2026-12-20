#!/usr/bin/env node
// Test data tools for business scenarios. Table rows are read only by --profil and --sor, and only when
// the user switched that on (db.readRows); the rows themselves are never printed.
//
//   node tools/db.mjs --yapi --db <database> --sema <schema> --tablo T1,T2
//       Table structure only: column names, types, keys. Runs the kit scenario @heal-db-schema
//       through the project's own test command, so the database is reached the same way the
//       tests reach it (TestData.Gateway). Result is cached in heal-db-yapi.json.
//   node tools/db.mjs --yapi --kaynak <name> --tablo T1,T2
//       The same, with a named source from heal.config.json (db.sources) instead of database and schema.
//   node tools/db.mjs --yapi                     what is cached so far
//   node tools/db.mjs --kaynaklar                the named sources
//   node tools/db.mjs --baglanti [--kaynak <name>]
//       Connection check: for each named source runs a query that touches no table (@heal-db-check)
//       and says whether it answered, how fast, and how many tables the schema shows.
//   node tools/db.mjs --profil --kaynak <name> --tablo T [--kolon C --deger V] [--satir N]
//       Column profile from the first rows of one table: which values each column takes, personal data cut out.
//   node tools/db.mjs --sor "<question>" --kaynak <name> --tablo T [--kolon C --deger V]
//       The local model reads sample rows and answers; only its filtered answer is printed.
//   node tools/db.mjs --durum [--sayfa <page>]   what is ready for business tests and what is missing
//   node tools/db.mjs --artik                    rows inserted by tests and not removed (count per table)
//   node tools/db.mjs --artik --temizle          remove them (runs @heal-db-cleanup)
//   node tools/db.mjs --tarifler                 named data recipes found in the test sources

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, filterAnswer, learnedNote, learnPersonal, noteValue, sealed } from './kisisel.mjs';
import { config, journal, loadEnv, parseArgs, resolveTestCommand, runLog, startRun, testsRoot, mavenRepositories } from './lib.mjs';
import { chat, llmConfigured } from './llm.mjs';

loadEnv();
startRun('db');
const settings = config();
const { options } = parseArgs();
const cacheFile = path.join(testsRoot, 'heal-db-yapi.json');
const ledgerFile = path.join(testsRoot, 'heal-db-defter.jsonl');
const NAME = /^[A-Za-z0-9_$#]+$/;
// Direct mode: no project gateway is named and a tnsnames.ora (or a JDBC address) is given. The kit
// then reads structure and checks connections with its own read-only probe, outside the test project.
// A folder is accepted too: the file in it is tnsnames.ora.
if (process.env.HEAL_TNS_FILE && existsSync(process.env.HEAL_TNS_FILE) && statSync(process.env.HEAL_TNS_FILE).isDirectory()) {
  process.env.HEAL_TNS_FILE = path.join(process.env.HEAL_TNS_FILE, 'tnsnames.ora');
}
const directMode = !settings.db.gatewayClass && Boolean(process.env.HEAL_TNS_FILE || process.env.HEAL_DB_JDBC_URL);

if (typeof options.sor === 'string') await tableAsk(options.sor);
else if (options.profil) await tableProfile();
else if (options.baglanti) connections();
else if (options.durum) status();
else if (options.kaynaklar) sources();
else if (options.tarifler) recipes();
else if (options.artik) leftovers();
else structure();

function runScenario(tag, properties) {
  const command = [resolveTestCommand(settings.testCommand), `${settings.tagArgument}${tag}`, ...properties, ...settings.extraTestArgs].join(' ');
  const result = spawnSync(command, { cwd: testsRoot, shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  runLog(`komut: ${command}\ncikis kodu: ${result.status}\n${output}`, `kit senaryosu ${tag}`);
  return { ok: result.status === 0, output };
}

/** The JDBC driver jar for the probe: the one named in heal.env, otherwise the newest in the local Maven repository. */
function driverJar() {
  const named = process.env.HEAL_DB_DRIVER_JAR;
  if (named) return existsSync(named) ? named : undefined;
  const h2 = settings.db.dialect === 'h2';
  const pattern = h2 ? /^h2-.*\.jar$/ : /^ojdbc\d*[\w.-]*\.jar$/;
  // Where a driver usually is: Maven's repository (the folder settings.xml names, then the default one),
  // the Oracle client, the project's own lib folders.
  const places = [
    ...mavenRepositories().map(repository => path.join(repository, 'com', h2 ? 'h2database' : 'oracle')),
    ...(h2 ? [] : [process.env.ORACLE_HOME && path.join(process.env.ORACLE_HOME, 'jdbc', 'lib'), process.env.ORACLE_HOME]),
    path.join(testsRoot, 'lib'), path.join(testsRoot, 'libs'), path.join(testsRoot, 'target', 'dependency')
  ];
  for (const place of places) {
    if (!place || !existsSync(place)) continue;
    const found = walkAll(place, 6).filter(file => pattern.test(path.basename(file)) && !/sources|javadoc/.test(file)).sort().pop();
    if (found) return found;
  }
  return undefined;
}

/** Runs the kit's read-only probe (tools/db/HealDbProbe.java) with the JDK; nothing touches the test project. */
function runProbe(args) {
  const jar = driverJar();
  if (!jar) {
    return { ok: false, output: 'HEAL-DB hata: db-hatasi: JDBC sürücüsü (.jar) bulunamadı. Panelde "JDBC sürücüsü (.jar)" alanına ojdbc dosyasının tam yolunu yazın' };
  }
  const java = process.env.HEAL_JAVA_HOME ? path.join(process.env.HEAL_JAVA_HOME, 'bin', 'java') : 'java';
  const probe = path.join(path.dirname(fileURLToPath(import.meta.url)), 'db', 'HealDbProbe.java');
  const result = spawnSync(java, ['-cp', jar, probe, ...args], {
    cwd: testsRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 120000,
    env: { ...process.env, HEAL_DB_ALLOWED: (settings.db.allowedDatabases ?? []).join(','), HEAL_DB_DIALECT: settings.db.dialect ?? 'oracle' }
  });
  if (result.error) {
    return { ok: false, output: 'HEAL-DB hata: db-hatasi: java çalıştırılamadı (Java 11 ya da üstü gerekir; panelde "Java 17 klasörü")' };
  }
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  runLog(`sonda: ${args[0]}\ncikis kodu: ${result.status}\n${output.replace(/HEAL-DB (yapi|satirlar) .*/, 'HEAL-DB $1 (cikti kayda yazilmadi)')}`, `veritabani sondasi ${args[0]}`);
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
    const source = typeof options.kaynak === 'string' ? (settings.db.sources ?? []).find(item => item.name.toLowerCase() === options.kaynak.toLowerCase()) : undefined;
    if (typeof options.kaynak === 'string' && !source) {
      console.error(`"${options.kaynak}" adlı veri kaynağı yok. Tanımlı kaynaklar: ${(settings.db.sources ?? []).map(item => item.name).join(', ') || 'yok'}. Panelde "Veri kaynakları" alanına ekleyin.`);
      process.exit(2);
    }
    const database = String(source?.database ?? options.db ?? '');
    const schema = String(source?.schema ?? options.sema ?? '');
    const tables = options.tablo.split(',').map(name => name.trim().toUpperCase()).filter(Boolean);
    if (!database || !schema || tables.length === 0 || ![database, schema, ...tables].every(name => NAME.test(name))) {
      console.error('Kullanım: node tools/db.mjs --yapi --db <veritabanı> --sema <şema> --tablo T1,T2 (adlar yalnızca harf, rakam, _)');
      process.exit(2);
    }
    let fresh;
    if (directMode) {
      // Read by the kit's own probe; the test project is not involved.
      const run = runProbe(['schema', database, schema, tables.join(',')]);
      const found = /HEAL-DB yapi (\{.*\})/.exec(run.output);
      if (found) fresh = JSON.parse(found[1]);
      else console.error(`Tablo yapısı okunamadı: ${failureOf(run.output)}`);
    } else {
      const run = runScenario('@heal-db-schema', [`-Dheal.db.database=${database}`, `-Dheal.db.schema=${schema}`, `-Dheal.db.tables=${tables.join(',')}`]);
      const outFile = path.join(testsRoot, 'target', 'flow', 'db-schema.json');
      if (run.ok && existsSync(outFile)) fresh = JSON.parse(readFileSync(outFile, 'utf8'));
      else console.error(`Tablo yapısı okunamadı: ${failureOf(run.output)}`);
    }
    if (!fresh) {
      journal({ tool: 'db', action: 'yapi', status: 'failed', tables: tables.length, direct: directMode });
      process.exit(1);
    }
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

// ---------- sample rows: column profile and questions to the local model ----------

/** Reads the first rows of the table named on the command line. Exits with a message when it may not or cannot. */
async function sampleRows(limit) {
  if (settings.db.readRows !== true) {
    console.error('Tablolardan örnek kayıt okumak kapalı. Açmak için panelde "Tablolardan örnek kayıt okunsun" alanına evet yazın '
      + '(heal.config.json: db.readRows). Kit ilk satırları okur; asistana yalnızca kişisel verisi çıkarılmış kolon profili ya da yerel modelin süzülmüş cevabı gösterilir.');
    process.exit(2);
  }
  if (!directMode) {
    console.error('Örnek kayıt okuma yalnızca doğrudan bağlantıda çalışır (panel: tnsnames.ora dosyası dolu, "Gateway sınıfı" boş).');
    process.exit(2);
  }
  const source = typeof options.kaynak === 'string' ? (settings.db.sources ?? []).find(item => item.name.toLowerCase() === options.kaynak.toLowerCase()) : undefined;
  if (typeof options.kaynak === 'string' && !source) {
    console.error(`"${options.kaynak}" adlı veri kaynağı yok. Tanımlı kaynaklar: ${(settings.db.sources ?? []).map(item => item.name).join(', ') || 'yok'}.`);
    process.exit(2);
  }
  const database = String(source?.database ?? options.db ?? '');
  const schema = String(source?.schema ?? options.sema ?? '');
  const table = typeof options.tablo === 'string' ? options.tablo.trim().toUpperCase() : '';
  const column = typeof options.kolon === 'string' ? options.kolon.trim().toUpperCase() : undefined;
  const value = options.deger === undefined || options.deger === true ? undefined : String(options.deger);
  if (!database || !schema || !table || ![database, schema, table, column ?? 'X'].every(name => NAME.test(name)) || (column === undefined) !== (value === undefined)) {
    console.error('Kullanım: node tools/db.mjs --profil|--sor "<soru>" --kaynak <ad> --tablo <TEK_TABLO> [--kolon <KOLON> --deger <değer>] [--satir <adet>]');
    process.exit(2);
  }
  const run = runProbe(['rows', database, schema, table, String(limit), ...(column ? [column, value] : [])]);
  const found = /HEAL-DB satirlar (\{.*\})/.exec(run.output);
  const name = `${database}.${schema}.${table}`.toUpperCase();
  if (!found) {
    console.error(`Tablo okunamadı: ${failureOf(run.output)}`);
    journal({ tool: 'db', action: 'satir', status: 'failed' });
    process.exit(1);
  }
  const data = JSON.parse(found[1]);
  const filter = column ? `${column} = ${value}` : undefined;
  if (data.rows.length === 0) {
    console.log(`${name}: ${filter ? `"${filter}" koşuluna uyan satır yok` : 'tabloda satır yok'} (ya da kullanıcının bu tabloyu okuma yetkisi yok).`);
    journal({ tool: 'db', action: 'satir', status: 'empty' });
    process.exit(0);
  }
  // Each column described the same way a field of a service answer is; the table name is the parent of the column.
  // The local model, when allowed, first looks for personal data columns the rules missed.
  const scanned = await learnPersonal(data.columns.map((columnName, index) => ({ path: `${table}.${columnName}`, values: data.rows.map(row => row[index]) })));
  const columns = data.columns.map((columnName, index) => {
    const field = { types: new Set(), values: [], sizes: [] };
    for (const row of data.rows) {
      const cell = row[index];
      field.types.add(cell === null ? 'boş' : typeof cell === 'number' ? 'sayı' : /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?)?$/.test(cell) ? 'tarih' : 'metin');
      if (cell !== null) field.values.push(cell);
    }
    return { name: columnName, filled: field.values.length, ...describe(`${table}.${columnName}`, field) };
  });
  return { name, table, filter, data, columns, scanned };
}

async function tableProfile() {
  const limit = Math.max(1, Math.min(500, Number(options.satir) || 200));
  const sample = await sampleRows(limit);
  const total = sample.data.rows.length;
  console.log(`TABLO PROFİLİ ${sample.name} (${total === limit ? `ilk ${total} satır` : `${total} satır`}${sample.filter ? `, koşul: ${sample.filter}` : ''}; satırlar gösterilmez, kişisel veri kolonları gizlidir)`);
  const width = Math.min(34, Math.max(...sample.columns.map(column => column.name.length)));
  for (const column of sample.columns) {
    const empty = total - column.filled;
    console.log(`  ${column.name.padEnd(width)}  ${column.type.padEnd(20)} ${column.filled === 0 ? 'hep boş' : column.text}${empty > 0 && column.filled > 0 ? `   (${empty} satırda boş)` : ''}`);
  }
  const note = learnedNote(sample.scanned);
  if (note) console.log(`\n${note}`);
  console.log('\nBu bir örnektir: tablonun tamamı değil. Kolonların birlikte nasıl dolduğunu sormak için: --sor "<soru>" (yerel model okur).');
  journal({ tool: 'db', action: 'profil', status: 'ok', rows: total, columns: sample.columns.length, hidden: sample.columns.filter(column => column.hidden).length, filtered: Boolean(sample.filter) });
}

async function tableAsk(question) {
  if (settings.service.askLocalLlm !== true) {
    console.error('Yerel modele soru sormak kapalı. Açmak için panelde "Veriyi yerel LLM yorumlasın" alanına evet yazın (heal.config.json: service.askLocalLlm).');
    process.exit(2);
  }
  if (!llmConfigured()) {
    console.error('Yerel LLM adresi tanımlı değil (panel: Yerel LLM adresi).');
    process.exit(2);
  }
  const sample = await sampleRows(Math.max(1, Math.min(500, Number(options.satir) || 100)));
  // As many rows as fit the character budget, one JSON array per line under a header line.
  const budget = Number(settings.service.llmChars) || 12000;
  const lines = [JSON.stringify(sample.data.columns)];
  let used = lines[0].length;
  let sent = 0;
  for (const row of sample.data.rows) {
    const line = JSON.stringify(row);
    if (used + line.length > budget) break;
    lines.push(line);
    used += line.length;
    sent++;
  }
  const messages = [
    {
      role: 'system',
      content: 'Bir test mühendisine yardım ediyorsun. Sana bir veritabanı tablosundan örnek satırlar verilecek: ilk satır kolon adları, sonraki her satır bir kayıt. '
        + 'Soruyu yalnızca bu veriye dayanarak, Türkçe ve kısa cevapla. Kolonlara adlarıyla, kodlara değerleriyle değin; kaç satırda görüldüğünü söyle. '
        + 'Amaç test verisinin nasıl olması gerektiğini anlamak: hangi kolon hangi değerleri alıyor, hangi kolonlar birlikte doluyor, bir durumdaki kayıt nasıl görünüyor. '
        + 'Tip, kod, durum, tutar, tarih ve müşteri no, hesap no gibi iç numaraları geldiği gibi yaz. Kişi adı, telefon, e-posta, IBAN, adres, kimlik no, kart no ve doğum tarihi gibi değerleri ASLA yazma. '
        + 'Bu bir örnektir, tablonun tamamı değil: "hiç yok" deme, "örnekte yok" de. Veride olmayan bir şeyi tahmin etme.'
    },
    { role: 'user', content: `Soru: ${question}\n\nTablo: ${sample.table}${sample.filter ? ` (koşul: ${sample.filter})` : ''}\n${lines.join('\n')}` }
  ];
  const answer = await chat(messages, { title: 'tablo yorumu', timeoutMs: 180000, logRequest: `soru: ${question}\n(satirlar kayda yazilmadi; ${sent} satir, ${used} karakter)`, logResponse: false });
  if (!answer.ok) {
    console.error(`Yerel model cevap vermedi: ${answer.hint ?? `HTTP ${answer.status}`}`);
    journal({ tool: 'db', action: 'sor', status: 'failed' });
    process.exit(1);
  }
  const bag = { secrets: new Set(), visible: new Set() };
  sample.columns.forEach((column, index) => sample.data.rows.forEach(row => noteValue(bag, row[index], column.hidden)));
  const filtered = filterAnswer(answer.content, sealed(bag));
  console.log(`YEREL MODELİN YORUMU (${sample.name}, ${sent} satır okundu${sent < sample.data.rows.length ? '; kalanı bütçeye sığmadı' : ''}${filtered.cut ? `; ${filtered.cut} gizli değer cevaptan çıkarıldı` : ''})`);
  console.log(filtered.text);
  console.log('\nNot: bu bir modelin örnek satırlardan çıkardığı yorumdur. Test verisini buna göre kurarken zorunlu kolonları tablo yapısından doğrulayın.');
  journal({ tool: 'db', action: 'sor', status: 'ok', rows: sent, chars: used, cut: filtered.cut, ms: answer.ms });
}

/** Tries every named source (or one) through the project's own test command and gateway. */
function connections() {
  const all = settings.db.sources ?? [];
  const wanted = typeof options.kaynak === 'string' ? all.filter(item => item.name.toLowerCase() === options.kaynak.toLowerCase()) : all;
  if (wanted.length === 0) {
    console.error(all.length === 0
      ? 'Denenecek veri kaynağı yok. Panelde "Veri kaynakları" alanına ad=VERITABANI.SEMA biçiminde ekleyip kaydedin.'
      : `"${options.kaynak}" adlı veri kaynağı yok. Tanımlı kaynaklar: ${all.map(item => item.name).join(', ')}`);
    process.exit(2);
  }
  if (!wanted.every(item => /^[\w-]+$/.test(item.name) && NAME.test(item.database) && NAME.test(item.schema))) {
    console.error('Kaynak adları ve veritabanı/şema adları yalnızca harf, rakam, _ içermeli.');
    process.exit(2);
  }
  const targets = wanted.map(item => `${item.name}=${item.database}.${item.schema}`).join(',');
  console.log(`VERİTABANI BAĞLANTISI (${wanted.length} kaynak; ${directMode ? 'tnsnames.ora ile doğrudan, salt okunur' : 'projenin test komutu ve gateway sınıfı üzerinden'}, tabloya dokunmadan)`);
  const run = directMode ? runProbe(['check', targets]) : runScenario('@heal-db-check', [`"-Dheal.db.check=${targets}"`]);
  const results = new Map([...run.output.matchAll(/HEAL-DB baglanti ([\w-]+): (tamam|hata) ([^\r\n]*)/g)].map(match => [match[1].toLowerCase(), { ok: match[2] === 'tamam', detail: match[3] }]));
  if (results.size === 0) {
    console.error(`Bağlantı denenemedi: ${failureOf(run.output)}`);
    journal({ tool: 'db', action: 'baglanti', status: 'not-run', sources: wanted.length });
    process.exit(1);
  }
  let failed = 0;
  for (const item of wanted) {
    const result = results.get(item.name.toLowerCase());
    if (!result) {
      failed++;
      console.log(`  [HATA]  ${item.name}: sonuç gelmedi`);
    } else if (result.ok) {
      const [, millis, tables] = /(\d+) ms, tablo (\S+)/.exec(result.detail) ?? [];
      const note = tables === '0' ? '  (UYARI: şemada görünen tablo yok; şema adı yanlış ya da görme yetkisi yok)'
        : tables === '?' ? '  (tablo sayısı okunamadı: sözlük görünümlerini okuma yetkisi olmayabilir)' : '';
      console.log(`  [TAMAM] ${item.name}: bağlandı, ${millis} ms, şemada görünen tablo: ${tables}${note}`);
    } else {
      failed++;
      console.log(`  [HATA]  ${item.name}: ${result.detail}`);
      console.log(`          -> ${/^izin-yok/.test(result.detail) ? 'Veritabanı adını panelde "İzinli test veritabanları" alanına ekleyin.'
        : /gatewayClass|gateway sinifi/.test(result.detail) ? 'Veri katmanı kurulmamış: Copilot\'a /veri-kurulumu yazın.'
        : /sifresi bos|tnsnames|surucusu/.test(result.detail) ? 'Paneldeki ilgili alanı doldurup kaydedin.'
        : 'ORA- koduna bakın: kullanıcı/şifre (01017), takma ad ya da servis (12154, 12514), ağ ya da VPN (12170, 12541).'}`);
    }
  }
  console.log(failed === 0 ? 'Bütün kaynaklara bağlanıldı.' : `${failed} kaynağa bağlanılamadı.`);
  journal({ tool: 'db', action: 'baglanti', status: failed === 0 ? 'ok' : 'failed', sources: wanted.length, failed });
  if (failed > 0) process.exit(1);
}

function sources() {
  const list = settings.db.sources ?? [];
  if (list.length === 0) {
    console.log('Tanımlı veri kaynağı yok. Panelde "Veri kaynakları" alanına ad=VERITABANI.SEMA biçiminde ekleyin (heal.config.json: db.sources).');
    return;
  }
  console.log('VERİ KAYNAKLARI (Java: TestData.find("<ad>", sql); araç: --kaynak <ad>)');
  for (const item of list) {
    const allowed = (settings.db.allowedDatabases ?? []).some(name => name.toLowerCase() === String(item.database).toLowerCase());
    console.log(`  ${String(item.name).padEnd(20)} ${item.database}.${item.schema}${allowed ? '' : '   (UYARI: veritabanı izinli listede değil)'}`);
  }
}

/** Readiness for business tests, in the order the steps are done. */
function status() {
  const javaRoot = path.join(testsRoot, settings.javaTestRoot);
  const javaFiles = walk(javaRoot);
  const read = file => readFileSync(file, 'utf8');
  const testData = javaFiles.find(file => path.basename(file) === 'TestData.java');
  const dbSteps = javaFiles.find(file => /TestData\.cleanup\(\)/.test(read(file)));
  const feature = walkAll(path.join(testsRoot, settings.featureRoot)).find(file => /@heal-db-schema/.test(read(file)));
  const gatewayName = settings.db.gatewayClass || '';
  const gatewayFile = gatewayName ? javaFiles.find(file => path.basename(file, '.java') === gatewayName.split('.').pop()) : undefined;
  const allowed = settings.db.allowedDatabases ?? [];
  const named = settings.db.sources ?? [];
  const cached = existsSync(cacheFile) ? Object.keys(JSON.parse(read(cacheFile))) : [];
  const page = typeof options.sayfa === 'string' ? options.sayfa : undefined;
  const rulesDir = path.join(testsRoot, 'is-kurallari');
  const ruleFiles = existsSync(rulesDir) ? readdirSync(rulesDir).filter(name => name.endsWith('.md')) : [];
  const pageRules = page ? ruleFiles.find(name => name.toLowerCase() === `${page.toLowerCase()}.md`) : undefined;
  const approved = pageRules ? /^Onay:\s*evet/im.test(read(path.join(rulesDir, pageRules))) : false;
  const layer = key => (process.env[key] ? (existsSync(process.env[key]) ? 'var' : 'klasör bulunamadı') : process.env[key.replace('_ROOT', '_REPO')] ? 'var' : 'verilmedi');
  const ledger = existsSync(ledgerFile) ? read(ledgerFile).split(/\r?\n/).filter(Boolean).length : 0;

  const direct = directConnection(named);
  const steps = [
    // With the kit's own probe nothing has to be copied into the test project to read structure.
    ...(directMode ? [] : [
      ['1', 'Veri sınıfı (TestData.java)', Boolean(testData), 'kit deposundan support/TestData.java kopyalanır'],
      ['2', 'Kit adımları (HealDbSteps.java, heal-db.feature)', Boolean(dbSteps && feature), 'kit deposundan steps/HealDbSteps.java ve features/heal-db.feature kopyalanır']
    ]),
    gatewayName
      ? ['3', 'Bağlantı: projenin gateway sınıfı (db.gatewayClass)', Boolean(gatewayFile), 'ayardaki sınıf test kaynaklarında yok']
      : ['3', `Okuma bağlantısı: tnsnames.ora ile doğrudan, salt okunur${direct.problems.length ? '' : ' (dosya, kullanıcı, şifre, sürücü hazır)'}`, direct.problems.length === 0,
        direct.problems.join('; ')],
    ['4', `İzinli test veritabanları (${allowed.length})`, allowed.length > 0, 'panelde "İzinli test veritabanları" alanı'],
    ['5', `Veri kaynakları (${named.map(item => item.name).join(', ') || 'yok'})`, named.length > 0, 'panelde "Veri kaynakları" alanı: ad=VERITABANI.SEMA'],
    ['6', `Okunmuş tablo yapısı (${cached.length} tablo)`, cached.length > 0, 'heal_db (action: schema) ile ihtiyaç duyulan tablolar okunur'],
    ['7', `BFF kodu: ${layer('HEAL_BFF_ROOT')}, BE kodu: ${layer('HEAL_BE_ROOT')}`, layer('HEAL_BFF_ROOT') === 'var' || layer('HEAL_BE_ROOT') === 'var', 'isteğe bağlı; panelde BFF ve BE klasörleri ya da depo adresleri. Yoksa kurallar yalnızca UI kodundan ve kullanıcıdan gelir'],
    ['8', page ? `Kural tablosu (is-kurallari/${page}.md)` : `Kural tabloları (${ruleFiles.length})`, page ? Boolean(pageRules) : ruleFiles.length > 0, '/is-kurallari-cikar <sayfa>'],
    ...(page ? [['9', 'Kural tablosu kullanıcı tarafından onaylandı', approved, 'kullanıcı tabloyu gözden geçirir; dosyanın başına "Onay: evet" yazılır']] : [])
  ];
  console.log('İŞ TESTİ HAZIRLIĞI' + (page ? ` (sayfa: ${page})` : ''));
  for (const [no, label, ok, fix] of steps) {
    console.log(`  [${ok ? 'TAMAM' : 'EKSİK'}] ${no}. ${label}${ok ? '' : `\n          -> ${fix}`}`);
  }
  if (directMode) console.log(`  [BİLGİ] Kit test projesine dosya eklemez. Test kodu veritabanına ${testData ? 'TestData sınıfıyla' : 'projenin kendi SQL yardımcısıyla (mevcut testlerdeki gibi)'} ulaşır.`);
  if (ledger > 0) console.log(`  [UYARI] Testlerden kalan ${ledger} kayıt var: node tools/db.mjs --artik`);
  const next = steps.find(step => !step[2] && step[0] !== '7');
  console.log(next ? `Sıradaki adım: ${next[0]}. ${next[1]}` : 'Hazır: senaryolar yazılabilir.');
  journal({ tool: 'db', action: 'durum', page, ready: steps.filter(step => step[2]).length, total: steps.length, next: next?.[0] });
}

/** Alias names (upper case, without domain) of a tnsnames.ora file; undefined when it cannot be read. */
function tnsAliases(file) {
  let text;
  try {
    text = readFileSync(file, 'latin1').replace(/#.*$/gm, '');
  } catch {
    return undefined;
  }
  const names = new Set();
  let depth = 0;
  let start = 0;
  for (let index = 0; index < text.length; index++) {
    if (text[index] === '(') depth++;
    else if (text[index] === ')') {
      if (--depth === 0) start = index + 1;
    } else if (text[index] === '=' && depth === 0) {
      for (const name of text.slice(start, index).split(',')) names.add(name.trim().split('.')[0].toUpperCase());
      start = index + 1;
    }
  }
  return names;
}

/** What the built-in tnsnames.ora connection (TestData.TnsGateway) still needs. Values are never printed. */
function directConnection(named) {
  const problems = [];
  const file = process.env.HEAL_TNS_FILE;
  if (process.env.HEAL_DB_JDBC_URL) {
    // a custom JDBC address replaces the tnsnames.ora lookup
  } else if (!file) problems.push('panelde "tnsnames.ora dosyası" boş');
  else {
    const aliases = tnsAliases(file);
    if (!aliases) problems.push('tnsnames.ora dosyası okunamadı (yolu kontrol edin)');
    else {
      const missing = named.filter(item => !aliases.has(String(item.database).toUpperCase())).map(item => item.name);
      if (missing.length) problems.push(`şu kaynakların veritabanı adı tnsnames.ora içinde yok: ${missing.join(', ')}`);
    }
  }
  const forAll = key => Boolean(process.env[key]) || (named.length > 0 && named.every(item => process.env[`${key}_${String(item.database).toUpperCase()}`]));
  if (!forAll('HEAL_DB_USER')) problems.push('panelde "Veritabanı kullanıcısı" boş');
  if (!forAll('HEAL_DB_PASSWORD')) problems.push('panelde "Veritabanı şifresi" boş');
  if (!driverJar()) problems.push('JDBC sürücüsü (.jar) bulunamadı: panelde "JDBC sürücüsü (.jar)" alanına ojdbc dosyasının yolunu yazın');
  return { problems };
}

function walkAll(dir, depth = 12) {
  if (!existsSync(dir) || depth < 0) return [];
  let names;
  try {
    names = readdirSync(dir);
  } catch {
    return []; // a folder this user may not read
  }
  return names.flatMap(name => {
    const entry = path.join(dir, name);
    try {
      return statSync(entry).isDirectory() ? walkAll(entry, depth - 1) : [entry];
    } catch {
      return [];
    }
  });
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
