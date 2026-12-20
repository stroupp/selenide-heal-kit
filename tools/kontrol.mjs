#!/usr/bin/env node
// One check of everything the kit needs, in one list, with what to do for each item that is not ready.
//
//   node tools/kontrol.mjs
//
// It runs the checks that were spread over several tools (doctor.mjs, db.mjs --baglanti, llm-test.mjs,
// kod.mjs --durum) and adds the ones none of them did: are the Java helpers current, does the local
// model answer, can the BFF and BE repositories be reached. It changes nothing.

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, foundSettings, journal, KIT_VERSION, layerRepo, loadEnv, mavenRepositories, parseArgs, startRun, testsRoot } from './lib.mjs';
import { chat, llmConfigured } from './llm.mjs';

loadEnv();
startRun('kontrol');
parseArgs();
const settings = config();
const tools = path.dirname(fileURLToPath(import.meta.url));
const rows = [];
/** state: ok | eksik | uyari | bilgi */
const add = (group, name, state, detail, fix) => rows.push({ group, name, state, detail, fix });
const tool = (script, args = []) => {
  const result = spawnSync(process.execPath, [path.join(tools, script), ...args], { cwd: testsRoot, encoding: 'utf8', timeout: 300000, maxBuffer: 16 * 1024 * 1024 });
  return { code: result.status, text: `${result.stdout ?? ''}${result.stderr ?? ''}` };
};

function find(dir, name, depth = 0) {
  if (depth > 12 || !existsSync(dir)) return undefined;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isFile() && entry.name === name) return full;
    if (entry.isDirectory() && !['target', 'node_modules', 'build', '.git'].includes(entry.name)) {
      const found = find(full, name, depth + 1);
      if (found) return found;
    }
  }
  return undefined;
}

// ---------- 1. the basics: what doctor.mjs checks ----------

process.stderr.write('  ortam kontrol ediliyor...\n');
const doctor = tool('doctor.mjs');
const doctorLines = doctor.text.split(/\r?\n/);
doctorLines.forEach((line, index) => {
  const found = /^\[\s*(OK|UYARI|HATA|EKSİK|FAIL)\s*\]\s*([^:]+):\s*(.*)$/i.exec(line);
  if (!found || /^(UI projesi|Yerel LLM)$/.test(found[2].trim())) return; // checked below, by trying them
  const state = /OK/i.test(found[1]) ? 'ok' : /UYARI/i.test(found[1]) ? 'uyari' : 'eksik';
  const fix = /^\s+->\s*(.*)$/.exec(doctorLines[index + 1] ?? '')?.[1];
  add('Temel', found[2].trim(), state, found[3].trim(), state === 'ok' ? undefined : fix);
});
if (!rows.some(row => row.group === 'Temel')) add('Temel', 'Ortam kontrolü', 'eksik', 'doctor.mjs sonuç vermedi', 'node tools/doctor.mjs komutunu ayrıca çalıştırıp çıktısına bakın');

// ---------- 2. Java helpers in the test project ----------

const javaRoot = path.join(testsRoot, settings.javaTestRoot);
const hooks = find(javaRoot, 'FailureHooks.java');
const calls = find(javaRoot, 'ServiceCalls.java');
if (!calls) {
  add('Java dosyaları', 'ServiceCalls.java', 'eksik', 'test projesinde yok; servis cevapları ve ekranlar kaydedilemez', 'panelde "Kit dosyalarını güncelle" düğmesi dosyayı FailureHooks.java dosyasının yanına koyar');
} else {
  const text = readFileSync(calls, 'utf8');
  const current = text.includes('heal.results.file');
  const together = !hooks || path.dirname(hooks) === path.dirname(calls);
  add('Java dosyaları', 'ServiceCalls.java', current && together ? 'ok' : 'eksik',
    !current ? 'eski sürüm: senaryo sonuçlarını yazmaz, cevap değiştiremez' : together ? 'güncel, hooks paketinde' : 'FailureHooks.java ile aynı pakette değil; Cucumber glue yolu onu kapsamayabilir',
    !current ? 'panelde "Kit dosyalarını güncelle" düğmesine basın' : 'dosyayı FailureHooks.java dosyasının yanına taşıyın ve package satırını düzeltin');
}

// ---------- 3. the local model ----------

if (!llmConfigured()) {
  add('Yerel model', 'Adres', 'uyari', 'tanımlı değil; onarma yalnızca kuralla çalışır, taslak kural ve veri yorumu yapılamaz', 'panelde "Yerel LLM adresi" alanı');
} else {
  process.stderr.write('  yerel model deneniyor...\n');
  const answer = await chat([{ role: 'user', content: 'Sadece "tamam" yaz.' }], { maxTokens: 20, timeoutMs: 45000, title: 'kontrol', logResponse: false });
  add('Yerel model', 'Cevap veriyor mu', answer.ok ? 'ok' : 'eksik', answer.ok ? `cevap verdi, ${answer.ms} ms` : (answer.hint ?? `HTTP ${answer.status ?? '?'}`),
    'adres /chat/completions ile bitmeli; ayrıntılı deneme: panelde "LLM\'i dene"');
  add('Yerel model', 'Veriyi yorumlama izni', settings.service.askLocalLlm === true ? 'ok' : 'bilgi',
    settings.service.askLocalLlm === true ? 'açık: servis cevaplarını, ekranları ve örnek satırları okuyabilir' : 'kapalı: Copilot yalnızca maskeli profilleri görür, yerel modele soru soramaz',
    'açmak için panelde "Veriyi yerel LLM yorumlasın" alanına evet yazın');
}

// ---------- 4. code of the three layers ----------

const uiRoot = process.env.HEAL_UI_ROOT;
add('Kod', 'UI projesi', uiRoot && existsSync(uiRoot) ? 'ok' : 'eksik', uiRoot ? (existsSync(uiRoot) ? 'klasör var' : 'klasör bulunamadı') : 'verilmedi', 'panelde "React projesinin klasörü" alanı');
for (const [name, label, key] of [['bff', 'BFF', 'HEAL_BFF_ROOT'], ['be', 'BE', 'HEAL_BE_ROOT']]) {
  const folder = (process.env[key] ?? '').trim();
  const repo = layerRepo(name);
  if (folder) {
    add('Kod', `${label} kodu`, existsSync(folder) ? 'ok' : 'eksik', existsSync(folder) ? 'klasörden' : 'klasör bulunamadı', `panelde "${label} projesinin klasörü" alanını düzeltin ya da depo adresini yazın`);
  } else if (repo) {
    process.stderr.write(`  ${label} deposu deneniyor...\n`);
    const probe = spawnSync('git', ['ls-remote', '--heads', repo.url, ...(repo.branch ? [repo.branch] : [])], { encoding: 'utf8', timeout: 45000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    const reachable = probe.status === 0 && (!repo.branch || probe.stdout.trim() !== '');
    const copy = existsSync(path.join(repo.dir, '.git', 'HEAD'));
    add('Kod', `${label} kodu`, reachable ? 'ok' : copy ? 'uyari' : 'eksik',
      reachable ? `depoya ulaşıldı${copy ? '; kopya var' : '; ilk kullanımda indirilecek'}` : probe.error ? 'git çalıştırılamadı' : probe.status === 0 ? 'dal bulunamadı' : `depoya ulaşılamadı${copy ? '; eldeki kopya kullanılır' : ''}`,
      probe.error ? 'git kurulu ve PATH içinde olmalı' : probe.status === 0 ? 'adresin sonundaki #dal adını kontrol edin' : 'komut satırında bir kez "git ls-remote <depo adresi>" çalıştırıp giriş yapın; adresi kontrol edin');
  } else {
    add('Kod', `${label} kodu`, 'bilgi', 'verilmedi; kurallar bu katman olmadan çıkar', `panelde "${label} deposunun adresi" alanı (ya da klasörü)`);
  }
}

// ---------- 5. the database ----------

add('Veritabanı', 'Maven deposu klasörü', mavenRepositories().length ? 'ok' : 'bilgi', mavenRepositories().length ? `${mavenRepositories().length} klasör bulundu (settings.xml ve varsayılan yer); JDBC sürücüsü burada aranır` : 'bulunamadı',
  'JDBC sürücüsü kendiliğinden bulunamazsa panelde "JDBC sürücüsü (.jar)" alanına tam yolunu yazın');

for (const item of foundSettings) add('Veritabanı', 'tnsnames.ora', 'ok', `panelde boş; ${item.from} ortam değişkeninden bulundu`);
const sources = settings.db.sources ?? [];
if (sources.length === 0) {
  add('Veritabanı', 'Veri kaynakları', 'bilgi', 'tanımlı değil; veritabanı gerektiren iş testleri yazılamaz', 'panelde "Veri kaynakları" alanı: ad=VERITABANI.SEMA');
} else {
  process.stderr.write('  veritabanı bağlantısı deneniyor...\n');
  const check = tool('db.mjs', ['--baglanti']);
  const lines = check.text.split(/\r?\n/);
  const seen = lines.filter(line => /^\s*\[(TAMAM|HATA)\]/.test(line));
  if (seen.length === 0) {
    add('Veritabanı', 'Bağlantı', 'eksik', (lines.find(line => line.trim()) ?? 'denenemedi').trim().slice(0, 200), 'panelde tnsnames.ora dosyası, JDBC sürücüsü, kullanıcı ve şifre alanları');
  }
  seen.forEach(line => {
    const found = /^\s*\[(TAMAM|HATA)\]\s*([^:]+):\s*(.*)$/.exec(line);
    const fix = /^\s+->\s*(.*)$/.exec(lines[lines.indexOf(line) + 1] ?? '')?.[1];
    add('Veritabanı', `Kaynak ${found[2].trim()}`, found[1] === 'TAMAM' ? 'ok' : 'eksik', found[3].trim(), fix ?? 'node tools/db.mjs --baglanti çıktısına bakın');
  });
  add('Veritabanı', 'Örnek kayıt okuma', settings.db.readRows === true ? 'ok' : 'bilgi',
    settings.db.readRows === true ? 'açık: kolon profili ve yerel modele soru kullanılabilir' : 'kapalı: Copilot yalnızca tablo yapısını görür',
    'açmak için panelde "Tablolardan örnek kayıt okunsun" alanına evet yazın');
}

// ---------- report ----------

const MARK = { ok: '[TAMAM]', eksik: '[EKSİK]', uyari: '[UYARI]', bilgi: '[BİLGİ]' };
console.log(`HEAL KIT KONTROLÜ (kit ${KIT_VERSION})`);
let group;
for (const row of rows) {
  if (row.group !== group) {
    group = row.group;
    console.log(`\n${group}`);
  }
  console.log(`  ${MARK[row.state]} ${row.name}: ${row.detail}`);
  if (row.state !== 'ok' && row.fix) console.log(`          -> ${row.fix}`);
}
const missing = rows.filter(row => row.state === 'eksik');
const warnings = rows.filter(row => row.state === 'uyari');
console.log(`\n${missing.length === 0 ? 'Eksik yok.' : `${missing.length} eksik var.`}${warnings.length ? ` ${warnings.length} uyarı.` : ''}`);
if (missing.length > 0) console.log(`Önce: ${missing[0].group} > ${missing[0].name}${missing[0].fix ? ` -> ${missing[0].fix}` : ''}`);
else console.log('Sıradaki adım: panelde "Sayfa için başlat" (ya da Copilot\'ta /is-kurallari-cikar <sayfa>).');
journal({ tool: 'kontrol', missing: missing.length, warnings: warnings.length, checks: rows.length });
if (missing.length > 0) process.exit(1);
