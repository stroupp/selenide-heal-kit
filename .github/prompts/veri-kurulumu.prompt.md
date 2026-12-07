---
agent: agent
description: İş testleri için veri katmanını kurar: TestData, projenin SQL yardımcısına bağlanan gateway ve ayarlar
---

# Veri katmanını kur

İş testlerinden önce bir kez yapılır. Ayrıntı: `KURULUM.md`, bölüm 12.

## Kurallar

- Projenin mevcut SQL yardımcısını **değiştirme**; yalnızca çağır.
- Veritabanından satır okuyup sohbete yazdırma. Denemeyi tablo yapısı okuyarak yap.
- `heal.env` dosyasını açma.

## Adımlar

1. **Dosyaları kontrol et.** Test projesinde şunlar olmalı (yoksa kullanıcıdan kit deposundan
   kopyalamasını iste; paket satırlarını projeye göre düzelt):
   - `support` (ya da `util`) paketinde `TestData.java`
   - `steps` paketinde `HealDbSteps.java` (`TestData` import'u pakete göre düzeltilir)
   - feature klasöründe `heal-db.feature`
2. **Projenin SQL yardımcısını bul.** Test kaynaklarında sorgu ve güncelleme çalıştıran sınıfı ve mevcut
   bir kullanımını bul: metot imzaları, dönen cevabın satırlara nasıl çevrildiği.
3. **Gateway sınıfını yaz.** `TestData.Gateway` arayüzünü uygulayan, parametresiz kurucusu olan bir
   sınıf (`ProjectGateway`): `query`, yardımcıyı çağırıp her satırı kolon adı (büyük harf) → değer
   eşlemesine çevirir; `update`, yardımcının güncelleme metodunu çağırır. Yardımcı hata dönerse
   `RuntimeException` fırlat; hata metnine sorgu sonucunu koyma.
4. **Ayarları yaz.** `heal.config.json` içinde:

   ```json
   "db": {
     "gatewayClass": "<paket>.ProjectGateway",
     "dialect": "oracle",
     "allowedDatabases": ["<kullanıcının verdiği test veritabanı adları>"],
     "sources": [{ "name": "<kısa ad>", "database": "<veritabanı>", "schema": "<şema>" }]
   }
   ```

   Veritabanı adlarını kullanıcıya sor; tahmin etme. Canlı ortam adı yazma. Kaynakları (`sources`)
   kullanıcı Heal Kit panelindeki *Veri kaynakları* alanından da girebilir (`ad=VERITABANI.SEMA`);
   panelde girilmişse üzerine yazma.
5. **`.gitignore`.** `heal-db-defter.jsonl` ve `heal-db-yapi.json` satırlarını ekle.
6. **Dene.** Kullanıcıdan bildiği bir tablo adı iste ve `heal_db_schema` aracını çağır
   (`source: <kaynak adı>`; terminal: `node tools/db.mjs --yapi --kaynak <ad> --tablo <TABLO>`).
   Kolon listesi geliyorsa kurulum tamamdır. Gelmiyorsa çıktıdaki sınıfa bak:
   - "kit senaryosu bulunamadı": 1. adımdaki dosyalar eksik ya da glue yolu `steps` paketini kapsamıyor.
   - `db-hatasi`: gateway yardımcıyı yanlış çağırıyor ya da kullanıcının sözlük görünümlerini
     (`ALL_TAB_COLUMNS`) okuma yetkisi yok.
   - `izin-yok`: veritabanı adı `allowedDatabases` listesinde değil ya da kaynak adı tanımlı değil.
7. **Özet.** Hangi sınıf yazıldı, hangi veritabanlarına izin verildi, hangi kaynaklar tanımlı, deneme
   sonucu. Son olarak `heal_business_status` çıktısını göster.
