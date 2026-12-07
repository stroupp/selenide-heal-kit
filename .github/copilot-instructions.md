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

- Kalıp: `<sayfa>-<ne>-<tür>`, küçük harf, tire ile. Örnek: `cards-new-limit-input`.
- Tür ekleri: `page`, `input`, `select`, `checkbox`, `radio`, `button`, `link`, `message`, `panel`, `item`.
- Tasarım sistemi bileşenlerinde (kendi shadow root'u olanlar) id bileşenin dış etiketine konur,
  içindeki elemana değil. İki kat içteki elemana ChromeDriver tıklayamaz.
- Ortak bir React bileşeninin içine sabit id yazma; id kullanım yerinden prop olarak gelmeli ve bileşen
  onu DOM'a aktarmalı.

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

## Kit'i uyarlama

- Proje kit'in varsayımlarından farklıysa (test-id niteliği, klasörler, test komutu, etiket argümanı,
  bileşen adları, hata sınıfları) `heal.config.json` dosyasını değiştir. Anahtarlar `KURULUM.md`
  bölüm 7'de.
- `tools/` altındaki betikleri, `run-tests.cmd` dosyasını ve `tools/manifest.json` dosyasını
  kullanıcı açıkça istemedikçe değiştirme. Değiştirirsen ne yaptığını `heal_note` ile bir cümleyle
  kaydet.
- Bir araç beklenmedik sonuç verirse önce kaydına bak: `heal_log` (terminalde
  `node tools/rapor.mjs --log son`).
