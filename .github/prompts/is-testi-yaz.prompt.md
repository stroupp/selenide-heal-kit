---
agent: agent
description: İş testini baştan sona adım adım yürütür: hazırlık, kurallar, onay, veri, senaryolar, koşu, temizlik
---

# İş testi yaz (rehberli)

Girdi: sayfa adı (örnek: `/is-testi-yaz limitler`). Kullanıcı bir veri kaynağı adı da söyleyebilir
("müşteri kaynağından"). Sayfanın smoke testi önceden yazılmış ve geçiyor olmalı.

Bu komut bir **sıra** izler. Hiçbir adımı atlama, sırayı değiştirme. Her adımın sonunda kullanıcıya
tek satır yaz: `Adım N/9 tamam: <ne yapıldı>`. Bir adım kullanıcıdan bilgi ya da onay bekliyorsa
**dur ve sor**; cevap gelmeden sonraki adıma geçme.

## Değişmez kurallar

- **Sen veritabanını yalnızca kit araçlarıyla ve yalnızca yapısıyla görürsün** (`heal_db_check`,
  `heal_db_schema`). Bu araçlar salt okunur bağlantı kullanır ve SQL kabul etmez.
- **Test kodu** veritabanına projenin yöntemiyle ulaşır. Test projesinde `TestData.java` varsa onu
  kullan (`TestData.find`, `findOne`, `insert`). Yoksa **projenin mevcut SQL yardımcısını, mevcut
  testlerdeki kullanımıyla** çağır: önce test kaynaklarında bir kullanımını bul (veritabanı adı, şema,
  sorgu parametreleri; cevabın nasıl okunduğu) ve aynı kalıbı izle. Yardımcıyı değiştirme, test
  projesine kit dosyası kopyalama.
- Yardımcının beklediği veritabanı ve şema adları, kaynak tanımındaki adlardan farklı olabilir
  (yardımcı kendi takma adlarını kullanabilir). Mevcut testlerde aynı şema için ne yazıldıysa onu kullan;
  örnek yoksa kullanıcıya sor.
- **Satır verisi okuma ve yazdırma.** Sohbete, terminale ya da kayıtlara sorgu sonucu dökme;
  terminalden SQL çalıştırma. Tabloyu tanımak için yapısını (`heal_db_schema`), kolonların aldığı
  değerleri (`heal_db_profile`) ve yerel modelin örnek satırlardan çıkardığı yorumu (`heal_db_ask`)
  kullan; satırların kendisini sen görmezsin.
- Veritabanı ve şema adını **tahmin etme**. Kullanıcının panelde tanımladığı kaynak adlarını kullan
  (`heal_db_sources`). Kullanıcı kaynak söylemediyse ve birden çok kaynak varsa sor.
- Her ekleme, kendi `DELETE ... WHERE ...` komutuyla birlikte yazılır; silme yalnızca o senaryonun
  eklediği satırı hedefler (birincil anahtarla). `TestData` varsa temizliği kit'in hook'u yapar; yoksa
  silmeyi senaryonun etiketine bağlı bir `@After` hook'una yaz ki senaryo düşse de çalışsın.
- Mevcut bir kaydı `UPDATE` ya da `DELETE` ile değiştirme. Senaryonun değiştireceği kaydı senaryo eklesin.
- Test verisi uydurma olmalı: gerçek müşteri adı, kimlik, hesap ya da kart numarası kullanma. Eklenen
  satırlar ayırt edilebilir olsun (ad alanında `HEAL TEST`, anahtarlar projenin test aralığında).
- UI, BFF ve BE projelerinde hiçbir dosyayı değiştirme (bu komutta UI'a test-id de eklenmez).

## Adımlar

### 1. Durumu oku

`heal_business_status` aracını `page: <sayfa>` ile çağır (terminal: `node tools/db.mjs --durum --sayfa <sayfa>`).
Çıktıyı kullanıcıya olduğu gibi göster. Listedeki `EKSİK` satırları aşağıdaki adımlarda sırayla
kapatacaksın; `TAMAM` olan adımı yeniden yapma, yalnızca "zaten hazır" de.

### 2. Veri katmanı (durum listesinde 1-4)

1-4 arasında eksik varsa `/veri-kurulumu` komutundaki adımları **burada, şimdi** uygula (kullanıcıyı
başka komuta gönderme): dosyalar, bağlantı (tnsnames.ora ile doğrudan ya da projenin SQL yardımcısına
bağlanan gateway sınıfı), izinli veritabanları. Eksik olan şey panelde doldurulacak bir alansa
(tnsnames.ora dosyası, kullanıcı, şifre) kullanıcıya hangi alan olduğunu söyle ve **bekle**. Sonra `heal_business_status`
aracını yeniden çağır; 1-4 `TAMAM` olmadan devam etme.

### 3. Veri kaynakları (durum listesinde 5)

`heal_db_sources` aracını çağır (terminal: `node tools/db.mjs --kaynaklar`).

- Kaynak yoksa kullanıcıya şunu söyle ve **bekle**: "Heal Kit panelinde *Veri kaynakları* alanına
  `ad=VERITABANI.SEMA` biçiminde ekleyip Kaydet'e basın (örnek: `musteri=TESTDB.CRM`). Aynı
  veritabanı *İzinli test veritabanları* alanında da olmalı."
- Kaynak varsa bu sayfa için hangilerinin kullanılacağını kullanıcıya sor (tek kaynak varsa onu kullan).
- "UYARI: veritabanı izinli listede değil" görürsen kullanıcıya bildir; kendin ekleme.
- Kullanılacak kaynaklar belli olunca `heal_db_check` aracını çağır (terminal:
  `node tools/db.mjs --baglanti`). `HATA` veren kaynak varsa çıktıyı kullanıcıya göster ve **dur**;
  bağlantı kurulmadan sonraki adımlara geçme. "şemada görünen tablo: 0" uyarısında şema adını sor.

### 4. Kurallar (durum listesinde 7-8)

`is-kurallari/<sayfa>.md` yoksa `/is-kurallari-cikar` komutundaki adımları **burada** uygula:
`heal_layer_map` ile UI → BFF → BE zincirini çıkar, gösterilen satırları oku, kural tablosunu yaz.
Dosya varsa oku; kullanıcı "yeniden çıkar" demedikçe yeniden üretme.

BFF ve BE klasörleri verilmemişse bunu açıkça söyle: kurallar yalnızca UI kodundan ve kullanıcının
anlattıklarından gelir, sunucu tarafındaki kurallar eksik kalır.

### 5. Onay (durum listesinde 9) — burada dur

Kural tablosunu kullanıcıya göster ve sor:

1. Hangi kurallar yanlış ya da eksik?
2. Hangileri test edilecek? (Hepsi gerekmez; "güven: düşük" olanları tek tek sor.)
3. Her kuralın verisi hangi kaynaktan gelecek?

Kullanıcı cevaplayınca tabloyu düzelt, test edilmeyecek satırların `Test` kolonuna `hayır` yaz ve
dosyanın **ilk satırına** `Onay: evet (<tarih>)` yaz. Kullanıcı onaylamadan bu satırı yazma ve
6. adıma geçme.

### 6. Tablo yapısı (durum listesinde 6)

Onaylanan kuralların "Gereken veri" kolonundaki tablolar için `heal_db_schema` aracını
`source: <kaynak adı>`, `tables: T1,T2` ile çağır
(terminal: `node tools/db.mjs --yapi --kaynak <ad> --tablo T1,T2`).

- Zorunlu kolonlara, birincil ve yabancı anahtarlara bak: ekleme sırası üst tablodan alt tabloya.
- Tablo "bulunamadı" derse adı kullanıcıya sor; tahmin etme. Kaynak yanlış olabilir.
- **Kolonların gerçekte aldığı değerlere bak.** Ekleme yapacağın ya da koşulla arayacağın her tablo
  için `heal_db_profile` aracını çağır (terminal: `node tools/db.mjs --profil --kaynak <ad> --tablo T`).
  Durum, tip ve bayrak kolonlarının hangi değerleri aldığını, hangi kolonların çoğunlukla boş kaldığını
  buradan öğren; insert'te uydurma kod kullanma, profilde gördüğün değerleri kullan. Kuralın koşulu bir
  değere bağlıysa profili o değerle daralt (`column`, `value`).
- **Kolonlar arası ilişki gerekiyorsa** `heal_db_ask` ile yerel modele tek ve somut bir soru sor
  ("DURUM B olan kayıtlarda hangi kolonlar dolu, A olanlardan farkı ne?"). Cevaba göre yeni soru sor.
  Modelden **koşul** iste, belirli bir kaydın anahtarını değil: senaryo ya kendi satırını ekler ya da
  koşula uyan kaydı çalışırken projenin yardımcısıyla arar. Cevap bir yorumdur; zorunlu kolonları ve
  anahtarları yine tablo yapısından doğrula.
- Bu iki araç "kapalı" derse kullanıcıya hangi panel alanının açılacağını bir kez söyle ve tablo
  yapısıyla devam et; ısrar etme.
- Okuduğun tabloları ve her biri için "okunacak mı, eklenecek mi" kararını bir satırla özetle.

### 7. Veri tarifleri

Önce `heal_data_recipes` aracını çağır (terminal: `node tools/db.mjs --tarifler`); ihtiyacı karşılayan
metot varsa onu kullan. Yoksa `support/DataRecipes.java` (yoksa oluştur) içine adlandırılmış metot yaz.
Sorguları step'lere gömme. Kaynak adını kullan, veritabanı ve şema adını koda yazma:

`TestData` yoksa aynı metotlar projenin yardımcısını çağırır; kalıp mevcut testlerden alınır. `TestData`
varsa:

```java
public static Map<String, String> customerWithActiveFund() {
    return TestData.findOne("aktif fonu olan musteri", "musteri", "SELECT ... FETCH FIRST 1 ROWS ONLY");
}

public static void insertCustomerWithLimit(int id, int limit) {
    TestData.insert("musteri", "INSERT INTO ...", "DELETE FROM ... WHERE ID = " + id);
}
```

`findOne` ilk parametresi, kayıt bulunamadığında raporda görünecek kısa tariftir. Karar: kural
**belirli bir durumda** veri istiyorsa (sınırda bir tutar, kapalı bir hesap) senaryo veriyi kendi
eklesin; yalnızca "herhangi bir uygun kayıt" yetiyorsa `findOne` kullan.

### 8. Senaryolar ve koşu

Onaylanan her kural için bir senaryo yaz. Senaryo adının başına kural numarasını koy (`K03 ...`):
`Given` veriyi hazırlar (tarif metodu), `When` ekranı sürer (mevcut Page Object ve adımlar), `Then`
sonucu doğrular: önce ekranda, sonra gerekiyorsa veritabanında (`TestData.find`). Sayfanın etiketi
ile `@is` etiketini ver. BFF ya da BE katmanındaki bir kuralın sonucu da ekrandan doğrulanır (hata
mesajı, kapalı düğme, listede görünen değer).

**Servisin döndürdüğüne bağlı kurallar** için sabit değer bekleme; senaryo o an gelen cevabı okusun.
Test projesinde `ServiceCalls.java` olmalı (hooks paketi; yoksa kullanıcıdan kit deposundan
kopyalamasını iste):

```java
ServiceCalls.start();                                   // sayfaya gitmeden önce, ya da adımın başında
Map<String, Object> answer = ServiceCalls.last("/adres-parcasi").json();   // çağrıyı bekler
for (Map<String, Object> item : (List<Map<String, Object>>) answer.get("liste")) {
    // her eleman için: ekranda karşılığı var mı, koduna göre doğru mu gösteriliyor
}
```

- Döngü, kuralın her dalını ayrı doğrulasın (kod A ise şu görünür, değilse görünmez).
- Liste boşsa senaryo sessizce geçmesin: boş liste ayrı bir kuraldır, yoksa açık bir hata ver.
- Cevaptaki değerleri konsola ya da rapora yazdırma; hata mesajında alan adı ve kod yeter.
- Kayıtta hiç gelmeyen kodlar için senaryo yazma; özetin sonunda "veri gerekiyor" diye listele.

Sonra `heal_run_and_heal` (etiket: sayfanın etiketi). Sonucu sınıfına göre ele al:

| Sınıf | Anlamı | Ne yap |
|---|---|---|
| `veri-bulunamadi` | Tarif sorgusu satır döndürmedi | Koşulu gevşetme. Senaryo veriyi kendi eklesin ya da kullanıcıya sor. |
| `db-hatasi` | Sorgu ya da ekleme hata verdi | Hata metnine ve tablo yapısına bak: zorunlu kolon, anahtar çakışması, sıra. |
| `db-izin-yok` | Kit'in kuralı engelledi (izinli olmayan veritabanı, tanımsız kaynak, SELECT dışı okuma) | Kuralı delme; kullanıcıya bildir. |
| `dogrulama-hatasi` | Ekran ya da kayıt beklenenden farklı | Bu bir bulgu olabilir. Beklentiyi kendiliğinden değiştirme; kuralı ve gözlenen davranışı yan yana gösterip kullanıcıya sor. |

### 9. Temizlik ve özet

`TestData` kullanıldıysa `heal_db_leftovers` aracını çağır; kayıt kaldıysa sayısını kullanıcıya söyle ve
onayıyla temizle. Kullanılmadıysa her eklemenin silme komutunun hook'ta olduğunu tek tek kontrol et ve
kullanıcıya eklenen tabloları say.

Özet tablosu yaz: kural no, senaryo adı, sonuç (geçti / düştü: sınıf / karar bekliyor), kullanılan
kaynak. Ardından test edilmeyen kuralları ve nedenini (kullanıcı istemedi, veri yok, katman
okunamadı) ayrıca listele.
