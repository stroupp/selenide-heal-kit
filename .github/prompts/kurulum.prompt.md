---
agent: agent
description: Bu makineyi UI test akışı için hazırlar (Java, Maven, tarayıcı sürücüsü, MCP, ayarlar).
---

# Kurulum

Bu makineyi `KURULUM.md` dosyasına göre hazırla. Önce o dosyayı oku. Sırayla ilerle; her adımdan
sonra ne bulduğunu bir iki cümleyle söyle.

## Kurallar

- `heal.env` dosyasını **açma, okuma, yazdırma**. İçinde şifre ve anahtar var. Bir değer eksikse
  kullanıcıdan `ayarla.cmd` çalıştırmasını iste; değeri sohbete yazdırma.
- Sistem ayarlarını, `JAVA_HOME`'u, `PATH`'i, `%USERPROFILE%\.m2\settings.xml` dosyasını değiştirme.
  Gerekeni kullanıcıya söyle; makineye özel yollar `heal.env` üzerinden verilir.
- Hiçbir şey indirme ya da kurma. Eksik araç varsa kullanıcıya bildir.
- `pom.xml` dışında proje dosyalarını değiştirme; `pom.xml`'de de yalnızca 3. adımdaki eklemeleri yap.

## Adımlar

1. **Dosyalar yerinde mi?** Proje kökünde `tools/`, `run-tests.cmd`, `ayarla.cmd`, `heal.env.example`,
   `heal.config.json` olmalı. `.gitignore` içinde `heal.env`, `target/`, `heal-gunluk.jsonl`, `heal-logs/`
   satırları yoksa ekle.

2. **Yardımcı sınıflar.** `Shell.java` ve `FailureHooks.java` test paketinde yoksa kullanıcıya
   sor, kopyala, `package` satırını projenin paketine göre düzelt. Cucumber çalıştırıcısındaki
   `glue` değerinin hook'un paketini kapsadığını kontrol et.

3. **pom.xml.** Selenide, `cucumber-java` ve projenin kullandığı Cucumber çalıştırıcısı tanımlı
   olmalı. Eksikse kullanıcıya göster ve onayla ekle. Surefire `systemPropertyVariables` içinde
   `selenide.browser` olmalı.

4. **Ayarlar.** `heal.env` yoksa kullanıcıdan Heal Kit panelini (ya da `ayarla.cmd`) kullanmasını iste
   ve bitince haber vermesini bekle.

4b. **Projeye uyarlama.** `heal_setup` (action: `project_profile`) aracını çağır (terminalde `node tools/profil.mjs`). Çıktıya
   göre `heal.config.json` dosyasını düzelt: `idNiteligiUi` ya da `idNiteligiJava` başka bir nitelik
   gösteriyorsa `testIdAttribute`; test kaynakları başka klasördeyse `javaTestRoot` ve `featureRoot`;
   yardımcı sınıflar `support`/`hooks` dışında bir pakette ise `ignoreFramesIn`. Betikleri değiştirme.
   `shadowKapali` sıfırdan büyükse ya da `uzakTarayici=evet` ise kullanıcıya söyle ve `heal_note` ile not düş.

5. **Kontrol.** `heal_setup` (action: `doctor`) aracını çağır (MCP yoksa terminalde `node tools/doctor.mjs`).
   Her `[HATA]` için `KURULUM.md`'nin "Sık çıkan sorunlar" bölümündeki çözümü kullanıcıya anlat.
   Çözüm kullanıcının bir değer girmesini gerektiriyorsa `ayarla.cmd`'ye yönlendir. Tekrar çalıştır.

6. **MCP.** `heal_setup` (action: `doctor`) aracını MCP üzerinden çağırabildiysen MCP çalışıyor demektir. Çağıramadıysan
   kullanıcıya `KURULUM.md`'nin 4. bölümündeki adımları göster.

6b. **LLM.** `heal.env`'de LLM adresi girildiyse `heal_setup` (action: `llm_test`) aracını çağır (terminalde
   `node tools/llm-test.mjs`) ve sonucu bir cümleyle söyle.

7. **İlk koşu.** `[HATA]` kalmadıysa `heal_run_and_heal` aracını `apply: false` ile çağır
   (terminalde `node tools/heal.mjs`). Sonucun sınıfını ve anlamını kullanıcıya söyle.

Aynı sorun iki denemede çözülmezse `heal_record_obstacle` ile (terminalde `node tools/obstacle.mjs`)
kayıt düş ve dur.

## Bitince

Kısa bir özet ver: hangi kontroller geçti, hangi uyarılar kaldı, MCP çalışıyor mu, ilk koşunun sonucu.
Sonra durum raporunu üret ve göster: `heal_report` (action: `summary`) aracı (terminalde `node tools/rapor.mjs`).
