<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
# ArvoLab

Akademik çalışma yazım ve analiz platformu. Next.js 16 · React 19 · Supabase.
Genel tanıtım, kurulum ve komutlar için `README.md`.

Bu dosya her oturumda okunur; burada yalnızca her işte gereken kurallar var.
Gerekçeler ve ayrıntılar `docs/` altında: bir alana dokunmadan önce ilgili
dosyayı okuyun.

## Yapı

- `app/` sayfalar, route handler'lar, server action'lar
- `lib/` mantık (`lib/ai/` asistan, `lib/kanit/`, `lib/makale/`)
- `supabase/` şema ve migration'lar · `scripts/` denetim betikleri
- `tests/unit/` saf mantık · `tests/editor/` editör şeması · `tests/db/` PGlite

## Komutlar

- Geliştirme: `npm run dev` · yeni migration: `npm run db:new -- <ad>`
- Kontroller: aşağıdaki "Kontroller" bölümü

## Dil

Arayüz metinleri, hata mesajları ve kod yorumları **Türkçe**. Yorumlar "ne
yaptığını" değil **neden öyle olduğunu** anlatır; bir hata düzeltiliyorsa eski
davranış da yazılır ("Eskiden … oluyordu"). Yeni kod bu üsluba uyar.

**Arayüz iki dilli (tr + en).** Yeni metin İKİ dilde yazılır: sunucuda
`await ceviri()`, istemcide `useCeviri()`, sonra `t({ tr: "…", en: "…" })`.
Şablon metnin içine `Metin` koymayın. Ayrıntı: `docs/arayuz-dili.md`.

## Değişmezler

Erişim ve güvenlik için `docs/erisim-ve-guvenlik.md`'ye bakın:

- **Abonelik kapısı.** Dış maliyet üreten ya da içerik yazan her server action
  `isSubscriptionBlocked()` çağırır; ödeme, giriş, destek asla kapanmaz.
- **Kapıyı yalnızca net bir "hayır" kapatır.** İç ekip hiçbir koşulda engellenmez.
- **Okuma kurumla sınırlıdır.** Kural `public.gozetim_kapsami(kurum, roller)`;
  çıplak `has_role(...)` yazmayın. **NULL kurum asla eşleşmez.**
- **`ADMIN_ROLES` yalnızca `system_admin` ve `founder`.**
- **`lib/auth-guards.ts` bilerek `"use server"` DEĞİL.**
- **RLS asıl güvenlik katmanıdır.**
- **Paylaşım belirteci veritabanında ham tutulmaz.**
- **E-posta gönderimi akışı düşürmez.**

Asistan, kanıt ve makale için `docs/asistan-kurallari.md`'ye bakın:

- **Asistan yalnızca SOHBETTE yazar; belgeye eklemek kullanıcının eylemidir.**
- **Asistanın ürettiği her sayı girdide geçmek zorunda.**
- **Asistan kaynak önermez.**
- **Her asistan çalışması kaydedilir** (`lib/ai/kayit.ts` → `ai_assistant_runs`).
- **Yeni yetenek `lib/ai/erisim.ts` kapısından geçer.**
- **Kanıt durumları birbirinin yerine geçmez.**
- **Makale çalışma alanı kabul olasılığı ve "dergiye uygun" hükmü vermez.**

## Migration

**`supabase migration new` kullanmayın**, `npm run db:new -- <ad>` kullanın.
Dosyalar bir dönem gerçek tarihle değil "bir sonraki gün" mantığıyla
adlandırıldı; bugünün damgasıyla açılan dosya uygulanmışların önüne sıralanır.
Gerekçe ve denetim: `scripts/check-migrations.mjs`. Mevcut migration
düzenlenmez, yenisi eklenir. Yeni tablo eklerken RLS'i açıp politikalarını
aynı migration içinde yazın.

## Testler

Bir hata düzeltince onu sabitleyen testi de ekleyin. `tests/unit/` saf mantık,
`tests/editor/` editör şeması ve çıktı yolları, `tests/db/` RLS ve
tetikleyiciler. **Üç çıktı yolu birbirine karşı sınanır.** **Her yeni
fonksiyonun ardından `revoke all on function … from public, anon,
authenticated;` ve yalnızca gereken role `grant`.** Ayrıntı: `docs/testler.md`.

## Gizli bilgi ve veri

- Anahtar, token ve `.env*` içeriği ekrana basılmaz, log'a yazılmaz, commit'lenmez.
  Yeni değişken `.env.example`'a yalnızca adıyla eklenir.
- Testte, örnekte ve ekran görüntüsünde gerçek müşteri verisi kullanılmaz; sahte veri üretilir.

## Kontroller

`npx tsc --noEmit`, `npm run lint`, `npm run check:css`,
`npm run check:migrations`, `npm run check:rakamlar`, `npm run test:unit`,
`npm run test:editor`, `npm run test:db` — sekizi de CI'da (`.github/workflows/ci.yml`) çalışır.
Derleme CI'da yapılmaz, Vercel tarafında.

Rakam denetimi ve `tuzak-tamam: <sebep>` için `docs/kontroller.md`'ye bakın.

## Stil

TSX'te satır içi stil ve ham hex renk yok; ham renk yalnızca
`app/styles/tokens.css`'te. En küçük yazı 12px. `npm run check:css` denetler.
