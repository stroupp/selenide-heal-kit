---
agent: agent
description: Onaylanmış iş kuralları için veri hazırlayan, ekranı süren ve sonucu doğrulayan senaryolar yazar
---

# İş testi yaz

Girdi: sayfa adı ve (varsa) `is-kurallari/<sayfa>.md` içindeki onaylanmış kurallar, ya da kullanıcının
kendi yazdığı `.feature` senaryoları. Sayfanın smoke testi önceden yazılmış ve geçiyor olmalı.

## Değişmez kurallar

- Veritabanına **yalnızca `TestData` sınıfı üzerinden** eriş: `TestData.find`, `TestData.findOne`,
  `TestData.insert`. Projenin SQL yardımcısını step ya da Page Object içinden doğrudan çağırma.
- Her `insert`, kendi `DELETE ... WHERE ...` komutuyla birlikte verilir. Silme komutu yalnızca o
  senaryonun eklediği satırı hedeflemeli (birincil anahtarla). Temizliği sen çağırmazsın; kit'in
  `@After` hook'u yapar.
- `UPDATE` ile mevcut bir kaydı değiştirme. Senaryonun değiştireceği kaydı senaryo kendisi eklesin.
- Sohbete, terminale ya da kayıtlara **satır verisi yazdırma**. Sorgu sonucunu görmek için terminalden
  SQL çalıştırma. Tablo yapısı için `heal_db_schema` yeter.
- Yalnızca `heal.config.json` içindeki `db.allowedDatabases` listesindeki veritabanları kullanılır.
- Test verisi uydurma olmalı: gerçek müşteri adı, kimlik, hesap ya da kart numarası kullanma. Eklenen
  satırlar ayırt edilebilir olsun (ad alanında `HEAL TEST`, anahtarlar projenin test aralığında).
- BFF ve BE projelerinde hiçbir dosyayı değiştirme.

## Adımlar

1. **Kuralları al.** `is-kurallari/<sayfa>.md` varsa onaylanmış satırları oku. Yoksa kullanıcıdan
   senaryoları iste ya da `/is-kurallari-cikar` çalıştırmasını öner.
2. **Mevcut tarifleri oku.** `heal_data_recipes` aracını çağır (terminal: `node tools/db.mjs --tarifler`).
   İhtiyacını karşılayan bir metot varsa onu kullan.
3. **Tablo yapısını oku.** Gereken tablolar için `heal_db_schema` aracını çağır
   (terminal: `node tools/db.mjs --yapi --db <veritabanı> --sema <şema> --tablo T1,T2`). Zorunlu
   kolonlara, anahtarlara ve yabancı anahtarlara bak: ekleme sırası üst tablodan alt tabloya olmalı.
   Tablo "bulunamadı" derse adı kullanıcıya sor; tahmin etme.
4. **Veri tariflerini yaz.** Sorguları ve eklemeleri step'lere gömme. `support/DataRecipes.java`
   (yoksa oluştur) içinde adlandırılmış metotlar yaz:

   ```java
   public static Map<String, String> customerWithActiveFund() {
       return TestData.findOne("aktif fonu olan musteri", DB, SCHEMA, "SELECT ... FETCH FIRST 1 ROWS ONLY");
   }

   public static void insertCustomerWithLimit(int id, int limit) {
       TestData.insert(DB, SCHEMA, "INSERT INTO ...", "DELETE FROM ... WHERE ID = " + id);
   }
   ```

   `findOne` ilk parametresi, kayıt bulunamadığında raporda görünecek kısa tariftir.
5. **Senaryoyu yaz.** Her kural için bir senaryo: `Given` veriyi hazırlar (tarif metodu), `When` ekranı
   sürer (mevcut Page Object ve adımlar), `Then` sonucu doğrular: önce ekranda, sonra gerekiyorsa
   veritabanında (`TestData.find`). Senaryoya sayfanın etiketi ile `@is` etiketini ver.
6. **Koş ve onar.** `heal_run_and_heal` (etiket: sayfanın etiketi). Sonucu sınıfına göre ele al:

   | Sınıf | Anlamı | Ne yap |
   |---|---|---|
   | `veri-bulunamadi` | Tarif sorgusu satır döndürmedi | Koşulu gevşetme. Senaryo veriyi kendi eklesin ya da kullanıcıya sor. |
   | `db-hatasi` | Sorgu ya da ekleme hata verdi | Hata metnine ve tablo yapısına bak: zorunlu kolon, anahtar çakışması, sıra. |
   | `db-izin-yok` | Kit'in kuralı engelledi | Kuralı delme; kullanıcıya bildir. |
   | `dogrulama-hatasi` | Ekran ya da kayıt beklenenden farklı | Kural mı yanlış, uygulama mı? Kullanıcıya sor; beklentiyi kendiliğinden değiştirme. |
7. **Artık kayıt kontrolü.** `heal_db_leftovers` aracını çağır. Kayıt kaldıysa kullanıcıya göster ve
   onayıyla temizle.
8. **Özet.** Hangi kural için hangi senaryo yazıldı, hangileri geçti, hangileri için karar bekleniyor.

Bir senaryo "doğrulama hatası" ile düşüyorsa bu bir bulgu olabilir. Testi geçirmek için beklentiyi
değiştirme; kullanıcıya kuralı ve gözlenen davranışı yan yana göster.
