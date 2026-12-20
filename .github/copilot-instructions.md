# UI test otomasyonu kuralları (Selenide + Cucumber, micro UI shell)

Bu depo UI testlerini içerir. Ekranlar bir shell içinde, her biri kendi shadow root'unda açılan
React micro uygulamalarıdır.

## Locator'lar

- Elemanlara yalnızca test-id niteliği ile ulaş (varsayılan `data-test-id`; proje farklıysa `heal.config.json` içindeki `testIdAttribute`). CSS sınıfı, metin, sıra numarası ya da XPath kullanma.
- Page Object içinde `Shell.byTestId("...")` kullan. `$()`, `shadowCss` ya da `shadowDeepCss`'i doğrudan yazma;
  shadow DOM'u bilen tek yer `support/Shell.java` dosyasıdır.
- Test-id'yi kodda düz metin olarak yaz (`byTestId("cards-save-limit-button")`). Parçalardan birleştirme;
  healer satırı bulamaz. Tek istisna liste elemanlarıdır (`"accounts-item-" + id`).

## Test-id adlandırma

Kural `heal.config.json` dosyasındadır (`testIdFormat`, `testIdPrefix`, `testIdTypes`); id'leri elle
yazarken de aynı kurala uy. Varsayılan:

`{proje-öneki}-{sayfa ya da bileşen}-{eleman türü}-{eleman adı}`, örnek: `workflow-history-btn-submit`.

- Küçük harf, tire ile. `workflowHistoryBtnSave` yanlış.
- Ad anlamlı olmalı, sayı olmamalı. `...-btn-filter` doğru, `...-btn-1` yanlış.
- Tür sözcükleri: `btn`, `input`, `link`, `select`, `checkbox`, `radio`, `modal`, `dialog`, `table`,
  `row`, `cell`, `nav`, `menu`, `form`, `fieldset`, `alert` (tür: `alert-success`), `error` (alan: `error-password`).
- Liste elemanı: `...-item-{index}` ya da benzersiz anahtarla `...-card-{productId}`, `...-row-{userId}`.
- Durum gerekiyorsa sona eklenir: `...-btn-detailed-filter-expanded` / `-collapsed`.
- Kısaltma kullanılabilir (`wf-hstry-combobox-sbu`), ama aynı sayfada tutarlı olmalı.

### Alt bileşenler

- Sayfanın içe aktardığı her yerel bileşen taranır. Sayfada **bir kez** kullanılan alt bileşenin
  elemanlarına id doğrudan yazılır; orta bölüm bileşenin adıdır.
- **Birden çok kez** kullanılan ya da listede dönen bileşenin içine sabit id yazma. Id kullanım
  yerinden prop olarak gelir ve bileşen onu DOM'a aktarır.
- Kütüphane bileşenlerinde (tasarım sistemi) id kullanım yerindeki etikete yazılır. Kendi shadow
  root'u olanlarda id dış etikette kalır; iki kat içteki elemana ChromeDriver tıklayamaz.

### Kütüphane bileşenleri

- Kütüphane bileşeni kullanan bir sayfa için Page Object yazmadan önce `heal_report` (action: `components`) aracını çağır
  (terminalde `node tools/rapor.mjs --bilesenler`). Her bileşenin DOM'da neye dönüştüğünü gösterir.
- Id bir sarmalayıcıda duruyorsa yazma ve seçme eylemini iç elemana yap:
  `byTestId("...").$("input").setValue(...)`. Bu, `$()` yasağının tek istisnasıdır.
- Id DOM'a ulaşmıyorsa testi başka bir locator ile geçirmeye çalışma. Bileşenin prop'u aktarması
  gerekir; kullanıcıya söyle ve `heal_note` ile kaydet.

## Kod düzeni

- Page Object: `pages/<Sayfa>Page.java`. Yalnızca eleman erişimi ve eylemler; Cucumber bilmez.
- Step tanımları: `steps/<Sayfa>Steps.java`. Yalnızca Page Object çağırır; locator içermez.
- Feature: `src/test/resources/features/<sayfa>.feature`, sayfa etiketiyle (`@cards`) ve tür etiketiyle (`@smoke`).
- Yeni step yazmadan önce `node tools/step-catalog.mjs` çıktısındaki mevcut step'leri kullan.
- Açık bekleme (`sleep`) yazma. Selenide koşulları (`shouldBe(visible)`) zaten bekler.

## Yapma

- `heal.env` dosyasını açma, okuma ya da içeriğini yazdırma; şifre ve anahtar içerir. Değer gerekiyorsa
  kullanıcıdan `ayarla.cmd` çalıştırmasını iste.
- Kullanıcı adı, parola, müşteri numarası, IBAN, kart numarası yazma. Giriş için şablondaki giriş adımını kullan.
- Bir testi geçirmek için doğrulamayı (`should...`) silme ya da gevşetme.
- Healing sırasında yalnızca locator satırı değişir; feature metni ve doğrulamalar değişmez.
- UI projesinde test-id eklemek dışında hiçbir şeyi değiştirme.

## İş testleri ve veritabanı

Kullanıcı bir iş testi istediğinde (komutla ya da düz cümleyle) önce `heal_db` (action: `status`) aracını
çağır ve `/is-testi-yaz` komutundaki dokuz adımı sırayla uygula: durum → veri katmanı → veri
kaynakları → kurallar → kullanıcı onayı → tablo yapısı → veri tarifleri → senaryolar ve koşu →
temizlik ve özet. Adım atlama; onay adımında dur.

- Kurallar için önce `heal_rules` (action: `draft`) ile yerel modelin taslağını al, sonra `heal_code` (action: `map`) ile UI → BFF → BE zincirini çıkar; gösterdiği satırları okuyup
  doğrula. Kaynağını (`dosya:satır`) gösteremediğin kuralı yazma, kullanıcıya sor.
- Veritabanı ve şema adını tahmin etme. Kullanıcının söylediği kaynak adını kullan
  (`heal_db` (action: `sources`); Java: `TestData.find("<kaynak>", sql)`; araç: `source`).

- Sen veritabanını yalnızca kit araçlarıyla görürsün: bağlantı ve yapı (`heal_db` (action: `check`),
  `heal_db` (action: `schema`)), kolonların aldığı değerler (`heal_db` (action: `profile`): kişisel verisi çıkarılmış profil)
  ve yerel modelin örnek satırlardan çıkardığı süzülmüş yorum (`heal_db` (action: `ask`)). Satırların kendisini
  görmezsin; bu araçlar salt okunurdur ve SQL kabul etmez.
- Test kodu veritabanına projenin yöntemiyle ulaşır: test projesinde `TestData.java` varsa onunla,
  yoksa projenin mevcut SQL yardımcısıyla ve mevcut testlerdeki kalıpla. Test projesine kit dosyası
  kopyalama.
- İş testi yazarken senaryo adının başına kural numarasını koy (`K03 ...`). Yazınca `heal_rules`
  (action: `review`) ile denetle; bitince `heal_rules` (action: `coverage`) çıktısını kullanıcıya göster.
- Eksik locator dışındaki bir düşüşte beklentiyi değiştirmeden önce `heal_why_failed` çağır.
- Test verisinde olmayan bir durumu `ServiceCalls.change / answerWith / answerStatus` ile kur ve senaryoya
  `@degistirilmis-cevap` etiketi ver; bu yalnızca ekranın kuralını sınar.
- Koşu sırasındaki ekranı `heal_page` (action: `profile`) ile gör (öğeler, test-id'ler, açık/kapalı durumlar; kişisel
  veri kesilmiş) ve `heal_page` (action: `ask`) ile yerel modele sor; locator ve beklenen sonuç için tahmin yürütme.
- Servis cevaplarını yalnızca kit araçlarıyla gör: `heal_service` (action: `record`) ve `heal_service` (action: `profile`)
  (maskeli profil), `heal_service` (action: `ask`) (yerel modelin süzülmüş yorumu). Kayıt dosyasını açma, servis
  cevabını terminale, sohbete ya da test çıktısına yazdırma. Servise bağlı doğrulamalarda sabit değer
  yerine `ServiceCalls.last(...)` ile o anki cevabı kullan.
- Her ekleme kendi `DELETE ... WHERE ...` komutuyla yazılır ve senaryo düşse de çalışacak bir hook'ta
  silinir (`TestData` varsa bunu kit'in hook'u yapar).
  Mevcut kayıtları `UPDATE` ya da `DELETE` ile değiştirme.
- **Satır verisi okuma ve yazdırma.** Sohbete, terminale, kayıtlara sorgu sonucu dökme; terminalden
  SQL çalıştırma. Tablo yapısı için `heal_db` (action: `schema`), kolon değerleri için `heal_db` (action: `profile`),
  mevcut sorgular için `heal_db` (action: `recipes`) kullan.
- Sorguları `support/DataRecipes.java` içinde adlandırılmış metotlarda topla; step'lere SQL gömme.
- Test verisi uydurma olmalı; gerçek müşteri adı, kimlik, hesap ya da kart numarası kullanma.
- BFF ve BE projeleri yalnızca okunur; o projelerde hiçbir dosyayı değiştirme.
- `heal-db-defter.jsonl` dosyasını açma ve paylaşma; içinde test satırlarının silme komutları var.
- `dogrulama-hatasi` ile düşen bir iş senaryosunda beklentiyi kendiliğinden değiştirme; kuralı ve
  gözlenen davranışı kullanıcıya göster.

## Kit'i uyarlama

- Proje kit'in varsayımlarından farklıysa (test-id niteliği, klasörler, test komutu, etiket argümanı,
  bileşen adları, hata sınıfları) `heal.config.json` dosyasını değiştir. Anahtarlar `KURULUM.md`
  bölüm 7'de.
- `tools/` altındaki betikleri, `run-tests.cmd` dosyasını ve `tools/manifest.json` dosyasını
  kullanıcı açıkça istemedikçe değiştirme. Değiştirirsen ne yaptığını `heal_note` ile bir cümleyle
  kaydet.
- Bir araç beklenmedik sonuç verirse önce kaydına bak: `heal_report` (action: `log`) (terminalde
  `node tools/rapor.mjs --log son`).
