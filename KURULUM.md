# İş bilgisayarında kurulum

Bu rehber iki okuyucu için yazıldı: siz ve Copilot. VS Code sohbetinde `/kurulum` yazarsanız Copilot
aşağıdaki adımları sırayla uygular; elle de izlenebilir.

## Taşınacak dosyalar

Test projesinin (Selenide + Cucumber, `pom.xml`'in olduğu klasör) köküne kopyalanır:

| Ne | Nereye | Not |
|---|---|---|
| `tools/` | proje kökü | Betikler ve MCP sunucusu. Yalnızca Node ister, `npm install` gerekmez. |
| `.github/` | proje kökü | Copilot kuralları ve prompt dosyaları. Varsa mevcut `copilot-instructions.md` ile birleştirin. |
| `.vscode/mcp.json` | proje kökü | Copilot'a MCP sunucusunu tanıtır. |
| `run-tests.cmd`, `ayarla.cmd`, `heal.env.example` | proje kökü | Test komutu, ayar girişi, ayar şablonu. |
| `src/test/java/.../support/Shell.java` | projenin test paketine | Paket adını projeye göre değiştirin. |
| `src/test/java/.../hooks/FailureHooks.java` | projenin test paketine | Paket adını değiştirin; Cucumber `glue` yolu bu paketi kapsamalı. |

`.gitignore` dosyasına şu iki satırı ekleyin: `heal.env` ve `target/`.

`src/` altındaki React uygulaması, `package.json`, `index.html` ve `tools/dev/` yalnızca bu deneme
ortamına aittir; bankaya taşınmaz.

## 1. Ayarları ve şifreleri girin

`ayarla.cmd` dosyasına çift tıklayın. Sırayla sorar; şifreler ve anahtar yazarken ekranda görünmez,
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

## 4. Copilot'a MCP olarak ekleme

`.vscode/mcp.json` proje kökünde durduğu sürece ek kurulum yoktur:

1. Test projesini VS Code'da açın (UI projesiyle birlikte çok köklü çalışma alanı da olur).
2. `.vscode/mcp.json` dosyasını açın; `heal` sunucusunun üstünde **Start** bağlantısı çıkar. Tıklayın
   ve çıkan güven sorusunu onaylayın. Durum `Running` olur.
3. Copilot sohbetinde modu **Agent** yapın. Araçlar düğmesinde `heal` altında 7 araç görünür:
   `heal_doctor`, `heal_audit_testids`, `heal_apply_testids`, `heal_step_catalog`,
   `heal_run_and_heal`, `heal_verify_testids`, `heal_record_obstacle`.

Araçlar görünmüyorsa:

- Komut paletinde **MCP: List Servers** ile `heal` sunucusunun durumuna ve çıktısına bakın.
- VS Code ayarlarında `chat.mcp` ile başlayan ayarların kapalı olmadığını kontrol edin.
- Kurumunuz Copilot'ta MCP'yi politika ile kapatmış olabilir. O durumda MCP kullanılamaz; akış
  aynı betikleri terminalden çağırarak çalışır (prompt dosyaları iki yolu da tarif eder).
- `node` komutu VS Code'un `PATH`'inde değilse `mcp.json` içinde `command` alanına `node.exe`'nin
  tam yolunu yazın.

MCP sunucusu yalnızca `tools/` altındaki betikleri çalıştırır; ağa çıkmaz, ek paket istemez.

## 5. İlk deneme

1. Şablon projede test-id'si olan tek bir ekran için elle tek bir smoke senaryosu çalıştırın
   (`run-tests.cmd`). Shell'in shadow root'unun `open` olduğunu ve hook'un `target/heal/` altına
   döküm yazdığını bu doğrular.
2. Sonra Copilot sohbetinde bir React sayfası açıkken `/sayfa-testi-yaz` yazın.

Çözülemeyen her sorun `engeller.md` dosyasına yazılır.

## 6. Durumu dışarı aktarma (fotoğraf için rapor)

Betikler yaptıkları her işi `heal-gunluk.jsonl` dosyasına yazar (git'e girmez). Bu günlükten tek
ekranlık bir durum raporu üretilir:

```
node tools/rapor.mjs
```

Rapor şunları gösterir: ortam kontrolünün sonucu, her adımın kaç kez çalışıp kaç kez iyi bittiği,
koş-ve-onar sonuçlarının dağılımı, onarılan locator'lar, son engeller (`E01`, `E02`...), notlarınız
ve son olaylar.

- **Fotoğraf için:** `target/rapor.html` dosyasını tarayıcıda açın; yazı büyük ve siyah-beyazdır.
  Rapor birden fazla sayfaysa her sayfa ekranı tam doldurur, sayfa sayfa çekin.
- **Tek bir engelin ayrıntısı:** `node tools/rapor.mjs --engel E03`
- **Kendi notunuz:** `node tools/rapor.mjs --not "giriş adımı OTP istiyor"`
- **Yeni dönem:** `node tools/rapor.mjs --sifirla` günlüğü arşivleyip sıfırdan başlatır.

Rapor düz ASCII'dir (Türkçe harfler sadeleştirilir) ve kaynak kod, sunucu adı, dosya yolu ya da alan
değeri içermez; yine de dışarı çıkarmadan önce okuyun ve kurumunuzun kurallarına uyun. Raporun ilk
satırındaki `kit` sürümü, hangi betik sürümünün kullanıldığını gösterir.
