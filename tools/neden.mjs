#!/usr/bin/env node
// Why did a scenario fail? Runs it once more with recording on and sorts the failure:
// test code, locator, service error, data, or the screen not doing what the test expects.
//
//   node tools/neden.mjs                       the scenario that failed last
//   node tools/neden.mjs --senaryo "K03"       a scenario whose name contains this text
//
// The rerun records the service answers and the screens of that one scenario (outside the project, in
// a set of its own, so the page's recording stays). What is printed: the class, the error with personal
// data cut, the calls that failed (method, address, status) and, when "Veriyi yerel LLM yorumlasın" is
// on, what the local model reads in the answers and on the screen about this error.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, journal, loadEnv, parseArgs, resolveTestCommand, runLog, sanitize, startRun, testsRoot } from './lib.mjs';
import { cutPersonal } from './kisisel.mjs';
import { llmConfigured } from './llm.mjs';
import { allScenarios, lastResults, resultKey } from './kurallar.mjs';

loadEnv();
startRun('neden');
const settings = config();
const { options } = parseArgs();
const tools = path.dirname(fileURLToPath(import.meta.url));

// ---------- which scenario ----------

const scenarios = allScenarios();
const results = lastResults();
let scenario;
if (typeof options.senaryo === 'string') {
  const wanted = options.senaryo.toLocaleLowerCase('tr');
  const hits = scenarios.filter(item => item.name.toLocaleLowerCase('tr').includes(wanted));
  if (hits.length !== 1) {
    console.error(hits.length === 0 ? `Adında "${options.senaryo}" geçen senaryo yok.` : `Adında "${options.senaryo}" geçen ${hits.length} senaryo var; daha ayırt edici bir parça verin:`);
    hits.slice(0, 10).forEach(item => console.error(`  ${item.name}  (${item.file}:${item.line})`));
    process.exit(2);
  }
  scenario = hits[0];
} else {
  const failed = scenarios.map(item => ({ item, result: results.get(resultKey(item.file, item.name)) }))
    .filter(entry => entry.result && entry.result.status !== 'PASSED').sort((a, b) => b.result.at - a.result.at);
  if (failed.length === 0) {
    console.error('Kayıtlarda düşmüş senaryo yok. Bir senaryo adı verin: node tools/neden.mjs --senaryo "<adından bir parça>"');
    process.exit(2);
  }
  scenario = failed[0].item;
}

// ---------- the rerun ----------

const store = path.join(os.tmpdir(), `heal-kit-${createHash('sha1').update(testsRoot).digest('hex').slice(0, 10)}`);
const callsFile = path.join(store, 'neden-servis-cagrilari.jsonl');
const pagesFile = path.join(store, 'neden-sayfa-kayitlari.jsonl');
rmSync(callsFile, { force: true });
rmSync(pagesFile, { force: true });
// The name as a pattern: every character that could mean something to the shell or to a regular expression becomes ".".
const pattern = `^${scenario.name.replace(/[^\p{L}\p{N} ]/gu, '.')}$`;
const command = [resolveTestCommand(settings.testCommand), `"${settings.nameArgument}${pattern}"`, '-Dheal.calls=true', `"-Dheal.calls.file=${callsFile}"`,
  `"-Dheal.pages.file=${pagesFile}"`, `-Dheal.testid=${settings.testIdAttribute}`, ...settings.extraTestArgs].join(' ');
process.stderr.write(`  "${scenario.name}" kayıt açıkken yeniden koşuluyor...\n`);
const run = spawnSync(command, { cwd: testsRoot, shell: true, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const output = `${run.stdout ?? ''}${run.stderr ?? ''}`;
runLog(`komut: ${command}\ncikis kodu: ${run.status}\n${output}`, 'neden: yeniden kosu');
const after = lastResults().get(resultKey(scenario.file, scenario.name));
const ran = after && (!results.get(resultKey(scenario.file, scenario.name)) || after.at > results.get(resultKey(scenario.file, scenario.name)).at);

// ---------- what the run shows ----------

function excerpt(text) {
  const lines = text.split(/\r?\n/).map(line => line.trimEnd()).filter(Boolean);
  const start = lines.findIndex(line => /ERROR|Exception|Element (not found|should)|FAILED|Undefined|AssertionError/.test(line));
  return (start >= 0 ? lines.slice(start) : lines.slice(-20))
    .filter(line => !/^\s*at (org\.|java\.|jdk\.|io\.cucumber|com\.codeborne|sun\.)/.test(line))
    .filter(line => !/Re-run Maven|\[Help 1\]|For more information|cwiki\.apache|For documentation on this error|^(Build|Driver) info:|^Screenshot:|^Page source:/.test(line))
    .slice(0, 14).join('\n');
}

const calls = [];
if (existsSync(callsFile)) {
  for (const line of readFileSync(callsFile, 'utf8').split(/\r?\n/).filter(Boolean)) {
    try {
      for (const call of JSON.parse(line).calls ?? []) calls.push(call);
    } catch {
      // a half written line
    }
  }
}
const address = url => {
  try {
    return new URL(url, 'http://x').pathname;
  } catch {
    return String(url).split('?')[0];
  }
};
const failedCalls = calls.filter(call => call.status === 0 || call.status >= 400);
const error = cutPersonal(sanitize(excerpt(output))).text;

const KINDS = [
  ['test-kodu', /COMPILATION ERROR|cannot find symbol/, 'Test kodu derlenmiyor. Hata satırındaki dosyayı düzeltin.'],
  ['test-kodu', /UndefinedStepException|Undefined scenarios|You can implement (this|these) step|AmbiguousStepDefinitionsException|DuplicateStepDefinitionException/, 'Bir adımın tanımı yok ya da iki tanım aynı adımı karşılıyor.'],
  ['ortam', /SessionNotCreatedException|Could not start a new session|DevToolsActivePort|ERR_CONNECTION_REFUSED|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION_TIMED_OUT|ERR_CERT_|Could not (resolve dependencies|transfer artifact)/, 'Tarayıcı ya da uygulama açılmadı; test bu kez çalışmadı. Ortamı kontrol edin: node tools/kontrol.mjs'],
  ['veri', /HEAL-DB veri-bulunamadi/, 'Tarifin aradığı kayıt veritabanında yok. Senaryo veriyi kendi eklesin ya da koşulu sağlayan veriyi isteyin.'],
  ['veri', /HEAL-DB (db-hatasi|izin-yok)/, 'Veritabanı adımı hata verdi; hata satırına ve tablo yapısına bakın.'],
  ['servis', /HEAL-SERVIS cagri-yok/, 'Sayfa beklenen servis çağrısını hiç yapmadı: adres parçası yanlış olabilir ya da sayfa o duruma gelmedi.'],
  ['locator', /Element not found/, 'Öğe sayfada bulunamadı. Test-id değişmiş olabilir: heal_run_and_heal ile onarmayı deneyin; öğe o durumda hiç çizilmiyorsa bu bir bulgudur.'],
  ['dogrulama', /ElementShould|Element should|expected:|AssertionError|expected \[/, 'Ekran testin beklediğinden farklı. Beklentiyi kendiliğinden değiştirmeyin: aşağıdaki servis ve ekran yorumuna bakıp verinin mi değiştiğine, kuralın mı yanlış olduğuna, yoksa bunun bir hata mı olduğuna karar verin.'],
  ['zaman-asimi', /TimeoutException|Timeout: /, 'Bir bekleme süresi doldu; sayfa yavaş olabilir ya da beklenen durum hiç oluşmadı.']
];

let kind;
let advice;
if (run.status === 0 && after?.status === 'PASSED') {
  kind = 'kararsiz';
  advice = 'Senaryo bu koşuda geçti: düşüş kalıcı değil. Zamanlama (bekleme eksik), başka bir senaryonun bıraktığı veri ya da ortamın anlık durumu olabilir. Birkaç kez koşup tekrar edip etmediğine bakın.';
} else if (!ran && !/Tests run:/.test(output)) {
  const found = KINDS.find(([, test]) => test.test(output));
  kind = found?.[0] ?? 'kosmadi';
  advice = found?.[2] ?? 'Senaryo koşmadı; çıktının sonuna bakın (node tools/rapor.mjs --log son). Ad ile seçim çalışmıyorsa heal.config.json içinde nameArgument değerini projenizin kullandığı seçeneğe göre düzeltin.';
} else {
  const found = KINDS.find(([, test]) => test.test(output));
  kind = found?.[0] ?? 'bilinmiyor';
  advice = found?.[2] ?? 'Hata bilinen bir kalıba uymuyor; hata metnine bakın.';
  // A service that failed explains an assertion or a missing element better than the screen does.
  if (failedCalls.length > 0 && ['dogrulama', 'locator', 'zaman-asimi', 'bilinmiyor'].includes(kind)) {
    kind = 'servis';
    advice = 'Senaryo sırasında servis çağrısı hata döndü; ekran büyük olasılıkla bu yüzden beklenen duruma gelmedi. Test verisi ya da ortam sorunu olabilir: önce servisin neden hata döndüğüne bakın.';
  }
}

const NAMES = { 'test-kodu': 'TEST KODU', ortam: 'ORTAM', veri: 'VERİ', servis: 'SERVİS', locator: 'LOCATOR', dogrulama: 'DOĞRULAMA', 'zaman-asimi': 'ZAMAN AŞIMI', kararsiz: 'KARARSIZ', kosmadi: 'KOŞMADI', bilinmiyor: 'BİLİNMİYOR' };
console.log(`DÜŞÜŞ NEDENİ: ${scenario.name}   (${scenario.file}:${scenario.line})\n`);
console.log(`Sınıf: ${NAMES[kind]}`);
console.log(`       ${advice}`);
if (kind !== 'kararsiz' && error) {
  console.log('\nHata:');
  error.split('\n').forEach(line => console.log(`  ${line.slice(0, 300)}`));
}
if (calls.length) {
  console.log(`\nServis çağrıları: ${calls.length} çağrı kaydedildi, ${failedCalls.length} tanesi hata döndü.`);
  for (const call of failedCalls.slice(0, 10)) console.log(`  ${call.method} ${address(call.url)}  durum ${call.status === 0 ? 'cevap yok' : call.status}`);
} else if (ran) {
  console.log('\nServis çağrısı kaydedilmedi (sayfa çağrı yapmadan düştü ya da test projesindeki ServiceCalls.java güncel değil).');
}

// ---------- what the local model reads in the answers and on the screen ----------

const wantsModel = ['dogrulama', 'servis', 'locator', 'zaman-asimi', 'bilinmiyor'].includes(kind);
let asked = 0;
if (wantsModel && settings.service.askLocalLlm === true && llmConfigured()) {
  // The error itself, without the build tool's lines around it.
  const first = [...new Set(error.split('\n').map(line => line.trim()).filter(line => line && !/^at |^\[(ERROR|INFO|WARNING)\]/.test(line)))].slice(0, 4).join(' ').slice(0, 500);
  const steps = scenario.steps.join(' / ').slice(0, 600);
  const ask = (script, question) => {
    const result = spawnSync(process.execPath, [path.join(tools, script), '--sor', question], { cwd: testsRoot, encoding: 'utf8', env: { ...process.env, HEAL_KAYIT: 'neden' }, timeout: 300000 });
    asked++;
    return result.status === 0 ? result.stdout.trim() : `(yorum alınamadı: ${(result.stderr || result.stdout).trim().split('\n')[0]})`;
  };
  if (calls.some(call => call.body)) {
    console.log('\nServis cevaplarına göre (yerel modelin yorumu):');
    console.log(ask('servis.mjs', `Bir test şu hatayla düştü: "${first}". Senaryonun adımları: ${steps}. Servis cevaplarında bu hatayı açıklayan ne var? Testin beklediği değer cevapta var mı, farklı mı, hiç gelmemiş mi? Hata dönen ya da boş gelen çağrı var mı?`)
      .split('\n').map(line => `  ${line}`).join('\n'));
  }
  if (existsSync(pagesFile)) {
    console.log('\nEkrana göre (yerel modelin yorumu):');
    console.log(ask('sayfa.mjs', `Bir test şu hatayla düştü: "${first}". Senaryonun adımları: ${steps}. Son ekranda testin aradığı öğe var mı, hangi durumda (görünür, kapalı, farklı metin)? Ekranda bir hata ya da uyarı mesajı görünüyor mu?`)
      .split('\n').map(line => `  ${line}`).join('\n'));
  }
  console.log('\nNot: yorumlar yerel modelindir; karar vermeden önce servis profili (heal_service) ve sayfa profiliyle doğrulayın.');
} else if (wantsModel) {
  console.log('\nServis cevaplarının ve ekranın yorumu için panelde "Veriyi yerel LLM yorumlasın" alanını açın ve yerel modeli tanımlayın.');
}

journal({ tool: 'neden', kind, calls: calls.length, failedCalls: failedCalls.length, asked });
