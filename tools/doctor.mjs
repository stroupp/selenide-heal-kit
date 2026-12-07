#!/usr/bin/env node
// Checks that this machine can run the flow, and says how to fix what is missing.
//
//   node tools/doctor.mjs [--run]
//
// Checks Node, Java, Maven, the Maven repository settings, the browser and its driver, the test
// project's own pieces, heal.env and the local LLM. Secret values are never printed.
// With --run it also runs the test suite once (slow; downloads Maven dependencies the first time).

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config, configFile, configOverrides, configProblem, envFile, journal, loadEnv, parseArgs, runLog, startRun, testsRoot } from './lib.mjs';
import { chat, listModels } from './llm.mjs';

const { options } = parseArgs();
const envKeys = loadEnv();
startRun('doctor');
const kitConfig = config();
const env = process.env;
const results = [];
const SECRET = /KEY|PASSWORD|TOKEN|SECRET/;

function check(name, state, detail, fix) {
  results.push({ name, state, detail, fix });
}

function run(command, args = []) {
  const result = spawnSync([command, ...args].join(' '), { encoding: 'utf8', shell: true, cwd: testsRoot, timeout: options.run ? 900000 : 60000 });
  const text = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
  runLog(`cikis kodu: ${result.status}${result.error ? ` (${result.error.message})` : ''}\n${text}`, `komut: ${[command, ...args].join(' ')}`);
  return { ok: result.status === 0, text };
}

function quote(value) {
  return `"${value}"`;
}

// ---------- Node ----------
const nodeMajor = Number(process.versions.node.split('.')[0]);
check('Node.js', nodeMajor >= 18 ? 'ok' : 'fail', process.version, 'Node 18 ya da üstü gerekir (betikler yerleşik fetch kullanır).');

// ---------- Java ----------
const javaHome = env.HEAL_JAVA_HOME || env.JAVA_HOME;
const javaExe = javaHome ? quote(path.join(javaHome, 'bin', 'java')) : 'java';
const java = run(javaExe, ['-version']);
const javaVersion = /version "(\d+)/.exec(java.text)?.[1];
if (!java.ok) {
  check('Java', 'fail', javaHome ? `${javaHome} altında java çalışmadı` : 'java bulunamadı', 'heal.env içinde HEAL_JAVA_HOME ile Java 17 klasörünü gösterin.');
} else {
  check('Java', Number(javaVersion) >= 17 ? 'ok' : 'fail', `sürüm ${javaVersion}${javaHome ? ` (${env.HEAL_JAVA_HOME ? 'HEAL_JAVA_HOME' : 'JAVA_HOME'})` : ' (PATH)'}`,
    'Selenide 7 Java 17 ister. HEAL_JAVA_HOME ile Java 17 klasörünü gösterin.');
}

// ---------- Maven ----------
const wrapper = path.join(testsRoot, 'mvnw.cmd');
const mvnCommand = env.HEAL_MVN ? quote(env.HEAL_MVN) : existsSync(wrapper) ? quote(wrapper) : 'mvn';
const mvnSource = env.HEAL_MVN ? 'HEAL_MVN' : existsSync(wrapper) ? 'mvnw.cmd' : 'PATH';
const previousJavaHome = env.JAVA_HOME;
if (env.HEAL_JAVA_HOME) env.JAVA_HOME = env.HEAL_JAVA_HOME;
const mvn = run(mvnCommand, ['-v']);
if (previousJavaHome !== undefined) env.JAVA_HOME = previousJavaHome;
const mvnVersion = /Apache Maven ([\d.]+)/.exec(mvn.text)?.[1];
check('Maven', mvn.ok && mvnVersion ? 'ok' : 'fail', mvnVersion ? `sürüm ${mvnVersion} (${mvnSource})` : `çalışmadı (${mvnSource})`,
  'Maven PATH\'te değilse heal.env içinde HEAL_MVN ile mvn.cmd yolunu verin (IntelliJ ile gelen Maven de olur: <IntelliJ>\\plugins\\maven-plugin\\lib\\maven3\\bin\\mvn.cmd).');

// ---------- Maven repository ----------
const settings = env.HEAL_MAVEN_SETTINGS || path.join(os.homedir(), '.m2', 'settings.xml');
if (existsSync(settings)) {
  const xml = readFileSync(settings, 'utf8');
  const parts = [/<mirror>/.test(xml) ? 'mirror' : undefined, /<proxy>/.test(xml) ? 'proxy' : undefined, /<server>/.test(xml) ? 'kimlik bilgisi' : undefined].filter(Boolean);
  check('Maven deposu', 'ok', `settings.xml var (${parts.join(', ') || 'mirror/proxy tanımı yok'})`);
} else {
  check('Maven deposu', 'warn', 'settings.xml yok; Maven doğrudan Maven Central\'a gider',
    'Kurum ağında Maven Central kapalıysa kurumsal depo (Nexus/Artifactory) tanımlı settings.xml gerekir. Mevcut Java projelerinizde çalışan dosyayı %USERPROFILE%\\.m2\\settings.xml olarak kullanın ya da yolunu HEAL_MAVEN_SETTINGS ile verin.');
}
const repository = path.join(os.homedir(), '.m2', 'repository', 'com', 'codeborne', 'selenide');
check('Selenide indirilmiş mi', existsSync(repository) ? 'ok' : 'warn', existsSync(repository) ? 'yerel depoda var' : 'yerel depoda yok; ilk koşuda indirilecek',
  'İlk koşu bağımlılıkları indirir. İndirme hata verirse sorun Maven deposu ayarındadır.');

// ---------- Browser ----------
const chromePaths = [
  path.join(env.ProgramFiles ?? 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  path.join(env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  path.join(env.LOCALAPPDATA ?? '', 'Google', 'Chrome', 'Application', 'chrome.exe')
];
const chrome = chromePaths.find(candidate => existsSync(candidate));
let chromeMajor;
if (chrome) {
  chromeMajor = readdirSync(path.dirname(chrome)).map(name => /^(\d+)\.\d+\.\d+\.\d+$/.exec(name)?.[1]).filter(Boolean).sort((a, b) => b - a)[0];
}
check('Chrome', chrome ? 'ok' : 'fail', chrome ? `kurulu${chromeMajor ? `, sürüm ${chromeMajor}` : ''}` : 'bulunamadı',
  'Chrome yoksa pom.xml içinde selenide.browser değerini edge yapın.');

if (env.HEAL_CHROMEDRIVER) {
  const driver = existsSync(env.HEAL_CHROMEDRIVER) ? run(quote(env.HEAL_CHROMEDRIVER), ['--version']) : { ok: false, text: '' };
  const driverMajor = /ChromeDriver (\d+)/.exec(driver.text)?.[1];
  const matches = driverMajor && (!chromeMajor || driverMajor === chromeMajor);
  check('ChromeDriver', matches ? 'ok' : 'fail', driverMajor ? `sürüm ${driverMajor} (HEAL_CHROMEDRIVER)` : 'HEAL_CHROMEDRIVER yolu çalışmıyor',
    `Sürücünün ana sürümü Chrome ile aynı olmalı${chromeMajor ? ` (${chromeMajor})` : ''}.`);
} else {
  check('ChromeDriver', 'warn', 'HEAL_CHROMEDRIVER boş; Selenium sürücüyü internetten indirmeye çalışacak',
    `İnternete çıkış yoksa test "tarayici-baslamadi" ile düşer. Kurum içinden Chrome ${chromeMajor ?? ''} ile aynı sürümde chromedriver.exe edinip yolunu HEAL_CHROMEDRIVER'a yazın.`);
}

// ---------- Test project ----------
const pomFile = path.join(testsRoot, 'pom.xml');
if (existsSync(pomFile)) {
  const pom = readFileSync(pomFile, 'utf8');
  const missing = ['selenide', 'cucumber-java'].filter(artifact => !pom.includes(`<artifactId>${artifact}</artifactId>`));
  check('pom.xml', missing.length === 0 ? 'ok' : 'fail', missing.length === 0 ? 'Selenide ve Cucumber tanımlı' : `eksik bağımlılık: ${missing.join(', ')}`,
    'tools/ klasörü Selenide + Cucumber kullanan test projesinin kökünde durmalı.');
} else {
  check('pom.xml', 'fail', 'bulunamadı', 'tools/ ve .github/ klasörlerini test projesinin köküne (pom.xml\'in yanına) kopyalayın.');
}

const javaFiles = walk(path.join(testsRoot, kitConfig.javaTestRoot));
const hook = javaFiles.find(file => /failed-candidates\.json/.test(safeRead(file)));
const helper = javaFiles.find(file => /shadowDeepCss/.test(safeRead(file)) && /byTestId/.test(safeRead(file)));
check('Hata hook\'u', hook ? 'ok' : 'fail', hook ? rel(hook) : 'failed-candidates.json yazan bir hook yok',
  'hooks/FailureHooks.java dosyasını test projesine kopyalayın; paket adını ve Cucumber glue yolunu projeye göre düzeltin.');
check('Shell yardımcısı', helper ? 'ok' : 'fail', helper ? rel(helper) : 'byTestId yardımcısı yok',
  'support/Shell.java dosyasını test projesine kopyalayın; paket adını projeye göre düzeltin.');

// ---------- heal.config.json ----------
if (configProblem()) {
  check('heal.config.json', 'fail', `okunamadı: ${configProblem()}`, 'Dosya geçerli JSON olmalı (çift tırnak, sonda virgül yok, ters bölü çift yazılır).');
} else if (!existsSync(configFile)) {
  check('heal.config.json', 'warn', 'yok; varsayılan ayarlar kullanılıyor', 'Projeye özel ayar gerekiyorsa kitteki heal.config.json dosyasını proje köküne kopyalayın.');
} else {
  const changed = configOverrides().map(([key]) => key);
  check('heal.config.json', 'ok', changed.length ? `varsayılandan farklı: ${changed.join(', ')}` : 'varsayılan ayarlar');
  const javaAttribute = javaFiles.map(file => /"testIdAttribute"|data-test-id|data-testid/.exec(safeRead(file))).some(Boolean);
  if (kitConfig.testIdAttribute !== 'data-test-id' && helper && !/testIdAttribute/.test(safeRead(helper))) {
    check('Test-id niteliği', 'fail', `ayar ${kitConfig.testIdAttribute} diyor ama Shell yardımcısı ayar dosyasını okumuyor`, 'Kitteki güncel Shell.java ve FailureHooks.java dosyalarını kullanın; ikisi de niteliği heal.config.json dosyasından okur.');
  } else if (!javaAttribute) {
    check('Test-id niteliği', 'warn', 'Java yardımcılarında test-id niteliği görülmedi');
  }
}

// ---------- heal.env ----------
if (existsSync(envFile)) {
  check('heal.env', 'ok', `dolu alanlar: ${envKeys.map(key => (SECRET.test(key) ? `${key} (gizli)` : key)).join(', ') || 'yok'}`);
} else {
  check('heal.env', 'warn', 'yok', 'ayarla.cmd çalıştırın ya da heal.env.example dosyasını heal.env olarak kopyalayıp doldurun.');
}
if (env.HEAL_UI_ROOT) {
  check('UI projesi', existsSync(env.HEAL_UI_ROOT) ? 'ok' : 'fail', existsSync(env.HEAL_UI_ROOT) ? 'HEAL_UI_ROOT klasörü var' : 'HEAL_UI_ROOT klasörü yok', 'heal.env içinde HEAL_UI_ROOT yolunu düzeltin.');
}

// ---------- LLM ----------
if (!env.HEAL_LLM_ENDPOINT) {
  check('Yerel LLM', 'warn', 'HEAL_LLM_ENDPOINT boş; healer yalnızca kuralla çalışır', 'İsteğe bağlı. Kullanmak için ayarla.cmd ile adresi ve anahtarı girin.');
} else {
  const tlsHint = 'Ayrıntılı deneme: node tools/llm-test.mjs. Sertifika hatasıysa kurum kök sertifikasının .pem dosyasını NODE_EXTRA_CA_CERTS ile gösterin. 401/403 ise anahtarı, 404 ise adresin sonunu (/chat/completions) kontrol edin.';
  const { models } = await listModels();
  if (models.length > 0) {
    const known = !env.HEAL_LLM_MODEL || models.includes(env.HEAL_LLM_MODEL);
    check('LLM modelleri', known ? 'ok' : 'fail', 'sunucudaki adlar: ' + models.slice(0, 12).join(', '),
      'HEAL_LLM_MODEL (' + env.HEAL_LLM_MODEL + ') bu listede yok; listeden birini yazın.');
  }
  const ping = await chat([{ role: 'user', content: 'Reply with the single word: ok' }], { maxTokens: 20, timeoutMs: 60000, title: 'LLM ping' });
  if (ping.ok) {
    check('Yerel LLM', 'ok', 'cevap verdi, ' + ping.ms + ' ms (model: ' + (env.HEAL_LLM_MODEL ?? 'varsayılan') + ')');
  } else {
    check('Yerel LLM', 'fail', ping.hint ?? ('HTTP ' + ping.status + ': ' + ping.raw.slice(0, 120)), tlsHint);
  }
}

// ---------- Optional full run ----------
if (options.run) {
  console.log('Testler koşuluyor (ilk seferde bağımlılık indirir, birkaç dakika sürebilir)...');
  const suite = run(env.HEAL_TEST_CMD || kitConfig.testCommand);
  const reason = /Could not (resolve|transfer|find artifact)|Non-resolvable/.test(suite.text) ? 'Maven bağımlılıkları indirilemedi (depo ayarı)'
    : /SessionNotCreated|Could not start a new session|Unable to obtain: chromedriver|selenium-manager/i.test(suite.text) ? 'tarayıcı sürücüsü başlatılamadı'
    : /ERR_CONNECTION_REFUSED|ERR_NAME_NOT_RESOLVED/.test(suite.text) ? 'test edilen uygulamaya ulaşılamadı'
    : /COMPILATION ERROR/.test(suite.text) ? 'derleme hatası'
    : 'testler düştü';
  check('Test koşusu', suite.ok ? 'ok' : 'fail', suite.ok ? 'geçti' : reason, 'Ayrıntı ve sınıflandırma için: node tools/heal.mjs');
}

// ---------- Report ----------
const mark = { ok: '[ OK ]', warn: '[UYARI]', fail: '[HATA]' };
console.log('');
for (const result of results) {
  console.log(`${mark[result.state]} ${result.name}: ${result.detail}`);
  if (result.state !== 'ok' && result.fix) console.log(`        -> ${result.fix}`);
}
const failed = results.filter(result => result.state === 'fail').length;
const warned = results.filter(result => result.state === 'warn').length;
console.log(`\n${failed === 0 ? 'Engelleyici sorun yok.' : `${failed} engelleyici sorun var.`}${warned ? ` ${warned} uyarı.` : ''}`);
journal({ tool: 'doctor', failed, warned, checks: results.map(result => ({ name: result.name, state: result.state, detail: String(result.detail).slice(0, 60) })) });
process.exitCode = failed === 0 ? 0 : 1;

function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap(name => {
    const entry = path.join(dir, name);
    return statSync(entry).isDirectory() ? walk(entry) : entry.endsWith('.java') ? [entry] : [];
  });
}

function safeRead(file) {
  try { return readFileSync(file, 'utf8'); } catch { return ''; }
}

function rel(file) {
  return path.relative(testsRoot, file).replaceAll('\\', '/');
}
