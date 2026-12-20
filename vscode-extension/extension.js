// Heal Kit VS Code extension. Plain JavaScript, no build step, no dependencies.
//
// What it does:
//   1. Registers the kit's MCP server with VS Code, so Copilot agent mode sees the heal_* tools
//      without a .vscode/mcp.json entry.
//   2. Shows a panel to enter the machine settings (heal.env) and project settings
//      (heal.config.json), and to run the kit's checks with one click.
//
// Secrets: values of secret fields are written to heal.env and never sent back to the panel; the
// panel only learns whether a value is stored.

const vscode = require('vscode');
const cp = require('child_process');
const fs = require('fs');
const path = require('path');

const ENV_FIELDS = [
  { key: 'HEAL_LLM_ENDPOINT', label: 'Yerel LLM adresi', hint: 'OpenAI uyumlu, sonu /chat/completions' },
  { key: 'HEAL_LLM_MODEL', label: 'LLM model adı', hint: 'Sunucudaki tam ad. Bilmiyorsanız boş bırakıp "LLM\'i dene" ile listeyi görün.' },
  { key: 'HEAL_LLM_API_KEY', label: 'LLM API anahtarı', secret: true, hint: 'Varsa' },
  { key: 'NODE_EXTRA_CA_CERTS', label: 'Kurum kök sertifikası (.pem)', hint: 'LLM sertifika hatası verirse' },
  { key: 'APP_USERNAME', label: 'Test kullanıcısı', hint: 'Test kodu System.getenv("APP_USERNAME") ile okur' },
  { key: 'APP_PASSWORD', label: 'Test şifresi', secret: true, hint: 'System.getenv("APP_PASSWORD")' },
  { key: 'HEAL_UI_ROOT', label: 'React projesinin klasörü', hint: 'UI projesinin kökü' },
  { key: 'HEAL_BFF_ROOT', label: 'BFF projesinin klasörü', hint: 'İş kuralları için. Yoksa boş' },
  { key: 'HEAL_BE_ROOT', label: 'BE projesinin klasörü', hint: 'İş kuralları için. Yoksa boş' },
  { key: 'HEAL_BFF_REPO', label: 'BFF deposunun adresi', hint: 'Klasör yerine: git adresi, istenirse sonuna #dal (ör. https://sunucu/scm/proje/bff.git#develop). Kit kodu kendisi çeker ve yeniler; elle indirmek gerekmez' },
  { key: 'HEAL_BE_REPO', label: 'BE deposunun adresi', hint: 'Klasör yerine: git adresi, istenirse sonuna #dal. Kit kodu kendisi çeker ve yeniler' },
  { key: 'HEAL_TNS_FILE', label: 'tnsnames.ora dosyası', hint: 'Tam yol. Copilot tablo yapısını buradaki takma adlarla, salt okunur bağlantıyla okur; takma adlar aşağıda seçilebilir' },
  { key: 'HEAL_DB_DRIVER_JAR', label: 'JDBC sürücüsü (.jar)', hint: 'ojdbc dosyasının tam yolu. Boşsa kullanıcı klasöründeki .m2 içinde aranır' },
  { key: 'HEAL_DB_USER', label: 'Veritabanı kullanıcısı', hint: 'Test ortamında okuma yetkisi olan kullanıcı' },
  { key: 'HEAL_DB_PASSWORD', label: 'Veritabanı şifresi', secret: true, hint: 'Yalnızca heal.env içinde durur' },
  { key: 'HEAL_JAVA_HOME', label: 'Java 17 klasörü', hint: 'JAVA_HOME zaten 17 ise boş' },
  { key: 'HEAL_MVN', label: 'mvn.cmd yolu', hint: 'Maven PATH\'te ise ya da mvnw.cmd varsa boş' },
  { key: 'HEAL_MAVEN_SETTINGS', label: 'Kurumsal settings.xml', hint: '%USERPROFILE%\\.m2\\settings.xml yerindeyse boş' },
  { key: 'HEAL_CHROMEDRIVER', label: 'chromedriver.exe yolu', hint: 'Selenium sürücüyü kendisi indirebiliyorsa boş' }
];

const CONFIG_FIELDS = [
  { key: 'testIdAttribute', label: 'Test-id niteliği', hint: 'data-test-id, data-testid ...', type: 'text' },
  { key: 'testIdPrefix', label: 'Test-id proje öneki', hint: 'Örnek: workflow. Boşsa önek yok', type: 'text' },
  { key: 'testIdFormat', label: 'Test-id biçimi', hint: 'Varsayılan {prefix}-{page}-{type}-{name}', type: 'text' },
  { key: 'testCommand', label: 'Test komutu', hint: 'Varsayılan .\\run-tests.cmd', type: 'text' },
  { key: 'tagArgument', label: 'Etiket argümanı', hint: 'Varsayılan -Dcucumber.filter.tags=', type: 'text' },
  { key: 'javaTestRoot', label: 'Java test klasörü', hint: 'Varsayılan src/test/java', type: 'text' },
  { key: 'featureRoot', label: 'Feature klasörü', hint: 'Varsayılan src/test/resources', type: 'text' },
  { key: 'maxHealRuns', label: 'En fazla onarma koşusu', hint: 'Varsayılan 3', type: 'number' },
  { key: 'snippetChars', label: 'LLM\'e giden parça (karakter)', hint: 'Varsayılan 4000', type: 'number' },
  { key: 'db.sources', label: 'Veri kaynakları', hint: 'Virgülle: ad=VERITABANI.SEMA. Örnek: musteri=TSTDB.CRM, kart=TSTDB.CARD. Copilot\'a kaynağın adını söylersiniz.', type: 'sources' },
  { key: 'db.allowedDatabases', label: 'İzinli test veritabanları', hint: 'Virgülle. Testler yalnızca bunlara dokunur; canlı ortam adı yazmayın', type: 'list' },
  { key: 'db.gatewayClass', label: 'Veri gateway sınıfı', hint: 'Boş bırakın. Yalnızca tablo yapısı da projenin SQL yardımcısı üzerinden okunacaksa /veri-kurulumu doldurur', type: 'text' },
  { key: 'db.readRows', label: 'Tablolardan örnek kayıt okunsun', hint: 'evet yazılırsa kit bir tablonun ilk satırlarını okuyabilir (salt okunur, en çok 500 satır). Copilot satırları görmez: yalnızca kişisel verisi çıkarılmış kolon profilini ve yerel modelin süzülmüş cevabını görür', type: 'bool' },
  { key: 'service.askLocalLlm', label: 'Veriyi yerel LLM yorumlasın', hint: 'evet yazılırsa yerel model servis cevaplarının ve örnek tablo satırlarının tam değerlerini okur ve yalnızca süzülmüş yorumu gösterilir. Yalnızca model banka içinde çalışıyorsa açın', type: 'bool' },
  { key: 'llmCodeChars', label: 'Yerel modele bir istekte giden kod (karakter)', hint: 'Kural çıkarırken bir istekte gönderilen kod miktarı. Varsayılan 24000 (yaklaşık 6-8 bin token). Modelin bağlamı genişse yükseltin: zincirin tamamı tek istekte okunur', type: 'text' },
  { key: 'service.llmChars', label: 'Yerel modele bir istekte giden veri (karakter)', hint: 'Servis cevabı ya da tablo satırı yorumlanırken gönderilen veri miktarı. Varsayılan 12000. Modelin bağlamı genişse yükseltin', type: 'text' },
  { key: 'service.values', label: 'Servis profilinde gösterilen', hint: 'masked (varsayılan: kodlar, sayılar, tarihler görünür; kişisel veri gizli: ad, telefon, e-posta, IBAN, adres, kimlik ve kart no) ya da shape (yalnızca alan adları ve kodlar)', type: 'text' },
  { key: 'service.hideFields', label: 'Servis profilinde gizlenecek alanlar', hint: 'Virgülle alan adları; yerleşik kurallara ek olarak her zaman gizlenir', type: 'list' },
  { key: 'service.showFields', label: 'Servis profilinde her zaman görünecek alanlar', hint: 'Virgülle alan adları; kişisel veri olmadığı halde gizlenen kod alanları için (ör. kart numarası biçimine uyan bir ürün kodu). Yerel modelin yorumunda da bu değerler kesilmez', type: 'list' },
  { key: 'maskWords', label: 'Kayıtlarda gizlenecek kelimeler', hint: 'Virgülle: kurum adı, paket öneki', type: 'list' }
];

const ACTIONS = {
  doctor: { label: 'Ortamı kontrol et', script: 'doctor.mjs', args: [] },
  llmTest: { label: 'LLM\'i dene', script: 'llm-test.mjs', args: [] },
  profile: { label: 'Proje profili', script: 'profil.mjs', args: [] },
  run: { label: 'Testleri koş (onarmadan)', script: 'heal.mjs', args: [] },
  business: { label: 'İş testi durumu', script: 'db.mjs', args: ['--durum'] },
  dbCheck: { label: 'Veritabanı bağlantısını dene', script: 'db.mjs', args: ['--baglanti'] },
  update: { label: 'Eklentiyi güncelle', update: true },
  report: { label: 'Durum raporu', script: 'rapor.mjs', args: [] },
  components: { label: 'Bileşenler', script: 'rapor.mjs', args: ['--bilesenler'] },
  logs: { label: 'Kayıt listesi', script: 'rapor.mjs', args: ['--loglar'] },
  lastLog: { label: 'Son kayıt', script: 'rapor.mjs', args: ['--log', 'son'] }
};

let output;
let panel;
let mcpChanged;
let mcpState = 'bilinmiyor';

function activate(context) {
  output = vscode.window.createOutputChannel('Heal Kit');
  context.subscriptions.push(output);

  // ---- MCP registration ----
  mcpChanged = new vscode.EventEmitter();
  context.subscriptions.push(mcpChanged);
  if (!vscode.lm || typeof vscode.lm.registerMcpServerDefinitionProvider !== 'function') {
    mcpState = 'bu VS Code sürümü eklentiden MCP kaydını desteklemiyor; .vscode/mcp.json kullanın';
  } else {
    try {
      context.subscriptions.push(vscode.lm.registerMcpServerDefinitionProvider('healKit.mcp', {
        onDidChangeMcpServerDefinitions: mcpChanged.event,
        provideMcpServerDefinitions: () => mcpDefinitions()
      }));
      mcpState = mcpDefinitions().length > 0 ? 'kayıtlı (eklenti üzerinden)' : 'kit klasörü bulunamadığı için kayıt yok';
    } catch (error) {
      mcpState = `kayıt başarısız: ${error.message}`;
    }
  }
  context.subscriptions.push(vscode.workspace.onDidChangeWorkspaceFolders(() => refresh()));
  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => {
    if (event.affectsConfiguration('healKit')) refresh();
  }));

  extensionVersion = context.extension?.packageJSON?.version ?? '?';

  // ---- commands ----
  context.subscriptions.push(vscode.commands.registerCommand('healKit.update', () => updateExtension()));
  context.subscriptions.push(vscode.commands.registerCommand('healKit.openPanel', () => openPanel(context)));
  for (const [command, action] of [['healKit.doctor', 'doctor'], ['healKit.llmTest', 'llmTest'], ['healKit.report', 'report']]) {
    context.subscriptions.push(vscode.commands.registerCommand(command, () => {
      openPanel(context);
      runAction(action);
    }));
  }

  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 50);
  status.text = '$(beaker) Heal Kit';
  status.tooltip = 'Heal Kit panelini aç';
  status.command = 'healKit.openPanel';
  status.show();
  context.subscriptions.push(status);

  output.appendLine(`Heal Kit etkin. kit: ${kitRoot() ?? 'bulunamadı'} | MCP: ${mcpState}`);
  recordEvent('aktif', `vscode ${vscode.version} mcp=${/^kayıtlı/.test(mcpState) ? 'eklenti' : 'yok'}`);
}

function deactivate() {}

function refresh() {
  if (mcpChanged) mcpChanged.fire();
  if (!/desteklemiyor|başarısız/.test(mcpState)) {
    mcpState = mcpDefinitions().length > 0 ? 'kayıtlı (eklenti üzerinden)' : 'kit klasörü bulunamadığı için kayıt yok';
  }
  if (panel) panel.webview.postMessage({ type: 'state', state: readState() });
}

// ---------- kit location ----------

function settings() {
  return vscode.workspace.getConfiguration('healKit');
}

function isKit(dir) {
  return fs.existsSync(path.join(dir, 'tools', 'mcp-server.mjs'));
}

/** The test project that holds the kit: the setting, a workspace folder, or one of its subfolders. */
function kitRoot() {
  const configured = settings().get('kitRoot');
  if (configured && isKit(configured)) return configured;
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    const root = folder.uri.fsPath;
    if (isKit(root)) return root;
    try {
      for (const name of fs.readdirSync(root)) {
        const child = path.join(root, name);
        if (!name.startsWith('.') && name !== 'node_modules' && fs.statSync(child).isDirectory() && isKit(child)) return child;
      }
    } catch {
      // unreadable folder: skip
    }
  }
  return undefined;
}

function kitVersion(root) {
  try {
    return /KIT_VERSION = '([^']+)'/.exec(fs.readFileSync(path.join(root, 'tools', 'lib.mjs'), 'utf8'))?.[1];
  } catch {
    return undefined;
  }
}

function mcpDefinitions() {
  const root = kitRoot();
  if (!root || !settings().get('registerMcp')) return [];
  const env = {};
  const certificates = readEnv(root).NODE_EXTRA_CA_CERTS;
  if (certificates) env.NODE_EXTRA_CA_CERTS = certificates; // must be set when node starts
  const definition = new vscode.McpStdioServerDefinition('Heal Kit', settings().get('nodePath') || 'node',
    [path.join(root, 'tools', 'mcp-server.mjs')], env, kitVersion(root));
  definition.cwd = vscode.Uri.file(root);
  return [definition];
}

// ---------- heal.env and heal.config.json ----------

function readEnv(root) {
  const values = {};
  try {
    for (const line of fs.readFileSync(path.join(root, 'heal.env'), 'utf8').replace(/^﻿/, '').split(/\r?\n/)) {
      const match = /^\s*([A-Z_][A-Z0-9_]*)=(.*)$/.exec(line);
      if (match) values[match[1]] = match[2].trim();
    }
  } catch {
    // no heal.env yet
  }
  return values;
}

/** Updates the given keys in heal.env and keeps every other line as it is. */
function writeEnv(root, changes) {
  const file = path.join(root, 'heal.env');
  const existed = fs.existsSync(file);
  const lines = existed ? fs.readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/) : ['# Makineye özel ayarlar ve şifreler. Git\'e girmez.'];
  for (const [key, value] of Object.entries(changes)) {
    const index = lines.findIndex(line => new RegExp(`^\\s*${key}=`).test(line));
    if (index >= 0) lines[index] = `${key}=${value}`;
    else lines.push(`${key}=${value}`);
  }
  fs.writeFileSync(file, `${lines.join('\r\n').replace(/(\r\n)+$/, '')}\r\n`, 'utf8');
  if (!existed && process.platform === 'win32' && process.env.USERNAME) {
    // Only the current user may read the file.
    cp.execFile('icacls', [file, '/inheritance:r', '/grant:r', `${process.env.USERNAME}:(R,W)`], () => {});
  }
}

function readConfig(root) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, 'heal.config.json'), 'utf8').replace(/^﻿/, ''));
  } catch (error) {
    return fs.existsSync(path.join(root, 'heal.config.json')) ? { __error: error.message } : {};
  }
}

/** Reads and writes settings by path ("db.sources"), so nested sections can be form fields too. */
function getPath(object, key) {
  return key.split('.').reduce((value, part) => (value == null ? undefined : value[part]), object);
}

function setPath(object, key, value) {
  const parts = key.split('.');
  let target = object;
  for (const part of parts.slice(0, -1)) {
    if (typeof target[part] !== 'object' || target[part] === null) target[part] = {};
    target = target[part];
  }
  if (value === undefined) delete target[parts.at(-1)];
  else target[parts.at(-1)] = value;
}

function showValue(value) {
  if (Array.isArray(value)) {
    return value.map(item => (item && typeof item === 'object' ? `${item.name}=${item.database}.${item.schema}` : item)).join(', ');
  }
  if (typeof value === 'boolean') return value ? 'evet' : '';
  return value ?? '';
}

/** "musteri=TSTDB.CRM, kart=TSTDB.CARD" -> [{ name, database, schema }]; entries that do not fit are dropped. */
function parseSources(raw) {
  return raw.split(',').map(item => /^\s*([\w-]+)\s*=\s*([\w$#]+)\.([\w$#]+)\s*$/.exec(item)).filter(Boolean)
    .map(match => ({ name: match[1], database: match[2], schema: match[3] }));
}

const LIVE_NAME = /LIVE|PROD|PRD|CANLI|DRC/i;

/** Alias names of a tnsnames.ora file. Names that look like a live system are counted, not listed. */
function tnsAliases(file) {
  const result = { names: [], hidden: 0, error: undefined };
  if (!file) return result;
  let text;
  try {
    if (fs.statSync(file).isDirectory()) file = path.join(file, 'tnsnames.ora'); // a folder is accepted too
    text = fs.readFileSync(file, 'latin1').replace(/#.*$/gm, '');
  } catch {
    result.error = 'dosya okunamadı (dosyanın tam yolunu yazın, örnek: ...' + path.sep + 'tnsnames.ora)';
    return result;
  }
  let depth = 0;
  let start = 0;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '(') depth++;
    else if (char === ')') {
      depth--;
      if (depth === 0) start = index + 1;
    } else if (char === '=' && depth === 0) {
      for (const name of text.slice(start, index).split(',').map(item => item.trim().split('.')[0].toUpperCase())) {
        if (!/^[A-Z0-9_$#-]+$/.test(name) || result.names.includes(name)) continue;
        if (LIVE_NAME.test(name)) result.hidden++;
        else result.names.push(name);
      }
      start = index + 1;
    }
  }
  result.names.sort();
  return result;
}

function readState() {
  const root = kitRoot();
  if (!root) return { root: null, mcp: mcpState };
  const env = readEnv(root);
  const config = readConfig(root);
  let mcpJson = false;
  try {
    mcpJson = /mcp-server\.mjs/.test(fs.readFileSync(path.join(root, '.vscode', 'mcp.json'), 'utf8'));
  } catch {
    // no mcp.json
  }
  return {
    root: path.basename(root),
    version: kitVersion(root) ?? '?',
    extensionVersion,
    tns: tnsAliases(env.HEAL_TNS_FILE),
    update: availableUpdate(root)?.version.join('.'),
    mcp: mcpState,
    mcpJson,
    env: ENV_FIELDS.map(field => ({ ...field, value: field.secret ? '' : env[field.key] ?? '', stored: Boolean(env[field.key]) })),
    config: CONFIG_FIELDS.map(field => ({ ...field, value: showValue(getPath(config, field.key)) })),
    configError: config.__error,
    actions: Object.entries(ACTIONS).map(([id, action]) => ({ id, label: action.label }))
  };
}

function save(message) {
  const root = kitRoot();
  if (!root) return;

  const envChanges = {};
  for (const field of ENV_FIELDS) {
    const entry = message.env[field.key];
    if (!entry) continue;
    if (field.secret) {
      if (entry.clear) envChanges[field.key] = '';
      else if (entry.value) envChanges[field.key] = entry.value; // empty means: keep what is stored
    } else if (entry.value !== (readEnv(root)[field.key] ?? '')) {
      envChanges[field.key] = entry.value.trim();
    }
  }
  if (Object.keys(envChanges).length > 0) writeEnv(root, envChanges);

  const config = readConfig(root);
  const configChanges = [];
  if (!config.__error) {
    for (const field of CONFIG_FIELDS) {
      const raw = String(message.config[field.key] ?? '').trim();
      const before = JSON.stringify(getPath(config, field.key));
      if (raw === '') {
        setPath(config, field.key, field.type === 'list' || field.type === 'sources' ? [] : undefined); // undefined: back to the default
      } else if (field.type === 'number') {
        if (Number.isFinite(Number(raw))) setPath(config, field.key, Number(raw));
      } else if (field.type === 'list') {
        setPath(config, field.key, raw.split(',').map(item => item.trim()).filter(Boolean));
      } else if (field.type === 'bool') {
        setPath(config, field.key, /^(evet|true|1|e)$/i.test(raw));
      } else if (field.type === 'sources') {
        setPath(config, field.key, parseSources(raw));
      } else {
        setPath(config, field.key, raw);
      }
      if (JSON.stringify(getPath(config, field.key)) !== before) configChanges.push(field.key);
    }
    if (configChanges.length > 0) fs.writeFileSync(path.join(root, 'heal.config.json'), `${JSON.stringify(config, null, 2)}\n`, 'utf8');
  }

  // Key names only; values never leave this function.
  recordEvent('ayar-kaydedildi', `env: ${Object.keys(envChanges).join(',') || '-'} | config: ${configChanges.join(',') || '-'}`);
  post({ type: 'saved', text: `Kaydedildi (heal.env: ${Object.keys(envChanges).length} alan, heal.config.json: ${configChanges.length} alan).` });
  refresh();
}

// ---------- running kit scripts ----------

function childEnv(root) {
  const env = { ...process.env };
  const certificates = readEnv(root).NODE_EXTRA_CA_CERTS;
  if (certificates) env.NODE_EXTRA_CA_CERTS = certificates;
  return env;
}

function recordEvent(status, detail) {
  const root = kitRoot();
  if (!root || !fs.existsSync(path.join(root, 'tools', 'olay.mjs'))) return;
  cp.execFile(settings().get('nodePath') || 'node', [path.join(root, 'tools', 'olay.mjs'), '--tool', 'eklenti', '--status', status, '--detail', detail],
    { cwd: root }, error => { if (error) output.appendLine(`olay yazılamadı: ${error.message}`); });
}

let extensionVersion = '?';

function versionOf(file) {
  return /heal-kit-(\d+)\.(\d+)\.(\d+)\.vsix$/i.exec(file)?.slice(1).map(Number);
}

function newer(a, b) {
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return false;
}

/** The newest heal-kit-*.vsix in the kit folder, when it is newer than what is installed. */
function availableUpdate(root) {
  const installed = extensionVersion.split('.').map(Number);
  let best;
  for (const dir of [path.join(root, 'vscode-extension', 'dist'), root]) {
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      const version = versionOf(name);
      if (version && newer(version, best?.version ?? installed)) best = { file: path.join(dir, name), version };
    }
  }
  return best;
}

/** Installs a newer VSIX over this one; no uninstall needed. Asks for the file when the kit folder has none. */
async function updateExtension() {
  const root = kitRoot();
  let file = root ? availableUpdate(root)?.file : undefined;
  if (!file) {
    const picked = await vscode.window.showOpenDialog({ canSelectFiles: true, canSelectFolders: false, filters: { 'VS Code eklentisi': ['vsix'] }, openLabel: 'Yeni heal-kit .vsix dosyasını seç' });
    if (!picked || picked.length === 0) return;
    file = picked[0].fsPath;
  }
  const name = path.basename(file);
  post({ type: 'output', text: `\nKurulu eklenti: ${extensionVersion}. Kuruluyor: ${name}\n` });
  try {
    await vscode.commands.executeCommand('workbench.extensions.installExtension', vscode.Uri.file(file));
  } catch (error) {
    post({ type: 'output', text: `Kurulamadı: ${error.message}\nElle: Extensions görünümü > ... > Install from VSIX... (eskisini kaldırmaya gerek yok)\n` });
    return;
  }
  post({ type: 'output', text: 'Kuruldu. Etkin olması için pencere yeniden yüklenmeli (ayarlarınız heal.env ve heal.config.json içinde durur, kaybolmaz).\n' });
  const answer = await vscode.window.showInformationMessage(`${name} kuruldu. Etkin olması için pencereyi yeniden yükleyin.`, 'Yeniden yükle');
  if (answer) vscode.commands.executeCommand('workbench.action.reloadWindow');
}

let running;
function runAction(id) {
  const root = kitRoot();
  const action = ACTIONS[id];
  if (action?.update) {
    updateExtension();
    return;
  }
  if (!root || !action) return;
  if (running) {
    post({ type: 'output', text: '\n(önceki işlem sürüyor, bitmesini bekleyin)\n' });
    return;
  }
  post({ type: 'start', label: action.label });
  output.appendLine(`\n> ${action.label}`);
  running = cp.spawn(settings().get('nodePath') || 'node', [path.join(root, 'tools', action.script), ...action.args], { cwd: root, env: childEnv(root) });
  const forward = chunk => {
    output.append(String(chunk));
    post({ type: 'output', text: String(chunk) });
  };
  running.stdout.on('data', forward);
  running.stderr.on('data', forward);
  running.on('error', error => {
    running = undefined;
    post({ type: 'done', code: -1, text: `node çalıştırılamadı: ${error.message}. Ayarlardan healKit.nodePath ile node.exe yolunu verin.` });
  });
  running.on('close', code => {
    running = undefined;
    post({ type: 'done', code });
  });
}

function post(message) {
  if (panel) panel.webview.postMessage(message);
}

// ---------- panel ----------

function openPanel(context) {
  if (panel) {
    panel.reveal();
    return;
  }
  panel = vscode.window.createWebviewPanel('healKit', 'Heal Kit', vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true });
  panel.onDidDispose(() => { panel = undefined; }, null, context.subscriptions);
  panel.webview.html = html();
  panel.webview.onDidReceiveMessage(message => {
    const root = kitRoot();
    if (message.type === 'ready') post({ type: 'state', state: readState() });
    else if (message.type === 'save') save(message);
    else if (message.type === 'run') runAction(message.id);
    else if (message.type === 'open' && root) {
      const file = { config: 'heal.config.json', obstacles: 'engeller.md', setup: 'KURULUM.md' }[message.what];
      if (file && fs.existsSync(path.join(root, file))) vscode.window.showTextDocument(vscode.Uri.file(path.join(root, file)));
      if (message.what === 'report') {
        const report = path.join(root, 'target', 'rapor.html');
        if (fs.existsSync(report)) vscode.env.openExternal(vscode.Uri.file(report));
        else post({ type: 'output', text: '\nÖnce "Durum raporu" ile raporu üretin.\n' });
      }
    } else if (message.type === 'pickRoot') {
      vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, openLabel: 'Kit klasörünü seç' }).then(picked => {
        if (!picked?.[0]) return;
        if (!isKit(picked[0].fsPath)) {
          vscode.window.showWarningMessage('Bu klasörde tools/mcp-server.mjs yok.');
          return;
        }
        settings().update('kitRoot', picked[0].fsPath, vscode.ConfigurationTarget.Global);
      });
    }
  }, null, context.subscriptions);
}

function html() {
  const nonce = Array.from({ length: 32 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');
  return `<!doctype html>
<html lang="tr"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<style nonce="${nonce}">
  body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 0 20px 24px; max-width: 1100px; }
  h1 { font-size: 1.35em; margin: 18px 0 2px; }
  h2 { font-size: 1.05em; margin: 22px 0 8px; padding-bottom: 4px; border-bottom: 1px solid var(--vscode-panel-border); }
  .meta { opacity: .8; font-size: .92em; line-height: 1.6; }
  .grid { display: grid; grid-template-columns: 230px 1fr; gap: 6px 12px; align-items: center; }
  label { font-weight: 600; }
  .hint { grid-column: 2; opacity: .65; font-size: .85em; margin: -3px 0 4px; }
  input[type=text], input[type=password], input[type=number] { width: 100%; box-sizing: border-box; padding: 4px 6px; color: var(--vscode-input-foreground);
    background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); font-family: var(--vscode-editor-font-family); }
  .picker { grid-column: 2; display: flex; gap: 6px; align-items: center; flex-wrap: wrap; margin-bottom: 6px; }
  .picker input[type=text] { width: 170px; }
  .picker button { margin: 0; }
  select { padding: 4px 6px; color: var(--vscode-dropdown-foreground); background: var(--vscode-dropdown-background); border: 1px solid var(--vscode-dropdown-border, transparent); }
  .secret { display: flex; gap: 8px; align-items: center; }
  .secret label { font-weight: 400; white-space: nowrap; }
  button { color: var(--vscode-button-foreground); background: var(--vscode-button-background); border: 0; padding: 6px 12px; margin: 0 6px 6px 0; cursor: pointer; }
  button:hover { background: var(--vscode-button-hoverBackground); }
  button.secondary { color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); }
  button:disabled { opacity: .5; cursor: default; }
  pre { background: var(--vscode-textCodeBlock-background); padding: 10px; min-height: 120px; max-height: 520px; overflow: auto; white-space: pre-wrap;
    font-family: var(--vscode-editor-font-family); font-size: var(--vscode-editor-font-size); }
  .warn { color: var(--vscode-editorWarning-foreground); }
  #saved { margin-left: 8px; opacity: .8; }
</style></head><body>
<h1>Heal Kit</h1>
<div class="meta" id="meta">yükleniyor...</div>
<div id="main" hidden>
  <h2>Makine ayarları ve şifreler (heal.env)</h2>
  <div class="grid" id="env"></div>
  <h2>Proje ayarları (heal.config.json)</h2>
  <div class="grid" id="config"></div>
  <p><button id="save">Kaydet</button><button class="secondary" data-open="config">heal.config.json dosyasını aç</button><span id="saved"></span></p>
  <h2>Dene</h2>
  <div id="actions"></div>
  <p><button class="secondary" data-open="report">Raporu tarayıcıda aç (fotoğraf için)</button><button class="secondary" data-open="obstacles">engeller.md</button><button class="secondary" data-open="setup">KURULUM.md</button></p>
  <h2 id="outputTitle">Çıktı</h2>
  <pre id="output"></pre>
</div>
<p id="noRoot" hidden>Açık çalışma alanında kit bulunamadı (içinde <code>tools/mcp-server.mjs</code> olan klasör). <button id="pick">Kit klasörünü seç</button></p>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const byId = id => document.getElementById(id);
  let state;

  function field(container, item, kind) {
    const label = document.createElement('label');
    label.textContent = item.label;
    label.htmlFor = kind + '-' + item.key;
    const input = document.createElement('input');
    input.id = kind + '-' + item.key;
    input.type = item.secret ? 'password' : item.type === 'number' ? 'number' : 'text';
    input.value = item.value;
    input.spellcheck = false;
    container.appendChild(label);
    if (item.secret) {
      input.placeholder = item.stored ? 'kayıtlı (değiştirmek için yazın)' : 'boş';
      const wrap = document.createElement('div');
      wrap.className = 'secret';
      const clear = document.createElement('input');
      clear.type = 'checkbox';
      clear.id = 'clear-' + item.key;
      const clearLabel = document.createElement('label');
      clearLabel.htmlFor = clear.id;
      clearLabel.textContent = 'sil';
      wrap.append(input, clear, clearLabel);
      container.appendChild(wrap);
    } else {
      container.appendChild(input);
    }
    const hint = document.createElement('div');
    hint.className = 'hint';
    hint.textContent = item.key + ' · ' + item.hint;
    container.appendChild(hint);
  }

  // A row under "Veri kaynakları": pick an alias read from tnsnames.ora, give it a name and a schema.
  function sourcePicker(container) {
    const row = document.createElement('div');
    row.className = 'picker';
    const tns = state.tns || { names: [], hidden: 0 };
    if (tns.names.length === 0) {
      row.textContent = tns.error ? 'tnsnames.ora: ' + tns.error
        : 'Takma adları listeden seçmek için yukarıda "tnsnames.ora dosyası" alanını doldurup kaydedin.';
      row.classList.add('hint');
      container.appendChild(row);
      return;
    }
    const name = document.createElement('input');
    name.type = 'text';
    name.placeholder = 'kısa ad (örnek: crm)';
    const alias = document.createElement('select');
    for (const item of tns.names) {
      const option = document.createElement('option');
      option.textContent = item;
      alias.appendChild(option);
    }
    const schema = document.createElement('input');
    schema.type = 'text';
    schema.placeholder = 'şema';
    const add = document.createElement('button');
    add.className = 'secondary';
    add.textContent = 'Kaynağı ekle';
    const note = document.createElement('span');
    note.className = 'hint';
    note.textContent = tns.names.length + ' takma ad' + (tns.hidden ? ' (canlı ortama benzeyen ' + tns.hidden + ' ad listelenmedi)' : '');
    add.addEventListener('click', () => {
      const short = name.value.trim();
      const owner = schema.value.trim().toUpperCase();
      if (!/^[\\w-]+$/.test(short) || !/^[\\w$#]+$/.test(owner)) {
        note.textContent = 'Kısa ad ve şema gerekli (harf, rakam, _).';
        return;
      }
      const sources = byId('config-db.sources');
      const allowed = byId('config-db.allowedDatabases');
      const kept = sources.value.split(',').map(item => item.trim()).filter(item => item && !item.toLowerCase().startsWith(short.toLowerCase() + '='));
      sources.value = [...kept, short + '=' + alias.value + '.' + owner].join(', ');
      const list = allowed.value.split(',').map(item => item.trim()).filter(Boolean);
      if (!list.some(item => item.toUpperCase() === alias.value)) allowed.value = [...list, alias.value].join(', ');
      name.value = '';
      schema.value = '';
      note.textContent = 'Eklendi. Kaydet\\'e basın, sonra "Veritabanı bağlantısını dene".';
    });
    row.append(name, alias, schema, add, note);
    container.appendChild(row);
  }

  function render() {
    byId('noRoot').hidden = Boolean(state.root);
    byId('main').hidden = !state.root;
    if (!state.root) {
      byId('meta').textContent = 'MCP: ' + state.mcp;
      return;
    }
    byId('meta').innerHTML = '';
    const lines = [
      'Proje: ' + state.root + '  ·  kit ' + state.version + '  ·  eklenti ' + state.extensionVersion
        + (state.update ? '  ·  YENİ SÜRÜM VAR: ' + state.update + ' ("Eklentiyi güncelle" düğmesine basın)' : ''),
      'Copilot MCP: ' + state.mcp + (state.mcpJson && state.mcp.startsWith('kayıtlı') ? '  (.vscode/mcp.json da aynı sunucuyu tanımlıyor; ikisinden biri yeter)' : '')
    ];
    if (state.configError) lines.push('heal.config.json okunamadı: ' + state.configError);
    lines.forEach((text, index) => {
      const div = document.createElement('div');
      div.textContent = text;
      if (index === 2) div.className = 'warn';
      byId('meta').appendChild(div);
    });
    for (const [id, items, kind] of [['env', state.env, 'env'], ['config', state.config, 'config']]) {
      byId(id).innerHTML = '';
      items.forEach(item => {
        field(byId(id), item, kind);
        if (item.key === 'db.sources') sourcePicker(byId(id));
      });
    }
    byId('actions').innerHTML = '';
    for (const action of state.actions) {
      const button = document.createElement('button');
      button.textContent = action.label;
      button.dataset.run = action.id;
      byId('actions').appendChild(button);
    }
  }

  document.addEventListener('click', event => {
    const target = event.target;
    if (target.dataset.run) vscode.postMessage({ type: 'run', id: target.dataset.run });
    if (target.dataset.open) vscode.postMessage({ type: 'open', what: target.dataset.open });
    if (target.id === 'pick') vscode.postMessage({ type: 'pickRoot' });
    if (target.id === 'save') {
      const env = {};
      for (const item of state.env) env[item.key] = { value: byId('env-' + item.key).value, clear: item.secret ? byId('clear-' + item.key).checked : false };
      const config = {};
      for (const item of state.config) config[item.key] = byId('config-' + item.key).value;
      vscode.postMessage({ type: 'save', env, config });
    }
  });

  window.addEventListener('message', event => {
    const message = event.data;
    if (message.type === 'state') { state = message.state; render(); }
    if (message.type === 'saved') { byId('saved').textContent = message.text; }
    if (message.type === 'start') { byId('outputTitle').textContent = 'Çıktı: ' + message.label + ' (çalışıyor...)'; byId('output').textContent = ''; }
    if (message.type === 'output') { byId('output').textContent += message.text; byId('output').scrollTop = byId('output').scrollHeight; }
    if (message.type === 'done') {
      byId('outputTitle').textContent = byId('outputTitle').textContent.replace(' (çalışıyor...)', '') + ' — çıkış kodu ' + message.code;
      if (message.text) byId('output').textContent += '\\n' + message.text;
    }
  });
  vscode.postMessage({ type: 'ready' });
</script>
</body></html>`;
}

module.exports = { activate, deactivate, _test: { tnsAliases, html, save, readState, readEnv, mcpDefinitions, availableUpdate, setVersion: version => { extensionVersion = version; } } };
