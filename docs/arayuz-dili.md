# Arayüz dili (Türkçe + İngilizce)

<!-- AGENTS.md'den taşındı: her oturumda okunması gerekmeyen ayrıntılar. Metin değiştirilmeden, olduğu gibi aktarıldı. -->

28.10.2026'dan beri arayüz iki dilli (`lib/dil.ts`). Yeni metin İKİ dilde
yazılır, kullanıldığı yerde: sunucuda `const t = await ceviri()`
(`lib/dil-sunucu.ts`), istemcide `const t = useCeviri()`
(`app/_components/dil-saglayici.tsx`), sonra `t({ tr: "…", en: "…" })`.
Anahtarlı katalog yok, bilerek. Etiket haritaları `Metin` taşır ve
çağıran `t(...)` ile seçer. **Şablon metnin içine `Metin` koymayın:**
`${statusLabel(x)}` derlenir ama "[object Object]" yazar; bunu
`@typescript-eslint/restrict-template-expressions` yakalıyor.
Tarih/sayı biçimi `YEREL[dil]` ile. Asistan istemleri ve asistanın
bağlamı Türkçe kalır. İngilizce 28.10.2026'da açıldı
(`INGILIZCE_YAYINDA`). Dil ilk ziyarette proxy.ts'te bir kez kararlaşır:
oturumu olan mevcut müşteri Türkçe, yeni ziyaretçi tarayıcının dili;
sonrası kullanıcının seçimi. Belge dili (`lib/belge-dili.ts`) arayüz
dilinden ayrıdır: şekil/tablo etiketleri, kapak, atıf biçimi ona göre.
