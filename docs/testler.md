# Testler

<!-- AGENTS.md'den taşındı: her oturumda okunması gerekmeyen ayrıntılar. Metin değiştirilmeden, olduğu gibi aktarıldı. -->

`tests/unit/` yalnızca Next, React ya da Supabase'e dokunmayan saf mantık
modülleri içindir. Bir mantık parçası test edilemiyorsa nedeni genellikle
böyle bir dosyanın içinde durmasıdır — ayırın. Bir hata düzeltince onu
sabitleyen testi de ekleyin.

`tests/editor/` (`npm run test:editor`) editörün eklenti listesinden
(`lib/tiptap-extensions.ts`) belge şemasını **tarayıcı olmadan** kurar
(`getSchema`) ve gerçek ProseMirror belgeleri üzerinde çalışır: şema
sözleşmesi, bul-değiştir, başlık numaraları, yazdırma HTML'i. DOM taklit
edilmiyor — taklidin davranışı tarayıcıyla birebir olmadığı için yeşil bir
test yanlış güven verir; bu yüzden `renderHTML`, `parseHTML`, seçim ve
kısayol davranışı kapsam dışı. Eklenti listesi editör bileşeninden ayrıldı:
test ile üretim AYNI listeyi kullanmalı, yoksa test kendi kopyasını
doğrular.

**Üç çıktı yolu birbirine karşı sınanır** (`tests/editor/cikti-yollari.test.ts`).
Aynı belge üç yerde çiziliyor ve her biri öznitelikleri kendi başına
yorumluyor: editör (`lib/tiptap-paragraph-formatting.ts`), yazdırma/PDF ve
danışman paylaşımı (`lib/tiptap-html.ts`), Word (`lib/tiptap-docx.ts`).
26.09.2026'da kaynakçanın asılı girintisi editörde ve Word'de vardı,
yazdırma çıktısında HİÇ yoktu. Yeni bir biçim kuralı eklerken listeye bir
satır ekleyin: belge öznitelikli ve özniteliksiz çizilir, üç çıktının da
DEĞİŞMESİ ve beklenen biçimi taşıması istenir. Tek yola bakan bir test bu
sınıfı yakalamıyor.

`tests/db/` (`npm run test:db`) `supabase/schema.sql` ve migration'ları
PGlite'a kurar; kuralları Supabase rolleriyle (anon, authenticated) doğrudan
veritabanına gelen isteklerle sınar. Bir tabloya koruma (tetikleyici, RLS)
eklerken uygulamanın **meşru** akışını da orada sınayın.

**Her yeni fonksiyonun ardından `revoke all on function … from public, anon,
authenticated;` ve yalnızca gereken role `grant`.** Postgres yeni fonksiyonu
herkese açar; yalnızca `from public` yetmez (Supabase anon/authenticated'a
ayrıca verebilir). ArvoARC'ta siparişi "ödendi" yapan fonksiyon bu yüzden
herkese açık kaldı. `tests/db/guvenlik.test.mjs` hangi fonksiyonun kime açık
olduğunu sabitler; RLS politikasında kullanılan yardımcılar açık kalır.
