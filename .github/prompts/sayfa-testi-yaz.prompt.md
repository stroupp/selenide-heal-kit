---
agent: agent
description: Açık React sayfası için test-id'leri tamamlar, Selenide/Cucumber testini yazar, koşar ve onarır.
---

# Sayfa testi yaz

Açık olan React sayfa dosyası için aşağıdaki adımları **sırayla** uygula. `heal` MCP sunucusu
bağlıysa her adımda parantez içindeki aracı çağır; değilse aynı işi yapan komutu test projesinin
kökünde terminalden çalıştır. Bir adım iki denemede çözülmezse dur, `node tools/obstacle.mjs` ile kayıt
düş (MCP aracı: `heal_record_obstacle`) ve durumu kullanıcıya bildir. Adım atlama, tahminle ilerleme.

## 0. Girdiler

Şunları bilmeden başlama; eksik olanı kullanıcıya sor:

- **UI projesi kökü** ve **sayfa dosyası** (açık dosya).
- **Sayfa adı** (test-id ön eki, örneğin `cards`).
- **Ekrana nasıl gidilir** (shell menüsündeki yol ya da adres).
- **Mod:** kullanıcı söylemediyse 1. adımın önerdiğini kullan.

| Mod | Ne yapar | Adımlar |
|---|---|---|
| `tam` | Eksik test-id'leri ekler, testi yazar, koşar, onarır | 1-8 |
| `id-hazir` | Test-id'ler zaten var; doğrudan testi yazar | 1, 5-8 |
| `sadece-id` | Yalnızca test-id'leri ekler (UI ekibi için) | 1-3 |
| `sadece-onar` | Var olan test düşüyor; yalnızca koşar ve onarır | 6-8 |

## 1. Denetle

```
node tools/audit-testids.mjs --ui <ui kökü> --entry <sayfa dosyası> --page <sayfa adı>
```

(MCP aracı: `heal_testids` (action: `audit`))

Çıktıdaki tabloyu kullanıcıya göster. Plan `target/flow/testid-plan.json` dosyasına yazılır.

## 2. Adları gözden geçir

Betik adları koddan tahmin eder. Plan dosyasında `proposed` alanlarını düzelt:

- Notunda "ad çıkarılamadı" yazanlara, sayfa koduna bakarak anlamlı bir ad ver.
- `component` durumundakiler: id kullanım yerinde kalır. Bileşenin prop'u DOM'a aktardığını kontrol et;
  aktarmıyorsa bileşeni `data-test-id` prop'unu iletecek şekilde düzeltmeyi öner.
- `inside-component` durumundakiler: betik bunları kendisi yazmaz (`apply: false`), ama **atlanmaz**;
  sen yazarsın. Bileşen birden çok kez kullanıldığı için sabit id tekrar eder. Bileşene
  `data-test-id` prop'unu aldır, kök elemanına onu ver, iç elemanlara notta yazan eki ekle
  (`` `${testId}-btn-select` ``). Kullanım yerindeki id tablodaki `component` satırından gelir.
- Kurala uy: `heal.config.json` içindeki `testIdFormat`.

Kapsam kuralı: sayfanın her dalındaki her etkileşimli eleman ve her bileşen bir id alır. Çıktının
sonundaki iki satırı kullanıcıya aynen göster ve üzerinden geç:

- "Id önerilmeyen bileşenler": yalnızca yerleşim ve altyapı bileşenleri ile id'leri kendi içinde
  olan tek kullanımlı bileşenler burada olmalı. Test edilecek bir bileşen bu listedeyse plana elle ekle.
- "Çözülemeyen yerel import": bu dosyaların içi taranamadı. Kısaltmayı `heal.config.json` içinde
  `importAliases` alanına ekleyip denetimi yeniden çalıştır; id eklemeye o zaman geç.

## 3. Onay al ve uygula

Son listeyi kullanıcıya göster ve **açık onay bekle**. Onaydan sonra:

```
node tools/audit-testids.mjs --apply
```

(MCP aracı: `heal_testids` (action: `apply`))

Bu, UI projesinin kaynak kodunu değiştirir. Başka hiçbir UI dosyasına dokunma (2. adımdaki bileşen
düzeltmesi hariç, o da onayla).

## 4. Mevcut olanı öğren

```
node tools/step-catalog.mjs
```

(MCP aracı: `heal_step_catalog`)

## 5. Testi yaz

Depo kurallarına (`.github/copilot-instructions.md`) göre üç dosya:

- `pages/<Sayfa>Page.java`: plandaki id'ler için `byTestId("...")`.
- `steps/<Sayfa>Steps.java`: önce katalogdaki step'leri kullan, yalnızca eksik olanı yaz.
- `features/<sayfa>.feature`, `@<sayfa>` etiketiyle. Senaryolar bu sırayla ve yalnızca bunlar:
  1. `@smoke`: ekran shell içinde açılır, ana elemanlar görünür.
  2. Ana akış: ekranın asıl işi bir kez, baştan sona.
  3. Varsa bir alan doğrulaması (hatalı girişte hata mesajı).

Gerçek müşteri verisi kullanma. Testi geçirmek için bekleme ya da doğrulama gevşetme yazma.

## 6. Koş ve onar

UI'ın çalıştığından emin ol (kullanıcıya sor; kendin başlatma). Sonra:

```
node tools/heal.mjs --apply --tags @<sayfa>
```

(MCP aracı: `heal_run_and_heal`)

Betik koşar, eksik locator'ları onarır, yeşil bitmezse yamaları geri alır ve hatayı sınıflandırıp
`engeller.md` dosyasına yazar. Sonuç `passed` değilse:

- `derleme-hatasi`, `tanimsiz-step`, `belirsiz-step`: yazdığın kodu düzelt, tekrar koş (en çok 2 kez).
- `dogrulama-hatasi`, `zaman-asimi`: testi gevşetme. Ekranın gerçek davranışını kullanıcıya sor.
- `aday-belirsiz`: `target/heal/snippet.txt` dosyasını oku (sayfanın ilgili bölümü). Hangi elemanın
  kastedildiğini gerekçesiyle kullanıcıya öner; onay almadan Page Object'i değiştirme.
- `id-eksik`: eleman sayfada var ama test-id'si yok. `sadece-id` moduyla UI'a eklenmesini öner.
- Diğerleri (`uygulama-acilmiyor`, `tarayici-baslamadi`, `tiklanamiyor`...): dur ve bildir.

## 7. Id'lerin DOM'a ulaştığını doğrula

```
node tools/verify-testids.mjs
```

(MCP aracı: `heal_testids` (action: `verify`))

"Kodda var, hiçbir dökümde yok" listesindeki her id için: bileşen prop'u aktarmıyorsa 2. adıma dön;
eleman hiçbir senaryoda görünmüyorsa kullanıcıya bildir.

## 8. Özetle

- İki projede değişen dosyalar (UI değişiklikleri ayrı commit olmalı).
- Yazılan senaryolar ve son koşunun sonucu.
- Onarılan locator'lar, varsa.
- `engeller.md` dosyasına eklenen kayıtlar ve açık sorular.

Elle yapılan ya da kullanıcının söylediği önemli bir şey varsa (örneğin "giriş OTP istiyor") günlüğe
not düş: `node tools/rapor.mjs --not "..."` (MCP aracı: `heal_note`). Son olarak durum raporunu
üret ve çıktısını göster: `node tools/rapor.mjs` (MCP aracı: `heal_report` (action: `summary`)).

Bir adım beklenmedik biçimde bittiyse o çalışmanın kaydına bak: `heal_report` (action: `log`) aracı, `run: "son"`
(terminalde `node tools/rapor.mjs --log son`). Kayıtta testin tam çıktısı, aday sıralaması ve LLM
cevabı vardır.

## Alt bileşenler ve kütüphane bileşenleri

- Denetim (adım 1) sayfanın içe aktardığı bütün yerel bileşenleri de tarar; tablodaki her dosyanın
  önerilerini gözden geçir. `inside-component` satırları için id'yi kullanım yerinden prop olarak
  ver ve bileşenin onu aktardığından emin ol.
- Adım 5'ten önce `heal_report` (action: `components`) aracını çağır. Adım 7'den sonra tekrar çağır: doğrulama, her
  bileşenin DOM'daki halini kataloğa yazar. "Id sarmalayıcıda" denen bileşenlerde Page Object'i
  `byTestId("...").$("input")` biçiminde düzelt; "DOM'a ulaşmadı" denenleri özet raporunda belirt.
