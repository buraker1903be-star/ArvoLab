# Erişim ve güvenlik değişmezleri

<!-- AGENTS.md'den taşındı: her oturumda okunması gerekmeyen ayrıntılar. Metin değiştirilmeden, olduğu gibi aktarıldı. -->

- **Abonelik kapısı.** Dış maliyet üreten (OpenAI, depolama, ağır çözümleme)
  ya da yeni içerik yazan her server action `isSubscriptionBlocked()`
  çağırmalı. Paneldeki kapı yalnızca ekranı kapatır; sunucu işlemi doğrudan
  çağrılabilir. Hangi işlemde kapı var, hangisinde bilerek yok — listesi
  `lib/access.ts` içinde. Ödeme, giriş ve destek yolları **asla** kapatılmaz:
  engellenen kullanıcı kendi kilidini açabilmeli.
- **Kapıyı yalnızca net bir "hayır" kapatır.** Kurum kaydı okunamazsa,
  ArvoOS'a ulaşılamazsa ya da lisans hiç bildirilmemişse kimse engellenmez
  (`lib/license-decision.ts`). Geçici bir arıza kullanıcıları dışarıda
  bırakmamalı. İç ekip (`system_admin`, `founder`) hiçbir koşulda engellenmez.
- **Okuma kurumla sınırlıdır.** Gözetim rolleri (`controller`,
  `academic_manager`, `expert`) yalnızca KENDİ kurumunun verisini görür;
  kurumlar arası görüş yalnızca iç ekipte (`system_admin`, `founder`).
  Kural tek yerde: `public.gozetim_kapsami(kurum, roller)`. Yeni bir okuma
  politikasında çıplak `has_role(...)` yazmayın — 20260924100028'e kadar
  öyleydi ve A kurumunun Kontrolörü B kurumunun tezini, dosyasını ve asistan
  kaydını okuyabiliyordu. **NULL kurum asla eşleşmez:** bireysel abonenin
  `organization_id`'si NULL, iki NULL'ı eşit saymak bütün bireysel aboneleri
  birbirine açar.
- **`ADMIN_ROLES` yalnızca `system_admin` ve `founder`.** `academic_manager`,
  `controller`, `expert` ve `employee` abonelik kapısından geçer; personel
  akışlarına kapı eklerken bunu hesaba katın.
- **`lib/auth-guards.ts` bilerek `"use server"` DEĞİL.** "use server"
  dosyasındaki her export dışarıdan çağrılabilir bir uç noktaya dönüşür.
  Yardımcılar ve tipler böyle dosyalarda durmaz.
- **RLS asıl güvenlik katmanıdır.** Sunucudaki rol kontrolü yetkisiz isteğin
  sessizce "başarılı" görünmesini engeller ve kullanıcıya anlaşılır mesaj
  verir; RLS'in yerini tutmaz.
- **Paylaşım belirteci veritabanında ham tutulmaz.** Yalnızca SHA-256 özeti
  yazılır, belirtecin kendisi bir kez gösterilir (`lib/share-token.ts`).

- **E-posta gönderimi akışı düşürmez.** `RESEND_API_KEY` yoksa gönderim
  sessizce atlanır; davet ve şifre sıfırlama istekleri çalışmaya devam eder
  (hesabın varlığını sızdırmamak için de gerekli).
