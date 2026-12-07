# Micro UI shell test ortamı

Bankadaki yapının küçük bir kopyası: bir shell, her React ekranını ayrı bir micro uygulama olarak
kendi (open) shadow root'u içinde ve gecikmeli yükler. Üzerinde Selenide + Cucumber testleri ve
kırılan locator'ı onaran küçük bir healer var.

## Parçalar

| Yol | Ne |
|---|---|
| `index.html`, `src/shell.js` | Shell: menü ve micro uygulamaları geç yükleyen yönlendirici |
| `src/mfe/` | Micro uygulamalar (React, shadow root içinde); `cards` test-id'siz yazılıp akışla tamamlanan ekran |
| `src/ds/ds-button.js` | Kendi shadow root'u olan tasarım sistemi bileşeni (iç içe shadow) |
| `src/test/java/.../support/Shell.java` | Shadow DOM'u bilen tek yer; Page Object'ler bunu çağırır |
| `src/test/java/.../hooks/FailureHooks.java` | Senaryo düşünce DOM'u ve test-id listesini `target/heal/` altına yazar |
| `tools/heal.mjs` | Healer: koş, eksik test-id'yi bul, aday seç, (istenirse) yamala, yeniden koş |

## Çalıştırma

Arayüz (5173 portu):

```powershell
npm run dev
```

Testler, mevcut arayüze karşı (yeşil geçer):

```powershell
.\run-tests.cmd
```

Test-id'leri değişmiş sürüme karşı (iki locator kırılır):

```powershell
.\run-tests.cmd -Dui.version=v2
```

Healer, yalnızca öneri:

```powershell
node tools/heal.mjs -- -Dui.version=v2
```

Healer, yamala ve doğrula (suite yeşil bitmezse tüm yamalar geri alınır):

```powershell
node tools/heal.mjs --apply -- -Dui.version=v2
```

Makineye özel ayarlar (Java, Maven, sürücü, LLM, şifreler) `heal.env` dosyasından okunur; `ayarla.cmd`
ile girilir. Başka bir makineye kurulum, MCP ve sık çıkan sorunlar: [KURULUM.md](KURULUM.md).
Ortam kontrolü: `node tools/doctor.mjs`.

## "Sayfa testi yaz" akışı

Copilot için: `.github/copilot-instructions.md` (kurallar) ve `.github/prompts/sayfa-testi-yaz.prompt.md`
(adım adım akış; VS Code sohbetinde `/sayfa-testi-yaz`). Akışın çağırdığı betikler:

| Betik | Ne yapar |
|---|---|
| `node tools/audit-testids.mjs --ui <ui kökü> --entry <sayfa dosyası> --page <ad>` | Sayfayı ve bileşenlerini tarar, eksik test-id'leri önerir, mod önerir, planı `target/flow/testid-plan.json` dosyasına yazar |
| `node tools/audit-testids.mjs --apply` | Plandaki onaylı id'leri React koduna ekler |
| `node tools/step-catalog.mjs` | Mevcut step'leri, Page Object'leri ve feature dosyalarını listeler |
| `node tools/heal.mjs --apply --tags @<sayfa>` | Yalnızca o sayfanın testlerini koşar, locator'ları onarır, diğer hataları sınıflandırır |
| `node tools/verify-testids.mjs` | Plandaki id'lerin gerçekten DOM'a ulaştığını son koşunun dökümlerinden doğrular |
| `node tools/obstacle.mjs --step <n> --kind <sınıf> --detail "..."` | `engeller.md` dosyasına elle kayıt ekler |
| `node tools/rapor.mjs` | Günlükten fotoğrafı çekilebilir durum raporu üretir (`--engel E03`, `--not "..."`, `--loglar`, `--log R0012`) |
| `node tools/rapor.mjs --bilesenler` | Karşılaşılan UI bileşenleri: prop'lar, DOM'daki hali, eylemler (KURULUM.md bölüm 11) |
| `node tools/db.mjs --yapi ...` | İş testleri için tablo yapısı (satır okumaz), artık kayıt temizliği, veri tarifleri (KURULUM.md bölüm 12) |
| `node tools/db.mjs --baglanti` | Veritabanı bağlantısını dener (salt okunur, tabloya dokunmaz) |
| `node tools/db.mjs --durum [--sayfa <sayfa>]` | İş testi hazırlığı: hangi adım tamam, sıradaki ne |
| `node tools/servis.mjs --kaydet --etiket @sayfa` | Sayfanın servis çağrılarını kaydeder; değerleri gizlenmiş profilini çıkarır, yerel modele soru sordurur |
| `node tools/uc-haritasi.mjs --entry <sayfa dosyası>` | İş kuralları için UI → BFF → BE uç haritası: doğrulama, yetki, hata ve veri satırları |
| `node tools/profil.mjs` | Test ve UI projesinin yapısını kod göstermeden sayılarla çıkarır |
| `node tools/llm-test.mjs` | Yerel LLM'i uydurma üç onarma vakasıyla dener |
| `heal.config.json` | Projeye özel ayarlar; kit'i uyarlamanın yolu (KURULUM.md bölüm 7) |
| `vscode-extension/` | Ayar paneli ve Copilot'a otomatik MCP kaydı yapan VS Code eklentisi (KURULUM.md bölüm 4) |

Çözülemeyen her hata `engeller.md` dosyasına aynı biçimde yazılır (sunucu adı, IP, dosya yolu, e-posta
ve uzun sayılar temizlenerek). Paylaşmadan önce yine de okuyun.

Bankaya taşırken `tools/` ve `.github/` klasörleri test projesine kopyalanır; UI projesinin yolu
`--ui` ile verilir. Test komutu farklıysa `heal.mjs --cmd "<komut>"` kullanın.

## LLM

Eşleştirme önce kuralla yapılır. Kural kararsız kalırsa healer sayfanın tamamını değil, ilgili
bölümünü çıkarır (`target/heal/snippet.txt`): eksik elemanın Page Object'teki komşularının (aynı
satırların yakınında kullanılan, sayfada hâlâ duran test-id'ler) DOM'daki ortak üst elemanı.
Alan değerleri snippet'e girmez.

`HEAL_LLM_ENDPOINT` (OpenAI uyumlu chat completions adresi) tanımlıysa bu snippet, adaylar ve Page
Object satırlarıyla LLM'e gider; isteğe bağlı `HEAL_LLM_MODEL`, `HEAL_LLM_API_KEY`, `HEAL_SNIPPET_CHARS`
(varsayılan 4000). LLM yalnızca sayfada bulunan bir test-id'yi seçebilir ya da test-id'si olmayan bir
elemanı işaret edebilir (sonuç `id-eksik`); seçici uyduramaz.

Yerel model olmadan denemek için: `node tools/dev/fake-llm.mjs` (basit bir kuralla cevap veren sahte
uç nokta, `http://127.0.0.1:8765/v1/chat/completions`).
