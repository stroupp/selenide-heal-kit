---
agent: agent
description: Bir sayfanın iş kurallarını UI, BFF ve BE kodundan çıkarır ve onay için tablo halinde sunar
---

# İş kurallarını çıkar

Girdi: sayfanın adı ya da bileşen dosyası. Çalışma alanında UI projesi, varsa BFF ve BE projeleri açık olmalı.

Amaç test yazmak değil, **neyin test edileceğine karar verdirmek**. Bu komut hiçbir dosyayı değiştirmez,
yalnızca `is-kurallari/<sayfa>.md` dosyasını yazar.

## Kurallar

- BFF ve BE projelerinde **hiçbir dosyayı değiştirme**; yalnızca oku.
- Veritabanından satır okuma. Tablo yapısı gerekiyorsa `heal_db_schema` aracını kullan.
- Koddan çıkardığın şey kodun **ne yaptığıdır**, ne yapması gerektiği değil. Emin olmadığın her kuralı
  "emin değilim" diye işaretle; tahmini kural diye yazma.
- Müşteri verisi, gerçek isim, hesap ya da kimlik numarası yazma.

## Adımlar

1. **Sayfanın çağrılarını bul.** UI bileşeninde ve alt bileşenlerinde servis çağrılarını (fetch, axios,
   query hook'ları) listele: uç adresi, metodu, hangi kullanıcı eylemiyle tetiklendiği.
2. **BFF'te izle.** Her ucun controller'ını, yaptığı doğrulamaları, yetki kontrollerini ve BE'ye
   yaptığı çağrıyı bul.
3. **BE'de izle.** Servis katmanındaki koşulları, hata kodlarını ve mesajlarını, yazdığı ya da okuduğu
   tabloları bul.
4. **UI'daki kuralları ekle.** Zorunlu alanlar, biçim ve sınır kontrolleri, bir seçime bağlı olarak
   açılan ya da kapanan alanlar, yetkiye göre gizlenen düğmeler.
5. **Tabloyu yaz.** `is-kurallari/<sayfa>.md` dosyasına:

   | No | Kural | Koşul | Beklenen sonuç | Katman | Kaynak | Gereken veri | Güven |
   |---|---|---|---|---|---|---|---|
   | K01 | En fazla 20 kolon seçilebilir | 21. kolon seçilir | Uyarı çıkar, seçim eklenmez | UI | `dosya:satır` | yok | yüksek |

   - **Katman:** kuralın uygulandığı yer (UI, BFF, BE). Aynı kural birden çok katmandaysa hepsini yaz.
   - **Gereken veri:** senaryonun çalışması için veritabanında ne olmalı ("aktif fonu olan müşteri").
     Veri gerekiyorsa hangi tablolar olduğunu yaz.
   - **Güven:** yüksek (koşul ve sonuç kodda açık), orta, düşük (tahmin).
6. **Kullanıcıya sun.** Tabloyu göster ve şunları sor: hangi kurallar yanlış, hangileri eksik, hangileri
   test edilmeye değer. Kullanıcı onaylamadan senaryo yazma.

Onaydan sonraki adım: `/is-testi-yaz <sayfa>`.
