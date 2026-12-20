---
agent: agent
description: Bir sayfanın iş kurallarını UI, BFF ve BE kodundan çıkarır ve onay için tablo halinde sunar
---

# İş kurallarını çıkar

Girdi: sayfanın adı ya da bileşen dosyası. Komut panelden geldiyse adın yanında `giriş dosyası: ...`,
`kayıt alındı (...)` ve `taslak hazır` notları olabilir: giriş dosyasını oradan al; kayıt alındıysa
`heal_service` (action: `record`) çağırma, doğrudan `heal_service` (action: `profile`) ve `heal_page` (action: `profile`) ile oku. UI klasörü (`HEAL_UI_ROOT`) ve varsa BFF ile BE klasörleri
(`HEAL_BFF_ROOT`, `HEAL_BE_ROOT`) ya da depo adresleri (`HEAL_BFF_REPO`, `HEAL_BE_REPO`) panelde tanımlı
olmalı. Depo adresi verildiyse kodu kit kendisi çeker ve kod **çalışma alanının dışındadır**: BFF ve BE
dosyalarını kendi dosya araçlarınla değil `heal_code` (action: `read`) ile oku, `heal_code` (action: `search`) ile ara.

Amaç test yazmak değil, **neyin test edileceğine karar verdirmek**. Bu komut yalnızca
`is-kurallari/<sayfa>.md` dosyasını yazar.

## Kurallar

- UI, BFF ve BE projelerinde **hiçbir dosyayı değiştirme**; yalnızca oku.
- Veritabanından satır okuma. Tablo yapısı gerekiyorsa `heal_db` (action: `schema`), bir kolonun aldığı değerler
  gerekiyorsa `heal_db` (action: `profile`) aracını kullan.
- Koddan çıkardığın şey kodun **ne yaptığıdır**, ne yapması gerektiği değil. Emin olmadığın her kuralı
  işaretle; tahmini kural diye yazma.
- Her kuralın **kaynağını** yaz (`dosya:satır`). Kaynağını gösteremediğin kuralı tabloya koyma;
  "sorulacaklar" listesine yaz.
- Müşteri verisi, gerçek isim, hesap ya da kimlik numarası yazma.
- `is-kurallari/` klasörü kod yolları içerir: banka dışına çıkacak bir rapora ya da kayda kopyalama.

## Adımlar

1. **Taslağı yerel modele çıkart.** `heal_rules` (action: `draft`) aracını sayfanın giriş dosyasıyla çağır
   (terminal: `node tools/kural.mjs --entry <sayfa dosyası>`). Kit her servis çağrısının UI → BFF → BE
   zincirindeki kodu yerel modele okutur ve taslak kuralları kaynağıyla (`dosya:satır`) döndürür. Büyük
   sayfada dakikalar sürebilir; bekle. Bu bir **taslaktır**: aşağıdaki adımlar onu doğrulamak ve
   eksiğini tamamlamak içindir, yeniden baştan çıkarmak için değil.
   - Her taslak kuralın kaynak satırını aç (BFF/BE çalışma alanında değilse `heal_code` (action: `read`)
     `layer`, `file`, `lines` ile). Kod kuralı gerçekten söylüyorsa tabloya al; söylemiyorsa at.
   - Araç "N dakika önce çıkarılan taslak" diye başlıyorsa taslak panelden önceden hazırlanmıştır;
     onu kullan, yeniden çıkartma.
   - Araç "yerel LLM adresi tanımlı değil" derse ya da istekler cevapsız kaldıysa taslaksız devam et.
2. **Haritayı çıkar.** `heal_code` (action: `map`) aracını sayfanın giriş dosyasıyla çağır
   (terminal: `node tools/uc-haritasi.mjs --entry <sayfa dosyası>`). Çıktı her servis çağrısı için
   zinciri verir: UI satırı → BFF ucu → çağırdığı servis yöntemleri → BE ucu → onun servisleri; her
   halkada doğrulama, yetki, hata, koşul ve veri satırlarının numaraları.
3. **Eşleşmeyenleri elle bul.** Harita desenle çalışır ve kaçırabilir. "eşleşen uç bulunamadı" ya da
   "BE çağrısı bulunamadı" dediği her çağrı için adresin son bölümleriyle ve istemci adıyla arama yap.
   Bulamazsan tabloya değil "sorulacaklar" listesine yaz. Adres hiç çıkmadıysa (sabitler dosyası,
   üretilmiş istemci) servis modülünü açıp çağrıları oradan izle.
4. **Gösterilen satırları oku.** Haritanın verdiği satırlardan taslakta **olmayanları** dosyada aç ve her birinden kuralı çıkar:
   - *doğrulama:* hangi alan, hangi sınır ya da biçim, ihlalde ne oluyor
   - *yetki:* hangi rol ya da yetki, yoksa ne oluyor
   - *koşul / hata:* hangi durumda hangi hata kodu ya da mesajı dönüyor
   - *veri:* hangi tablo okunuyor ya da yazılıyor, hangi koşulla
   Hata kodunun ekranda hangi mesaja dönüştüğünü UI tarafında (hata yakalama, çeviri anahtarları) bul.
5. **UI'daki kuralları ekle.** Sayfanın ve alt bileşenlerinin kodunda: zorunlu alanlar, biçim ve sınır
   kontrolleri, bir seçime bağlı açılan ya da kapanan alanlar, yetkiye göre gizlenen düğmeler,
   gönderimden önceki kontroller.
6. **Servisten gerçekte ne geldiğine bak.** Kural bir servisin döndürdüğü değere bağlıysa (liste, kod,
   bayrak, tutar) kodu okumak yetmez. Sayfanın smoke senaryosu varsa `heal_service` (action: `record`) aracını
   sayfanın etiketiyle çağır (terminal: `node tools/servis.mjs --kaydet --etiket @sayfa`). Çıktı her
   çağrının **profilidir**: alan adları, tipler, liste boyu, kod alanlarının aldığı değerler, sayı ve
   tarih aralıkları. Kişisel veri alanları (ad, telefon, e-posta, IBAN, adres,
   kimlik ve kart no) gizlidir; onları görmeye çalışma. Müşteri no gibi iç numaralar görünür.
   - Profildeki her **kod değeri** ve her **evet/hayır alanı** için UI kodunda karşılığını bul: bu değer
     geldiğinde ekranda ne değişiyor (satır, rozet, kapalı düğme, ek alan)? Her biri bir kural satırıdır.
   - Değerler arasındaki ilişkiyi anlamak gerekiyorsa `heal_service` (action: `ask`) ile yerel modele **tek ve somut**
     bir soru sor ("blocked alanı evet olan kayıtlarda başka hangi alanlar hep aynı?"). Cevaba göre
     yeni soru sor. Araç kapalıysa kullanıcıya nasıl açılacağını söyler; ısrar etme, profille devam et.
   - Yerel modelin cevabı bir yorumdur. Kural tablosuna ancak koddaki karşılığını bulduysan ya da
     kullanıcı doğruladıysa yaz; aksi halde "sorulacaklar" listesine koy.
   - Kodda dalı olan ama kayıtta **hiç gelmeyen** değerleri ayrıca listele ("kodda X tipi için dal var,
     test verisinde X gelmedi"): bunlar için veri gerekir.
   - **Ekranın o sırada nasıl göründüğüne de bak.** Aynı kayıt koşusu ekranları da kaydeder:
     `heal_page` (action: `profile`) her ekranın öğelerini verir (test-id'ler, düğmelerin açık/kapalı durumu, görünen
     metin ve değerler). Bir kuralın "beklenen sonuç" kolonunu buradan doldur: hangi öğe kapalı, hangi
     mesaj hangi test-id altında çıkıyor. İlişki gerekiyorsa `heal_page` (action: `ask`) ile yerel modele sor.
   - Kayıt dosyasını açma, içeriğini terminale yazdırma; yalnızca araçların çıktısını kullan.
7. **Katmanları karşılaştır.** Aynı kural birden çok katmandaysa tek satırda birleştir ve katmanları
   yaz. Katmanlar **çelişiyorsa** (UI 20'ye izin veriyor, BE 10'da hata veriyor) bunu ayrı bir satır
   olarak "çelişki" notuyla yaz: en değerli test adayı budur.
8. **Tabloyu yaz.** `is-kurallari/<sayfa>.md`:

   | No | Kural | Koşul | Beklenen sonuç | Katman | Kaynak | Gereken veri | Güven | Test |
   |---|---|---|---|---|---|---|---|---|
   | K01 | En fazla 20 kolon seçilebilir | 21. kolon seçilir | Uyarı çıkar, seçim eklenmez | UI | `dosya:satır` | yok | yüksek | |

   - **Beklenen sonuç:** ekranda görülebilen sonuç (mesaj, kapalı düğme, listedeki değer). Yalnızca
     veritabanında görülebiliyorsa onu yaz.
   - **Gereken veri:** senaryonun çalışması için veritabanında ne olmalı ve hangi tablolarda.
   - **Kaynak:** servis cevabından çıkan kurallarda uç adresini ve alanı da yaz (`GET /adres, alan: type`).
   - **Güven:** yüksek (koşul ve sonuç kodda açık), orta, düşük (zincirin bir halkası okunamadı).
   - **Test:** boş bırak; kullanıcı dolduracak.

   Tablonun altına iki liste: **Sorulacaklar** (kaynağı bulunamayan, eşleşmeyen çağrılar) ve
   **Okunamayan katmanlar** (klasörü verilmemiş BFF/BE).

   Dosyanın ilk satırı `Onay: bekliyor` olsun.
9. **Kullanıcıya sun.** Tabloyu göster ve sor: hangi kurallar yanlış, hangileri eksik, hangileri test
   edilecek. Kullanıcı onaylayınca ilk satırı `Onay: evet (<tarih>)` yap. Onaysız senaryo yazma.

   Onaydan sonra `heal_rules` (action: `coverage`, `page: <sayfa>`) aracını bir kez çağır: kuralların
   kaynak satırlarının parmak izini alır. Kod sonradan değişirse aynı rapor hangi kuralın yeniden
   doğrulanması gerektiğini gösterir.

Onaydan sonraki adım: `/is-testi-yaz <sayfa>`.
