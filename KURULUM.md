# İş bilgisayarında kurulum

Bu rehber iki okuyucu için yazıldı: siz ve Copilot. VS Code sohbetinde `/kurulum` yazarsanız Copilot
aşağıdaki adımları sırayla uygular; elle de izlenebilir.

## Kısa yol: yalnızca eklenti dosyası

Bankaya tek dosya taşımak yeter: `heal-kit-<sürüm>.vsix`. Eklenti kit dosyalarını içinde taşır.

1. VS Code'da test projesini açın. Extensions görünümü > `...` > **Install from VSIX...** ile dosyayı kurun.
2. Sağ alttaki **Heal Kit** yazısına tıklayıp paneli açın.
   - Projede kit yoksa: **Kit dosyalarını "<klasör>" klasörüne kur** düğmesi.
   - Projede eski kit varsa: **Kit dosyalarını güncelle** düğmesi (eklenti açılışta da sorar).
3. Panelde alanları doldurup **Kaydet**, sonra **Hepsini kontrol et**.
4. **Sayfa için başlat** bölümüne sayfa adını yazıp **Başlat**.

"Kit dosyalarını güncelle" şunları yazar: `tools/`, `.github/`, `KURULUM.md`, `ayarla.cmd`,
`heal.env.example`, ve Java yardımcıları. Şunlara dokunmaz: `heal.env`, mevcut `heal.config.json`,
`run-tests.cmd`, `.gitignore`, `pom.xml`.

Java yardımcıları için kural:

| Dosya | Ne olur |
|---|---|
| `ServiceCalls.java` | Projede neredeyse orada güncellenir; yoksa `FailureHooks.java` dosyasının yanına konur. Paket satırı projenizinki olur. |
| `Shell.java`, `FailureHooks.java` | Kit'in yazdığı hâldeyse güncellenir. Sizde farklıysa (uyarlanmışsa) **dokunulmaz**; yeni hâli `target/heal/java/` altına bırakılır. |
| Hiçbiri projede yoksa | Üçü de `target/heal/java/` altına bırakılır; test paketinize bir kez elle taşırsınız. |

Değişen her dosyanın önceki hâli `target/heal/yedek/<tarih>/` altında durur. `tools/` altında kendi
düzenlemeniz varsa (bölüm 8) güncelleme onu ezer; yedekten bakıp yeniden uygulayın ya da ayarı
`heal.config.json` üzerinden verin.

Aşağıdaki "Taşınacak dosyalar" bölümü eklenti kurulamayan makineler ve elle kurulum içindir.

## Taşınacak dosyalar

Test projesinin (Selenide + Cucumber, `pom.xml`'in olduğu klasör) köküne kopyalanır:

| Ne | Nereye | Not |
|---|---|---|
| `tools/` | proje kökü | Betikler ve MCP sunucusu. Yalnızca Node ister, `npm install` gerekmez. |
| `.github/` | proje kökü | Copilot kuralları ve prompt dosyaları. Varsa mevcut `copilot-instructions.md` ile birleştirin. |
| `.vscode/mcp.json.example` | proje kökü | Yalnızca eklenti kurulamıyorsa: `mcp.json` adıyla kopyalanır (bölüm 4, Yol B). |
| `run-tests.cmd`, `ayarla.cmd`, `heal.env.example` | proje kökü | Test komutu, ayar girişi, ayar şablonu. |
| `heal.config.json` | proje kökü | Projeye özel ayarlar (bölüm 7). Kit'i uyarlamanın yolu budur. |
| `vscode-extension/dist/heal-kit-*.vsix` | VS Code'a kurulur | Ayar paneli ve otomatik MCP kaydı (bölüm 4). İsteğe bağlı. |
| `src/test/java/.../support/Shell.java` | projenin test paketine | Paket adını projeye göre değiştirin. |
| `src/test/java/.../hooks/FailureHooks.java` | projenin test paketine | Paket adını değiştirin; Cucumber `glue` yolu bu paketi kapsamalı. |

`.gitignore` dosyasına şu satırları ekleyin: `heal.env`, `target/`, `heal-gunluk.jsonl`, `heal-logs/`,
`heal-bilesenler.json`, `heal-db-defter.jsonl`, `heal-db-yapi.json`.

İş testleri için (bölüm 12) ayrıca: `support/TestData.java`, `steps/HealDbSteps.java` ve
`features/heal-db.feature`. `DemoGateway.java`, `DataDemoSteps.java` ve `data.feature` yalnızca deneme
ortamına aittir; taşınmaz.

`src/` altındaki React uygulaması, `package.json`, `index.html` ve `tools/dev/` yalnızca bu deneme
ortamına aittir; bankaya taşınmaz.

## 1. Ayarları ve şifreleri girin

İki yol var: VS Code eklentisinin paneli (bölüm 4; alanları formda görür, **Kaydet** dersiniz) ya da
`ayarla.cmd`. `ayarla.cmd` dosyasına çift tıklayın. Sırayla sorar; şifreler ve anahtar yazarken ekranda görünmez,
Enter mevcut değeri korur. Sonuç `heal.env` dosyasına yazılır, dosyayı yalnızca sizin kullanıcınız okuyabilir.

| Soru | Ne yazılır |
|---|---|
| Yerel LLM adresi | OpenAI uyumlu adres, sonu `/chat/completions`. Örnek biçim: `https://<llm-sunucusu>/v1/chat/completions` |
| LLM model adı | Sunucudaki tam ad. Bilmiyorsanız boş bırakın; 2. adım sunucudaki adları listeler. |
| LLM API anahtarı | Varsa. |
| Test kullanıcısı ve şifresi | Test kodu `System.getenv("APP_USERNAME")` ve `System.getenv("APP_PASSWORD")` ile okur. |
| React projesinin klasörü | UI projesinin kökü. |
| Java 17 klasörü | `JAVA_HOME` zaten Java 17 ise boş. |
| mvn.cmd yolu | Maven `PATH`'te ise ya da projede `mvnw.cmd` varsa boş. |
| Kurumsal settings.xml | `%USERPROFILE%\.m2\settings.xml` yerindeyse boş. |
| chromedriver.exe yolu | Selenium sürücüyü kendisi indirebiliyorsa boş. |

PowerShell betiği kurum politikasıyla engelliyse: `heal.env.example` dosyasını `heal.env` adıyla
kopyalayıp Not Defteri ile doldurun.

Copilot için kural: `heal.env` dosyasını açma, içeriğini okuma, sohbete ya da terminale yazdırma.
Değer gerekiyorsa kullanıcıdan `ayarla.cmd` çalıştırmasını iste.

## 2. Ortamı kontrol edin

```
node tools/kontrol.mjs
```

Panelde: **Hepsini kontrol et**. Tek listede şunlara bakar ve eksik olan her satırın altına hangi alanın
doldurulacağını yazar: Node, Java, Maven, tarayıcı, `pom.xml`, Java yardımcılarının güncelliği, yerel
modelin cevap verip vermediği, BFF ve BE deposuna ulaşılıp ulaşılmadığı, her veri kaynağına bağlantı.
Hiçbir şeyi değiştirmez. `[EKSİK]` düzeltilmesi gereken, `[UYARI]` ve `[BİLGİ]` isteğe bağlı olandır.

Panelde boş bırakılan iki alanı kit kendisi bulur ve bu listede söyler: `tnsnames.ora` (Oracle istemcisinin
`TNS_ADMIN` ya da `ORACLE_HOME` klasöründen) ve JDBC sürücüsü (Maven'in `settings.xml` dosyasındaki
`localRepository` klasörü, varsayılan `.m2`, Oracle istemcisi ve projenin `lib` klasörleri). Panel alanı
doluysa o kullanılır.

Yalnızca temel ortam için:

```
node tools/doctor.mjs
```

Her satır `[ OK ]`, `[UYARI]` ya da `[HATA]` ile başlar ve altında düzeltme yolu yazar. Gizli
değerler yazdırılmaz. `[HATA]` kalmayana kadar düzeltip tekrar çalıştırın.

## 3. Sık çıkan sorunlar

**Java.** Selenide 7 Java 17 ister. Makinede birden fazla Java varsa `HEAL_JAVA_HOME` ile 17 olanı
gösterin; sistem `JAVA_HOME`'una dokunmanız gerekmez.

**Maven.** Sırayla şunlar denenir: `HEAL_MVN`, projedeki `mvnw.cmd`, `PATH`'teki `mvn`. IntelliJ
kuruluysa onunla gelen Maven kullanılabilir:
`<IntelliJ>\plugins\maven-plugin\lib\maven3\bin\mvn.cmd`.

**Maven bağımlılıkları inmiyor** (`bagimlilik-indirilemedi`). Kurum ağında Maven Central genellikle
kapalıdır; bağımlılıklar kurumsal depodan (Nexus/Artifactory) gelir. Bunun ayarı `settings.xml`
dosyasındadır. Diğer Java projelerinizde çalışan `settings.xml` aynen kullanılır: ya
`%USERPROFILE%\.m2\settings.xml` konumunda durur ya da yolu `HEAL_MAVEN_SETTINGS` ile verilir.
Depo kullanıcı adı ve şifresi o dosyanın `<servers>` bölümüne yazılır, `heal.env`'e değil.
Yeni bir bağımlılık gerekmez; `pom.xml`'e eklenenler yalnızca Selenide, Cucumber ve TestNG'dir.

**Tarayıcı sürücüsü** (`tarayici-baslamadi`). Selenium, Chrome sürümüne uyan sürücüyü internetten
indirmeye çalışır. Çıkış yoksa: kurum içinden Chrome ile aynı ana sürümde `chromedriver.exe` edinin,
yolunu `HEAL_CHROMEDRIVER`'a yazın. `doctor` iki sürümü karşılaştırır. Chrome otomatik güncellenirse
sürücü de güncellenmelidir.

**Uygulama açılmıyor** (`uygulama-acilmiyor`). Testin açtığı adres `pom.xml`'deki `app.url`
değeridir; ortamınıza göre değiştirin ya da `run-tests.cmd -Dapp.url=<adres>` ile verin
(adreste `?` varsa komut satırından vermeyin, `pom.xml`'e yazın).

**LLM'e bağlanılamıyor.** Sertifika hatasında kurum kök sertifikasının `.pem` dosyasını
`NODE_EXTRA_CA_CERTS` ortam değişkeniyle gösterin. `401/403` anahtar, `404` adres hatasıdır
(adresin sonu `/chat/completions` olmalı). Model adı yanlışsa `doctor` sunucudaki adları listeler.
LLM zorunlu değildir; boşken healer kuralla çalışır ve kararsız kaldığı durumu Copilot'a bırakır.

## 4. VS Code eklentisi ve Copilot'a MCP olarak ekleme

### Yol A: eklenti (önerilen)

1. VS Code'da Eklentiler görünümü > `...` menüsü > **Install from VSIX...** >
   `vscode-extension/dist/heal-kit-<sürüm>.vsix`. Komut satırından:
   `code --install-extension vscode-extension\dist\heal-kit-<sürüm>.vsix`
2. Test projesini (ya da onu içeren klasörü) açın ve klasöre güvenin. Eklenti, içinde
   `tools/mcp-server.mjs` olan klasörü kendisi bulur; bulamazsa panelde **Kit klasörünü seç** çıkar.
3. Sağ alttaki **Heal Kit** yazısına tıklayın (ya da komut paleti: **Heal Kit: Paneli aç**).

Eklenti iki iş yapar:

- **MCP kaydı.** Kit'in MCP sunucusunu VS Code'a kendisi tanıtır; `mcp.json` düzenlemek gerekmez.
  Panelin üstünde `Copilot MCP: kayıtlı (eklenti üzerinden)` yazar. Copilot sohbetinde modu
  **Agent** yapın; araçlar düğmesinde **Heal Kit** altında `heal_...` araçları görünür. İlk
  kullanımda VS Code sunucuyu başlatmak için onay ister.
- **Panel.** `heal.env` ve `heal.config.json` alanlarını formdan girersiniz. Şifre alanları
  yazarken görünmez ve kaydedildikten sonra panele geri gönderilmez; yalnızca "kayıtlı" yazar.
  **Dene** bölümündeki düğmeler: ortam kontrolü, LLM denemesi, proje profili, testleri koşma,
  durum raporu, kayıt listesi, son kayıt. Çıktı panelin altında görünür.

Eklenti ile `.vscode/mcp.json` aynı sunucuyu tanımlar; ikisi birlikte durursa araçlar iki kez
görünür ve panel bunu söyler. Bu yüzden kit `mcp.json` dosyasını `mcp.json.example` adıyla getirir;
eklentiyi kullanıyorsanız ona dokunmayın.

Eklenti kurulamıyorsa (kurum VSIX kurulumunu kapatmışsa) ya da VS Code sürümü eski ise
(panel "bu VS Code sürümü eklentiden MCP kaydını desteklemiyor" der) Yol B'yi kullanın.

### Yol B: .vscode/mcp.json

1. `.vscode/mcp.json.example` dosyasını `.vscode/mcp.json` adıyla kopyalayın ve test projesini VS Code'da
   açın (UI projesiyle birlikte çok köklü çalışma alanı da olur).
2. `.vscode/mcp.json` dosyasını açın; `heal` sunucusunun üstünde **Start** bağlantısı çıkar. Tıklayın
   ve çıkan güven sorusunu onaylayın. Durum `Running` olur.
3. Copilot sohbetinde modu **Agent** yapın. Araçlar düğmesinde `heal` altında araçlar görünür.

### Araçlar

Copilot 13 araç görür; birbirine yakın işler tek aracın `action` değeridir:

| Araç | action değerleri |
|---|---|
| `heal_setup` | `check` (her şeyi dener), `doctor`, `llm_test`, `project_profile` |
| `heal_testids` | `audit`, `apply`, `verify` |
| `heal_step_catalog` | |
| `heal_run_and_heal` | |
| `heal_why_failed` | |
| `heal_rules` | `draft`, `coverage`, `review` |
| `heal_code` | `status`, `map`, `read`, `search` |
| `heal_service` | `record`, `profile`, `ask` |
| `heal_page` | `profile`, `ask` |
| `heal_db` | `status`, `sources`, `check`, `schema`, `profile`, `ask`, `recipes`, `leftovers` |
| `heal_report` | `summary`, `log`, `components` |
| `heal_record_obstacle`, `heal_note` | |

0.12 ve öncesindeki tek tek adlar (`heal_db_schema`, `heal_service_record` ...) çağrıldığında hâlâ çalışır.

Araçlar görünmüyorsa:

- Komut paletinde **MCP: List Servers** ile sunucunun durumuna ve çıktısına bakın.
- VS Code ayarlarında `chat.mcp` ile başlayan ayarların kapalı olmadığını kontrol edin.
- Kurumunuz Copilot'ta MCP'yi politika ile kapatmış olabilir. O durumda MCP kullanılamaz; akış
  aynı betikleri terminalden çağırarak çalışır (prompt dosyaları iki yolu da tarif eder) ve panelin
  düğmeleri çalışmaya devam eder.
- `node` komutu VS Code'un `PATH`'inde değilse eklenti ayarında `healKit.nodePath` (Yol B'de
  `mcp.json` içindeki `command`) alanına `node.exe`'nin tam yolunu yazın.

MCP sunucusu yalnızca `tools/` altındaki betikleri çalıştırır; ek paket istemez. Ağa yalnızca
`heal.env`'de adresini verdiğiniz yerel LLM için çıkar.

## 5. İlk deneme

1. Şablon projede test-id'si olan tek bir ekran için elle tek bir smoke senaryosu çalıştırın
   (`run-tests.cmd`). Shell'in shadow root'unun `open` olduğunu ve hook'un `target/heal/` altına
   döküm yazdığını bu doğrular.
2. Sonra Copilot sohbetinde bir React sayfası açıkken `/sayfa-testi-yaz` yazın.

Çözülemeyen her sorun `engeller.md` dosyasına yazılır.

### Bir sayfaya başlamak: tek adım

Panelde **Sayfa için başlat**: sayfa adını yazın, **Başlat** deyin. Terminalden:

```
node tools/basla.mjs --sayfa <ad> [--etiket @etiket] [--entry <sayfa dosyası>]
```

Sırayla şunları yapar; yapamadığı adımı nedenini yazıp atlar, gerisi sürer:

1. Sayfanın giriş dosyasını UI projesinde sayfa adından bulur (aynı adda dosya, ya da aynı adda klasörün
   `index` dosyası). Birden çok aday varsa listeler; birini "Sayfanın giriş dosyası" alanına yazarsınız.
2. Senaryo etiketini `.feature` dosyalarında sayfa adından bulur (`@<ad>`).
3. O senaryoyu koşar; servis cevaplarını ve ekranları kaydeder.
4. Yerel modele taslak kuralları çıkartır. Taslak 3 saat saklanır; Copilot `heal_rules` (action: `draft`) ile aynı
   taslağı alır, yerel model kodu ikinci kez okumaz (`--taze` ya da aracın `refresh` girdisi yeniler).
5. Copilot sohbetini hazır komutla açar (`/is-kurallari-cikar <ad> · ...`). Komut panoya da kopyalanır;
   sohbet kendiliğinden açılmazsa Agent modunda yapıştırın.

Size kalan: Enter'a basmak, çıkan kural tablosunu gözden geçirmek, sonra `/is-testi-yaz <ad>`.

## 6. Durumu dışarı aktarma (fotoğraf için rapor ve kayıtlar)

Üç katman var; hepsi yereldir ve git'e girmez:

| Katman | Dosya | İçinde ne var |
|---|---|---|
| Günlük | `heal-gunluk.jsonl` | Her betik çalışması için tek satır: ne çalıştı, nasıl bitti, kayıt numarası (`R0012`). |
| Kayıtlar | `heal-logs/R0012-heal.log` | O çalışmanın **tamamı**: ekrana yazılan her şey, testin tam çıktısı, aday sıralaması ve puanları, LLM'e giden istek ve gelen cevap, süreler, çıkış kodu. Son 300 kayıt tutulur. |
| Engeller | `engeller.md` | Çözülemeyen her hata (`E01`, `E02`...), hangi kayıtta olduğu ile birlikte. |

**Özet rapor** (bir iki ekran):

```
node tools/rapor.mjs
```

Bölümleri: ortam kontrolü; **uyarlama** (varsayılandan farklı ayarlar ve bu makinede değiştirilmiş kit
dosyaları); **proje profili**; LLM denemesinin sonucu; her adımın kaç kez çalışıp kaç kez iyi bittiği;
koş-ve-onar sonuçları; son engeller; notlarınız; son olaylar (kayıt numaralarıyla).

**Bir çalışmanın ayrıntısı:**

```
node tools/rapor.mjs --loglar              kayıtların listesi
node tools/rapor.mjs --log R0012           o kaydın son sayfası
node tools/rapor.mjs --log R0012 --sayfa 2 belirli sayfa
node tools/rapor.mjs --log son --ara Exception   yalnızca o metni içeren satırlar
```

Kayıt sayfalanır (38 satır, 96 sütun). Çerçeve kodunun stack satırları atılır; `--ham` ile kalır.

- **Fotoğraf için:** `target/rapor.html` dosyasını tarayıcıda açın (panelde **Raporu tarayıcıda aç**);
  yazı büyük ve siyah-beyazdır, her sayfa ekranı tam doldurur. Son çalıştırdığınız rapor komutu ne
  ürettiyse (özet, engel, kayıt) o dosyada o vardır.
- **Tek bir engelin ayrıntısı:** `node tools/rapor.mjs --engel E03`
- **Kendi notunuz:** `node tools/rapor.mjs --not "giriş adımı OTP istiyor"`
- **Yeni dönem:** `node tools/rapor.mjs --sifirla` günlüğü arşivleyip sıfırdan başlatır.

**Kayıtlarda ne yoktur:** şifre ve anahtar değerleri, sunucu adları, IP'ler, dosya yolları, e-postalar,
uzun sayılar ve alanlara yazılan değerler otomatik çıkarılır. LLM isteğinde Page Object kodu kayda
alınmaz (yalnızca satır sayısı yazılır). **Ne vardır:** test çıktısındaki sınıf, paket ve step adları,
test-id'ler, etiket metinleri. Kurum ya da proje adını içeren kelimeleri `heal.config.json` içindeki
`maskWords` listesine yazın; yeni kayıtlarda `<gizli-1>` olarak görünür. Temizlik en iyi çabadır:
dışarı çıkarmadan önce okuyun ve kurumunuzun kurallarına uyun.

### Koşuyu canlı izleme

Testler koşarken çıktı anında `heal-logs/canli.log` dosyasına yazılır. Dosyayı VS Code'da açık tutun;
kendiliğinden yenilenir. Koşu bitince dosya, diğer kayıtlar gibi temizlenmiş haliyle yeniden yazılır.
Koşu sürerken içinde ham çıktı vardır; fotoğrafını koşu bittikten sonra çekin.

## 7. Projeye uyarlama: heal.config.json

Banka projesi bu deneme ortamından farklıysa **betikleri değil bu dosyayı** değiştirin. Rapor,
varsayılandan farklı her değeri `UYARLAMA` bölümünde gösterir; böylece kodu görmeyen biri de
kurulumun nasıl uyarlandığını anlar.

| Anahtar | Varsayılan | Ne zaman değişir |
|---|---|---|
| `testIdAttribute` | `data-test-id` | Ekranlar `data-testid`, `data-qa` gibi başka bir nitelik kullanıyorsa. Betikler, `Shell.java` ve `FailureHooks.java` aynı değeri buradan okur. |
| `testIdFormat` | `{prefix}-{page}-{type}-{name}` | Id'nin kuruluş sırası. Kurum standardı başka sıradaysa (`{page}-{name}-{type}`). |
| `testIdPrefix` | boş | Proje öneki (`workflow`). Her önerilen id bununla başlar; mevcut id'lerde yoksa "kurala uymayan" sayılır. |
| `testIdTypes` | `btn`, `input`, `alert`... | Tür sözcükleri. Yalnızca değiştirmek istediklerinizi yazın: `{"select": "combobox"}`. |
| `subComponentSegment` | `component` | Alt bileşenin içindeki id'lerde orta bölüm: bileşenin adı (`component`) ya da sayfanın adı (`page`). |
| `idCoverage` | `all` | Hangi elemanlara id önerilir. `all`: sayfanın her dalındaki her etkileşimli eleman ve her bileşen (yalnızca yerleşim ve altyapı bileşenleri hariç). `interactive`: yalnızca testin tıkladığı, doldurduğu ya da doğruladığı elemanlar. |
| `skipComponents` | `Row`, `Col`, `Provider`... | Hiç id almayacak bileşen adları (düzenli ifade; kütüphanenin ortak öneki çıkarıldıktan sonraki ad). Denetim çıktısındaki "Id önerilmeyen bileşenler" satırı neyin atlandığını gösterir. |
| `importAliases` | boş | UI projesinin `tsconfig.json` dışında tanımlı import kısaltmaları: `{"@app/": "src/app/"}`. Denetim "Çözülemeyen yerel import" derse buraya eklenir. `tsconfig.json` içindeki `paths`, `@/` ve `src` altındaki yalın yollar kendiliğinden tanınır. |
| `db` | boş | İş testlerinin veri katmanı (bölüm 12): `gatewayClass`, `dialect` (`oracle`), `allowedDatabases`, `sources` (adlandırılmış veri kaynakları: `name`, `database`, `schema`). |
| `javaTestRoot` | `src/test/java` | Test kaynakları başka klasördeyse (çok modüllü proje: `ui-tests/src/test/java`). |
| `featureRoot` | `src/test/resources` | Feature dosyaları başka klasördeyse. |
| `testCommand` | `.\\run-tests.cmd` | Testler başka komutla koşuyorsa (`mvn -q -B verify -Pui`, `gradlew test`). `HEAL_TEST_CMD` bunu makine bazında ezer. |
| `tagArgument` | `-Dcucumber.filter.tags=` | Etiket başka parametreyle veriliyorsa (`-Dgroups=`, `-Dtags=`). |
| `extraTestArgs` | `[]` | Her koşuya eklenecek sabit argümanlar (`["-Denv=test"]`). |
| `maxHealRuns` | `3` | Bir onarma oturumundaki en fazla koşu. |
| `confidentScore`, `confidentMargin` | `0.55`, `0.15` | Kuralın LLM'e sormadan karar verme eşiği. Yanlış onarım görürseniz yükseltin. |
| `snippetChars` | `4000` | LLM'e giden sayfa parçasının üst sınırı. |
| `ignoreFramesIn` | `["support","hooks"]` | Stack'te atlanacak paketler: yardımcı sınıflarınız başka paketteyse (`"core"`, `"base"`). Kalan ilk satır Page Object sayılır. |
| `extraFailureKinds` | `{}` | Projeye özgü hata sınıfları: `{"oturum-dustu": "Session expired|401 Unauthorized"}`. Healer bunları onarmaya çalışmaz, sınıfıyla kaydeder. |
| `extraComponentKinds` | `{}` | Tasarım sistemi bileşen adları: `{"input": "^(Bnk)?(TextBox|AmountField)$", "button": "ActionLink"}`. Denetim bu bileşenleri o türde eleman sayar. |
| `assertableClassPattern` | hata/başarı sınıfları | Mesaj ve sonuç panellerini tanıyan sınıf adı kalıbı. |
| `maskWords` | `[]` | Kayıt ve raporlarda gizlenecek kelimeler. |

JSON kuralları: çift tırnak, sonda virgül yok, ters bölü çift yazılır (`"\\d+"`). Dosya
bozulursa `doctor` ve rapor bunu söyler, betikler varsayılanla çalışır.

Makineye özel olan her şey (yollar, adresler, şifreler) `heal.env`'dedir; projeye özel olan her şey
`heal.config.json`'dadır. İkincisi git'e girebilir, birincisi girmez.

## 8. Ayar yetmezse: kit dosyasını değiştirmek

Bazen bir betiği ya da `run-tests.cmd` dosyasını yerinde değiştirmek gerekir. Bunu yapabilirsiniz;
kodu dışarı çıkarmanız gerekmez:

- `tools/manifest.json` her kit dosyasının yayındaki halinin satır satır parmak izidir. Rapor,
  `UYARLAMA` bölümünde değişen dosyaları şöyle listeler:
  `~ tools/heal.mjs +4 -1 eski satir 208-209` — dört satır eklendi, yayındaki dosyanın 208-209.
  satırları artık yok. Kodun kendisi görünmez; kit sürümü ve satır numarası, değişikliğin nerede
  olduğunu anlamaya yeter.
- Ne yaptığınızı bir cümleyle not edin: `node tools/rapor.mjs --not "heal.mjs: hata metni bizde
  Türkçe geliyor, 'Eleman bulunamadı' kalıbını ekledim"`.
- Aynı ihtiyaç kalıcıysa bir sonraki kit sürümünde ayar anahtarına dönüştürülür; o zaman yerel
  değişikliği geri alıp ayarı kullanırsınız.

`Shell.java` ve `FailureHooks.java` projenize kopyalandığı ve paket adı değiştiği için manifest'te
yoktur. Yeni kit sürümüne geçerken paneldeki "Kit dosyalarını güncelle" düğmesi ikisini, sizde
uyarlanmamışlarsa günceller.

## 9. Proje profili

```
node tools/profil.mjs
```

Test projesinin ve UI projesinin yapısını sayılarla çıkarır: Selenide/Cucumber sürümleri, koşucu
(TestNG/JUnit), step ve Page Object sayıları, locator türlerinin dağılımı (`byTestId`, XPath, CSS...),
kodda geçen test-id nitelikleri, açık/kapalı shadow root sayısı, uzak tarayıcı kullanımı, React ve
derleme aracı sürümleri. Kod, sınıf adı, paket adı içermez. Kurulumdan sonra ve büyük
değişikliklerden sonra bir kez çalıştırın; sonuç raporun `PROJE PROFILI` bölümünde görünür.

## 10. Yerel LLM'i deneme

```
node tools/llm-test.mjs
```

Bağlantıyı, model listesini ve uydurma bir sayfa üzerinde üç onarma vakasını dener (id değişmiş, id
hiç yok, doğru cevap yok). Modelin cevabı nasıl sardığını (düşünme bloğu, kod çiti, ek metin) ve
süreleri raporlar. Projeden hiçbir şey gönderilmez. Tam istek ve cevaplar o çalışmanın kaydındadır:
`node tools/rapor.mjs --log son`.

## 11. Bileşen kataloğu

Akış, karşılaştığı her UI bileşenini (tasarım sistemi kütüphanesi, yerel bileşen, custom element)
`heal-bilesenler.json` dosyasına işler (git'e girmez). Kaynakları:

| Ne zaman | Ne kaydedilir |
|---|---|
| Denetim (adım 1) | Bileşenin adı, geldiği paket, sayfada verilen prop'ların **adları ve değer türleri** (metin, ifade, fonksiyon, bayrak...), içerikle mi kullanıldığı. Paketin `.d.ts` ya da `propTypes` tanımı bulunursa bileşenin tanımladığı prop'lar ve tipleri. |
| Doğrulama (adım 7) | Test-id'nin DOM'a ulaşıp ulaşmadığı; ulaştıysa hangi etikete (`<button>`, `<div>`...), shadow root olup olmadığı, içindeki etkileşimli elemanlar; Page Object'lerin o eleman üzerinde çağırdığı Selenide eylemleri. |
| Koş ve onar (adım 6) | Locator dışı bir hata bir test-id'yi adıyla anıyorsa o bileşenin altına düşen koşu olarak yazılır. |

```
node tools/rapor.mjs --bilesenler          bütün bileşenler, pakete göre
node tools/rapor.mjs --bilesen AcmeInput   tek bileşen: tanımlı prop'lar, verilen prop'lar, DOM, eylemler, sonuç
```

Her bileşen için bir sonuç satırı çıkar:

- `id doğrudan <button> üzerinde`: eylemler doğrudan çalışır.
- `id <div> sarmalayıcısında; iç eleman: input`: yazma ve seçme iç elemana yapılır
  (`byTestId("...").$("input")`).
- `id DOM'a ulaşmadı`: bileşen prop'u aktarmıyor; kütüphanede ya da bileşende değişiklik gerekir.

Katalogda prop **değerleri**, dosya yolları ve kod yoktur; bileşen ve prop adları vardır. Özet raporun
`BILESENLER` bölümü sorunlu bileşenleri adıyla listeler; ayrıntı sayfaları da `target/rapor.html`
üzerinden fotoğraflanabilir.

## 12. İş testleri: kurallar ve test verisi

Smoke testleri çalıştıktan sonraki aşama. Üç komut var:

| Komut | Ne yapar |
|---|---|
| `/veri-kurulumu` | Bir kez. Veri katmanını projenin mevcut SQL yardımcısına bağlar. |
| `/is-kurallari-cikar <sayfa>` | UI, BFF ve BE kodunu okuyup kural tablosu çıkarır (`is-kurallari/<sayfa>.md`). Dosya değiştirmez; tabloyu siz onaylarsınız. |
| `/is-testi-yaz <sayfa>` | Onaylanan kurallar için veriyi hazırlayan, ekranı süren ve sonucu doğrulayan senaryoları yazar, koşar. |

Tek komut yeter: **`/is-testi-yaz <sayfa>`**. Komut dokuz adımı sırayla yürütür, eksik olanı kendisi
tamamlar ve her adımın sonunda `Adım N/9 tamam` yazar: durum → veri katmanı → veri kaynakları →
kurallar → **sizin onayınız** → tablo yapısı → veri tarifleri → senaryolar ve koşu → temizlik ve özet.
Diğer iki komut, aynı adımları tek başına çalıştırmak içindir.

Nerede olduğunuzu görmek için panelde **İş testi durumu** düğmesi (ya da terminalde):

```
node tools/db.mjs --durum                   genel hazırlık
node tools/db.mjs --durum --sayfa <sayfa>   o sayfanın kural tablosu ve onayı dahil
```

Çıktı her adım için `TAMAM` ya da `EKSİK` ve sıradaki adımı yazar.

### Panelde doldurulacaklar

Eklentinin güncel sürümü gerekir (`vscode-extension/dist/` içindeki `.vsix`). Eskisini kaldırmaya
gerek yok; üzerine kurulur (aşağıda "Eklentiyi güncellemek"). **Test projesine dosya kopyalamak
gerekmez.**

| Alan | Ne yazılır |
|---|---|
| tnsnames.ora dosyası | Dosyanın tam yolu (dosyanın durduğu klasör de olur). Kit tablo yapısını buradaki takma adlarla okur. |
| JDBC sürücüsü (.jar) | ojdbc dosyasının tam yolu. Boşsa kullanıcı klasöründeki `.m2` içinde aranır. |
| Veritabanı kullanıcısı, Veritabanı şifresi | Test ortamında okuma yetkisi olan kullanıcı. Şifre yalnızca `heal.env` içinde durur. |
| Veri kaynakları | Virgülle `ad=VERITABANI.SEMA`. Örnek: `musteri=TESTDB.CRM, kart=TESTDB.CARD`. Adı siz seçersiniz. |
| İzinli test veritabanları | Kit'in bağlanabileceği veritabanı adları. Kaynaklardaki veritabanları burada da olmalı. |
| BFF projesinin klasörü, BE projesinin klasörü | Kodun bilgisayardaki klasörü. Yoksa boş; kurallar o zaman yalnızca UI'dan çıkar. |
| Tablolardan örnek kayıt okunsun | İsteğe bağlı; `evet` yazılırsa kolon profili ve yerel modele soru açılır (aşağıda "Tablolardaki değerleri tanımak"). |
| Veri gateway sınıfı | Boş bırakın. |

### Copilot veritabanına nasıl ulaşır

*tnsnames.ora dosyası* alanını doldurup kaydedince *Veri kaynakları* alanının altında bir satır
belirir: kısa ad, **dosyadan okunan takma adların listesi**, şema ve **Kaynağı ekle** düğmesi. Düğme
kaynağı `ad=TAKMA_AD.SEMA` olarak ekler ve takma adı izinli listeye yazar; sonra **Kaydet**.

Bağlantıyı kit'in kendi küçük programı kurar (`tools/db/HealDbProbe.java`; JDK ile tek dosya olarak
çalışır, derleme ya da proje değişikliği yok). Bu program:

- yalnızca iki iş yapar: bağlantıyı dener ve adı verilen tabloların yapısını okur;
- **SQL kabul etmez**, yalnızca ad alır (veritabanı, şema, tablo); Copilot onunla sorgu çalıştıramaz;
- bağlantıyı **salt okunur** açar ve yalnızca sözlük görünümlerini sorgular: tablo satırı okumaz;
- izinli listede olmayan bir veritabanına bağlanmaz.

Adı canlı ortama benzeyen takma adlar (LIVE, PROD, PRD, DRC, CANLI) panel listesinde gösterilmez.
Bir veritabanının ayrı kullanıcısı varsa `heal.env` içine elle: `HEAL_DB_USER_<TAKMA_AD>` ve
`HEAL_DB_PASSWORD_<TAKMA_AD>`.

Kaynak tanımlandıktan sonra Copilot'a yalnızca adını söylersiniz: "limitler sayfasına iş testi yaz,
veriler **musteri** kaynağından". Copilot veritabanı ve şema adını tahmin etmez; ad tanımlı değilse durur.

```
node tools/db.mjs --kaynaklar               tanımlı kaynaklar
node tools/db.mjs --baglanti                her kaynağa bağlanmayı dener
node tools/db.mjs --baglanti --kaynak <ad>  yalnızca birini
```

### Test kodu veritabanına nasıl ulaşır

Projenin bugünkü yöntemiyle. Copilot mevcut testlerinizde SQL yardımcınızın nasıl çağrıldığına bakar
(veritabanı adı, şema, sorgu; cevabın nasıl okunduğu) ve yeni senaryolarda aynı kalıbı kullanır.
Yardımcınızın beklediği veritabanı adı tnsnames.ora'daki takma addan farklıysa test kodunda
yardımcınızın adı kullanılır; kaynak tanımı yalnızca kit'in okuması içindir.

Her ekleme kendi silme komutuyla yazılır ve senaryo düşse de çalışacak bir hook'ta silinir.
Eklenenlerin otomatik silinmesini ve yarıda kalan koşuların kaydını isterseniz `TestData` sınıfını
kullanabilirsiniz (aşağıda "İsteğe bağlı: TestData"); zorunlu değildir.

### Servisin döndürdüğüne bağlı kurallar

Bazı kurallar kodu okuyarak çıkmaz: sayfa bir servisten liste alır ve ekran o listedeki kodlara,
bayraklara, tutarlara göre değişir. Bunun için üç araç var.

**1. Kayıt.** `ServiceCalls.java` dosyasını test projesinin `hooks` paketine kopyalayın (paket satırını
düzeltin; `FailureHooks.java` ile aynı yer). Sonra:

```
node tools/servis.mjs --kaydet --etiket @sayfa
```

Sayfanın senaryoları koşarken tarayıcıdaki her servis çağrısı kaydedilir (Edge ve Chrome'da sayfa
yüklenirken yapılan çağrılar dahil). Kayıt proje klasörünün **dışında**, kullanıcının geçici
klasöründe durur.

**2. Profil: Copilot'un gördüğü.** Değerler değil, şekil:

```
GET /api/accounts   (1 çağrı, durum 200)
  accounts            liste        3 eleman
  accounts[].type     metin        kod: CHK, DEP, SAV
  accounts[].balance  sayı         değerler: 0, 12500, 48000
  accounts[].blocked  evet/hayır   evet: 1, hayır: 2
  accounts[].iban     metin        GİZLİ (3 farklı değer, uzunluk 26..26)
```

Kodlar, kısa etiketler, sayılar, tarihler, evet/hayır alanları ve müşteri no, kullanıcı no, hesap no
gibi iç numaralar görünür. Gizlenen yalnızca kişisel veridir: kişi adı, telefon, e-posta, IBAN, adres,
kimlik no, kart no, doğum tarihi, parola. Bunlar hem alan adından hem değerin biçiminden tanınır
(e-posta, telefon, IBAN, denetim hanesi tutan kart ve kimlik numarası). Bunların dışındaki her alanın
değerleri gösterilir (çok değerli alanlarda ilk 40). Kural kaçırabilir:
gizlenmesi gereken bir alan görünüyorsa adını panelde *Servis profilinde gizlenecek alanlar* alanına
yazın. Tersi de olabilir: kişisel veri olmadığı halde gizlenen bir kod alanı (örneğin kart numarası
biçimine uyan bir ürün kodu) için adını *Servis profilinde her zaman görünecek alanlar* alanına yazın. Yerel modelin
yorumunda yalnızca gizli alanların değerleri kesilir; görünür bir alanın da taşıdığı değer (tip kodu
301 gibi) olduğu gibi kalır. Sayıların da görünmemesi için *Servis profilinde gösterilen* alanına `shape` yazın.

**3. Yorum: yerel model.** Panelde *Veriyi yerel LLM yorumlasın* alanına `evet` yazarsanız
Copilot yerel modele soru sorabilir ("bloke kayıtlarda ortak olan ne?"). Yerel model cevapların **tam
değerlerini** okur; Copilot'a yalnızca modelin cevabı gider ve gizli alanların değerleri cevaptan
kesilir. Yerel model banka içinde çalışmıyorsa bu ayarı açmayın.

```
node tools/servis.mjs --profil [--uc <adres parçası>]
node tools/servis.mjs --sor "<soru>" [--uc <adres parçası>]
```

**Testte.** Senaryo sabit değer beklemez, o an gelen cevabı okur:

```java
Map<String, Object> answer = ServiceCalls.last("/api/accounts").json();
```

ve listedeki her eleman için ekranı doğrular. Servisin döndürdüğü liste yarın değişse de senaryo
geçerli kalır.

Sınırlar: tarayıcı, BFF'in arkadaki servislere yaptığı çağrıları görmez; görünen, BFF'in sayfaya
döndürdüğü cevaptır. Yerel modelin söylediği bir yorumdur; kural tablosuna koddaki karşılığı bulununca
ya da siz doğrulayınca girer.

### Test verisinde olmayan durumlar: değiştirilmiş cevap

Kayıt, senaryonun gördüğü tek durumu gösterir. Bir kural test verisinde hiç gelmeyen bir değere bağlıysa
(bir tip kodu, boş liste, servis hatası) senaryo sayfanın **okuduğu cevabı** değiştirebilir:

```java
ServiceCalls.change("/adres-parcasi", "liste[0].type", "301");   // bir alan ("liste[].alan": her eleman)
ServiceCalls.answerWith("/adres-parcasi", "{\"liste\":[]}");      // cevabın tamamı
ServiceCalls.answerStatus("/adres-parcasi", 500);                 // HTTP durumu
```

Sayfa gerçek çağrıyı yine yapar; değişen yalnızca tarayıcıda sayfaya verilen cevaptır (`fetch` ve
`XMLHttpRequest`). Değişiklik o senaryoyla sınırlıdır, senaryo bitince kaldırılır. Sunucuya ve veritabanına
hiçbir şey gitmez.

Sınırı: bu senaryolar **ekranın** kuralını sınar ("bu cevap gelirse ekran şunu yapar"). Servisin o cevabı
gerçekten verdiğini ve sunucu tarafındaki kuralları sınamaz; onlar için gerçek veri gerekir. Bu yüzden
senaryolara `@degistirilmis-cevap` etiketi verilir ve kapsam raporunda `*` ile ayrı gösterilir. Edge ve
Chrome'da sayfa yenilense de geçerlidir; başka tarayıcıda yalnızca o an açık olan sayfada çalışır.

### Kural kapsamı: hangi kuralın testi var

```
node tools/kapsam.mjs --sayfa <ad>            rapor
node tools/kapsam.mjs --sayfa <ad> --kos      önce sayfanın senaryolarını koşar
node tools/kapsam.mjs --sayfa <ad> --muhurle  kodun şimdiki hâlini kuralların esası yapar
```

Panelde: **Kapsam raporu**. Copilot aracı: `heal_rules` (action: `coverage`).

Bir senaryo, adı kural numarasıyla başlıyorsa (`K03 ...`, `K03, K04 ...`) ya da `@K03` etiketi taşıyorsa o
kurala aittir. Rapor her kural için `GEÇTİ`, `DÜŞTÜ`, `KOŞULMADI`, `TEST YOK` ya da `İSTENMEDİ` (Test kolonunda
"hayır") yazar; numarasız senaryoları ve tabloda olmayan numaraları ayrıca listeler. Sonuçlar
`target/heal/senaryo-sonuclari.jsonl` dosyasından gelir; bu dosyayı `ServiceCalls.java` her koşuda, her
senaryonun sonunda yazar (yalnızca ad, etiket ve sonuç).

**Kod değişince.** İlk raporda kit her kuralın kaynak satırlarının parmak izini
`is-kurallari/<ad>.kaynak.json` dosyasına alır. Sonraki raporlarda kaynağı değişen kural
`! KAYNAK DEĞİŞTİ` ile işaretlenir; satırlar yalnızca yer değiştirdiyse "taşındı" denir ve kural eskimiş
sayılmaz. Değişen kuralı kaynağında yeniden doğrulayın; tablo hâlâ doğruysa `--muhurle`.

### Senaryo kuralını gerçekten sınıyor mu

```
node tools/denetle.mjs --sayfa <ad> [--kural K03]
```

Panelde: **Senaryoları denetle**. Copilot aracı: `heal_rules` (action: `review`).

Yerel model kuralı (koşul, beklenen sonuç), senaryoyu ve adımlarının Java kodunu yan yana okur ve tek soruya
cevap verir: kural bozulsaydı bu senaryo düşer miydi? Sonuç `SINIYOR`, `ZAYIF` ya da `SINAMIYOR`, nedeni ve
eksik doğrulama önerisiyle. Model gerektirmeyen kontroller her zaman çalışır: `Then` adımı olmayan senaryo,
tanımı bulunamayan adım, hiçbir şey doğrulamayan `Then`. Yalnızca test kodu ve kural tablosu okunur.

### Düşen testin nedeni

```
node tools/neden.mjs                      son düşen senaryo
node tools/neden.mjs --senaryo "K03"      adında bu geçen senaryo
```

Panelde: **Son düşüşün nedeni**. Copilot aracı: `heal_why_failed`.

Senaryoyu kayıt açıkken bir kez daha koşar ve düşüşü sınıflar:

| Sınıf | Anlamı |
|---|---|
| `TEST KODU` | derleme hatası, tanımsız ya da çakışan adım |
| `ORTAM` | tarayıcı ya da uygulama açılmadı |
| `VERİ` | tarifin aradığı kayıt yok, veritabanı adımı hata verdi |
| `SERVİS` | senaryo sırasında bir servis çağrısı hata döndü (hangisi, hangi durum kodu) |
| `LOCATOR` | öğe sayfada bulunamadı |
| `DOĞRULAMA` | ekran testin beklediğinden farklı |
| `KARARSIZ` | ikinci koşuda geçti |

"Veriyi yerel LLM yorumlasın" açıksa yerel model o koşunun servis cevaplarını ve son ekranı hatayla birlikte
okur; süzülmüş yorumu çıktıya eklenir (beklenen değer cevapta var mı, öğe ekranda hangi durumda). Bu koşunun
kaydı sayfanın kaydından ayrı tutulur. Tek senaryo, adıyla seçilir (`heal.config.json`: `nameArgument`,
varsayılan `-Dcucumber.filter.name=`).

### Bağlantıyı denemek

Panelde **Veritabanı bağlantısını dene** düğmesi (Copilot için `heal_db` (action: `check`)). Her kaynak için
hiçbir tabloya dokunmayan bir sorgu çalıştırır; birkaç saniye sürer, test koşusu başlatmaz:

```
  [TAMAM] musteri: bağlandı, 131 ms, şemada görünen tablo: 42
  [HATA]  kart: izin-yok: bu veritabani db.allowedDatabases listesinde degil
          -> Veritabanı adını panelde "İzinli test veritabanları" alanına ekleyin.
```

- "şemada görünen tablo: 0": bağlantı var ama şema adı yanlış ya da kullanıcının o şemayı görme
  yetkisi yok.
- "JDBC sürücüsü (.jar) bulunamadı": ojdbc dosyasının yolunu panele yazın. Dosya çoğunlukla
  `.m2\repository\com\oracle` altında ya da veritabanı istemcinizin klasöründedir.
- `ORA-01017`: kullanıcı ya da şifre. `ORA-12154`, `ORA-12514`: takma ad ya da servis adı.
  `ORA-12170`, `ORA-12541`: ağ ya da VPN.

### Eklentiyi güncellemek

Kaldırıp yeniden kurmaya gerek yok. Yeni `.vsix` eskisinin üzerine kurulur; ayarlarınız `heal.env`
ve `heal.config.json` dosyalarında durduğu için kaybolmaz. Üç yoldan biri:

Eklenti güncellenince projedeki kit dosyaları eski kalır: pencere yeniden yüklendiğinde eklenti
"Kit dosyalarını güncelle" diye sorar; panelin üst satırı da uyarır. Tek tıkla yazılır (en üstteki
"Kısa yol" bölümü).

- **Panelden (0.6.2 ve sonrası):** **Eklentiyi güncelle** düğmesi. Kit klasöründe
  (`vscode-extension/dist/`) daha yeni bir `.vsix` varsa onu kurar, yoksa dosyayı sorar. Panelin üst
  satırı kurulu eklenti sürümünü ve varsa yeni sürümü gösterir.
- **VS Code'dan:** Extensions görünümü > `...` > **Install from VSIX...**
- **Komut satırından:** `code --install-extension heal-kit-<sürüm>.vsix --force`

Her birinden sonra pencere yeniden yüklenir (**Developer: Reload Window**).

### Koşu sırasında ekranın nasıl göründüğü

Servis kaydını alan koşu (`node tools/servis.mjs --kaydet --etiket @sayfa`, Copilot aracı
`heal_service` (action: `record`)) ekranı da kaydeder: her adımdan sonra sayfanın öğeleri (test-id taşıyanlar,
giriş alanları, düğmeler, metinler; shadow root'lar dahil) yazılır. Bunun için test projesindeki
`ServiceCalls.java` dosyasının güncel hâli gerekir (paneldeki "Kit dosyalarını güncelle" düğmesi yazar).

```
node tools/sayfa.mjs --profil              koşunun geçtiği farklı ekranlar, öğe öğe
node tools/sayfa.mjs --profil --ekran 2    bir ekranın tamamı
node tools/sayfa.mjs --sor "<soru>"        yerel model okur ve cevaplar
```

Copilot araçları: `heal_page` (action: `profile`) ve `heal_page` (action: `ask`). Copilot böylece locator'ı ve "bu durumda
ekranda ne görünür" bilgisini koddan tahmin etmek yerine gerçek ekrandan alır. Kişisel veri servis
profilindeki kurallarla kesilir; test-id'nin içindeki kelimeler de alan adı gibi değerlendirilir
(`profile-fullname-input` değeri gizlenir). Ham kayıt proje klasörünün dışında durur.

Sınır: kayıt, senaryonun geçtiği ekranları gösterir; senaryonun açmadığı bir pencere ya da durum
kayıtta olmaz. Tarayıcıyı yerel model yönetmez, senaryonuzun adımları yönetir.

### BFF ve BE kodunu indirmeden kullanmak

BFF ve BE projelerini bilgisayara elle indirmek ve çalışma alanına eklemek gerekmez. Panelde klasör
yerine **depo adresini** yazın:

| Alan | Ne yazılır |
|---|---|
| BFF deposunun adresi | Git adresi; istenirse sonuna `#dal`. Örnek: `https://sunucu/scm/proje/bff.git#develop` |
| BE deposunun adresi | Aynı biçimde |

Kit kodu kendisi çeker (yalnızca son hâli, tek commit derinliğinde), kullanıcı klasörünüzdeki
`.heal-kit/kod` altında tutar ve 12 saatten eskiyse kullanmadan önce yeniler. Test projesine ve çalışma
alanına bir şey yazılmaz; kopya salt okunur kullanılır, depoya hiçbir şey gönderilmez.

```
node tools/kod.mjs --durum                 kod nereden geliyor, kopya kaç saatlik
node tools/kod.mjs --guncelle              şimdi yenile
node tools/kod.mjs --oku --katman bff --dosya <yol> --satir 40-120
node tools/kod.mjs --ara "limits/update" --katman be
```

- **Giriş:** kit şifre sormaz ve saklamaz; bilgisayarınızdaki git oturumunu kullanır. İlk seferde "git
  oturumu yok" derse komut satırında bir kez `git ls-remote <depo adresi>` çalıştırıp giriş yapın.
- **Copilot:** kopya çalışma alanının dışında olduğu için Copilot dosyaları `heal_code` (action: `read`) ve
  `heal_code` (action: `search`) araçlarıyla okur. Uç haritası ve taslak kurallar kendiliğinden bu kopyayı kullanır.
- Klasör alanı da doluysa klasör önceliklidir.

### Taslak kuralları yerel model çıkarır

`/is-kurallari-cikar` artık önce kit'e iş yaptırır: kit sayfanın her servis çağrısını UI → BFF → BE
boyunca izler, zincirdeki kodu satır numaralarıyla **yerel modele** okutur ve modelin bulduğu kuralları
kaynağıyla döndürür. Copilot bu taslağı satır satır doğrular ve eksiğini tamamlar.

```
node tools/kural.mjs --entry src/pages/Limits/index.tsx            bütün çağrılar ve ekranın kendi kodu
node tools/kural.mjs --entry src/pages/Limits/index.tsx --uc update   yalnızca adresi "update" içeren çağrı
```

- Model yalnızca kendisine gösterilen bir satırı kaynak gösterebilir; başka kaynak gösteren kural atılır
  ve sayısı yazılır.
- Kod yalnızca yerel modele gider; kayıtlara yazılmaz.
- Bir istekte gönderilen kod miktarı panelde *Yerel modele bir istekte giden kod* alanıyla ayarlanır
  (varsayılan 24000 karakter). Modelin bağlamı genişse yükseltin: zincir bölünmeden okunur ve katmanlar
  arası çelişkiler daha iyi yakalanır.
- Süre çağrı sayısıyla artar (çağrı başına bir ya da birkaç istek). Yerel model adresi tanımlı değilse
  bu adım atlanır ve kurallar eskisi gibi Copilot'un okumasıyla çıkar.

### Kurallar üç katmandan nasıl çıkar

`node tools/uc-haritasi.mjs --entry <sayfa dosyası>` (Copilot için `heal_code` (action: `map`)) sayfanın servis
çağrılarını izler ve her çağrı için zinciri yazar:

```
POST /api/limits/update
  UI   src/services/limitService.ts:4
  BFF  POST /api/limits/update  .../LimitController.java:13
         doğrulama: 1 satır (15)
         yetki: 1 satır (14)
         hata: 1 satır (17)
  BE   POST /internal/limits/update  .../LimitResource.java:13
    -> apply()  .../LimitService.java:9
         koşul: 1 satır (10)
         veri: 1 satır (13)
```

Copilot bu satırları açıp okur ve kural tablosunu yazar: kural, koşul, beklenen sonuç, katman,
kaynak (`dosya:satır`), gereken veri, güven. Katmanlar çelişiyorsa (UI izin veriyor, BE reddediyor)
ayrı satır olarak işaretler.

Bilmeniz gerekenler:

- Harita desenle çalışır (Spring ve JAX-RS uçları, Express/Nest rotaları, Feign, fetch/axios). Adresler
  bir sabitler dosyasından ya da üretilmiş bir istemciden geliyorsa kaçırabilir; kaçırdığını
  "eşleşen uç bulunamadı" diye yazar ve Copilot elle arar.
- Koddan çıkan şey kodun **ne yaptığıdır**. Kuralın doğru olup olmadığına siz karar verirsiniz: tablo
  `Onay: bekliyor` ile yazılır, siz gözden geçirince `Onay: evet` olur. Onaysız senaryo yazılmaz.
- BFF ve BE projelerinde hiçbir dosya değiştirilmez.

### İsteğe bağlı: TestData

`TestData.java`, `HealDbSteps.java` ve `heal-db.feature` dosyalarını test projesine kopyalarsanız
test kodu veritabanına bu sınıf üzerinden ulaşır ve eklediği her satır kendiliğinden silinir. Sınıf,
`db.gatewayClass` ile adı verilen ve projenizin SQL yardımcısını çağıran küçük bir sınıfa dayanır
(`/veri-kurulumu` yazar).

| Metot | Ne yapar |
|---|---|
| `TestData.findOne(tarif, db, şema, sql)` | İlk satırı döndürür. Satır yoksa senaryo `veri-bulunamadi` ile düşer. |
| `TestData.find(db, şema, sql)` | Satır listesi. Yalnızca `SELECT` çalıştırır. |
| `TestData.insert(db, şema, insertSql, deleteSql)` | Satır ekler ve silme komutunu kaydeder. |

Güvenceler:

- **Yalnızca izinli veritabanları.** `db.allowedDatabases` listesinde olmayan bir veritabanı adı reddedilir.
- **Eklenen her satır silinir.** Senaryo geçse de düşse de sonunda eklenenler ters sırayla silinir.
- **Yarıda kalan koşu iz bırakır.** Silme komutu, ekleme çalışmadan önce `heal-db-defter.jsonl` dosyasına
  yazılır. Koşu çökerse kayıt orada kalır.

```
node tools/db.mjs --artik             testlerden kalan kayıt sayısı (tablo başına; değer göstermez)
node tools/db.mjs --artik --temizle   kalanları sil
```

### Copilot veritabanında ne görür

Varsayılan olarak yalnızca tablo yapısını: kolon adları, tipler, zorunlu kolonlar, anahtarlar.
Satırları hiçbir durumda görmez.

```
node tools/db.mjs --yapi --kaynak <ad> --tablo T1,T2
node tools/db.mjs --yapi --db <veritabanı> --sema <şema> --tablo T1,T2
node tools/db.mjs --yapi              şimdiye kadar okunanlar (heal-db-yapi.json)
node tools/db.mjs --tarifler          test kaynaklarındaki adlandırılmış veri metotları
```

Oracle'da `ALL_TAB_COLUMNS` ve `ALL_CONSTRAINTS` görünümleri sorgulanır; kullanıcının bunları okuma
yetkisi olmalıdır. `db.gatewayClass` doluysa yapı kit'in programıyla değil, test projesinin içinden
(`@heal-db-schema` senaryosu) okunur ve kısa bir test koşusu kadar sürer.

### Tablolardaki değerleri tanımak (isteğe bağlı)

Tablo yapısı bir durum kolonunun `VARCHAR2(1)` olduğunu söyler, hangi değerleri aldığını söylemez.
Panelde *Tablolardan örnek kayıt okunsun* alanına `evet` yazarsanız kit bir tablonun ilk satırlarını
okuyabilir (salt okunur bağlantı, en çok 500 satır, büyük nesne kolonları atlanır). Satırlar Copilot'a
gitmez; iki şey gider:

```
node tools/db.mjs --profil --kaynak <ad> --tablo T                         kolon profili
node tools/db.mjs --profil --kaynak <ad> --tablo T --kolon DURUM --deger B  yalnızca DURUM = B olanlar
node tools/db.mjs --sor "<soru>" --kaynak <ad> --tablo T                   yerel model okur ve cevaplar
```

**Kolon profili** (Copilot aracı: `heal_db` (action: `profile`)) her kolon için aldığı değerleri, sayı ve tarih
aralığını, kaç satırda boş olduğunu verir. Kişisel veri kolonları servis profilindeki aynı kuralla
gizlenir (ad, telefon, e-posta, IBAN, adres, kimlik no, kart no); *gizlenecek alanlar* ve *her zaman
görünecek alanlar* listeleri kolon adları için de geçerlidir.

**Kişisel veriyi yerel model de arar.** *Veriyi yerel LLM yorumlasın* alanı `evet` ise, servis ya da
tablo profili gösterilmeden önce yerel modele kuralların gizlemediği alanların adı ve üçer örnek değeri
verilir; model kişisel veri taşıyanları (kişi adı, anne/baba adı, telefon, e-posta, IBAN, adres, kimlik
no, vergi no, kart no, doğum tarihi) işaretler ve bunlar da gizlenir. Böylece adı bir şey söylemeyen
kısaltılmış kolonlar da yakalanır. Ayrıntılar:

- Model yalnızca gizleyebilir; kuralların gizlediği bir alanı açamaz. Kod, tip, durum gibi adı öyle
  biten alanlar modele sorulmaz.
- Karar alan başına bir kez verilir ve hatırlanır (proje klasörünün dışında, yalnızca alan adları).
- Profilde modelin gizlediği alan `GİZLİ (yerel model: telefon; ...)` diye görünür ve altta bir satırda
  sayılır. Model yanılmışsa alanın adını *her zaman görünecek alanlar* listesine yazın.
- Model cevap vermezse profil yerleşik kurallarla gösterilir ve bu bir notla belirtilir.

**Yerel modele soru** (Copilot aracı: `heal_db` (action: `ask`)) için ayrıca *Veriyi yerel LLM yorumlasın* alanı
`evet` olmalıdır. Yerel model örnek satırları okur ("DURUM B olan kayıtlarda hangi kolonlar dolu?");
Copilot'a yalnızca cevabı gider ve gizli kolonların değerleri cevaptan çıkarılır. Satırlar ve modelin
ham cevabı kayıtlara yazılmaz.

Sınırlar: Copilot SQL gönderemez, yalnızca kaynak, tablo ve tek bir "kolon = değer" koşulu verir.
Okunan şey tablonun tamamı değil ilk satırlarıdır; sayım ya da "hiç yok" sonucu çıkarılamaz. Kullanıcının
tabloda `SELECT` yetkisi olmalıdır. `db.gatewayClass` doluyken çalışmaz.

### Dışarı çıkmaması gerekenler

- `heal-db-defter.jsonl`: silme komutlarını, yani test satırlarının anahtarlarını içerir. Git'e girmez;
  fotoğrafını çekmeyin.
- Koşu kayıtları (`heal-logs/`): projenin SQL yardımcısı sorguları ya da cevapları konsola yazıyorsa
  bunlar kayda da girer. Kayıtlar temizlenir (adres, yol, uzun sayılar), ama sorgu sonucu yazdıran bir
  yardımcınız varsa iş testlerinin kayıtlarını paylaşmadan önce okuyun.
- `heal-db-yapi.json` ve `is-kurallari/`: tablo, kolon ve kural adlarını, kural tablosu ayrıca kod
  yollarını içerir; veri içermez ama kuruma aittir.
- Uç haritasının çıktısı dosya yolları ve adresler içerir; fotoğrafını çekmeyin. Kayda yalnızca
  sayılar yazılır.

Yeni hata sınıfları: `veri-bulunamadi`, `db-hatasi`, `db-izin-yok`. Üçünde de onarma uygulanmaz;
`engeller.md` dosyasına yazılır.
