/*
  VERIFIED SOURCES FAZ 1C (15.12.2026): zorunlu PDF'li akademik arama.

  Dört parça, hepsi 20261215091025'in (B32 hüküm sütunları) üstüne:

  1. KULLANICIYA ÖZEL GEÇİCİ PDF KÜTÜPHANESİ (gecici_pdfler + gecici-pdf
     kovası). kaynak_pdfleri ÇALIŞMAYA bağlı (project_id zorunlu, RLS
     çalışmanın klasöründen); çalışma seçilmeden yapılan aramada PDF'i
     önizletmek için o tabloyu gevşetmek, çalışma yetki modelini bozmak
     demekti. Ayrı tablo:
       - Satırı YALNIZCA sunucu (service_role) yazar; authenticated'a
         INSERT/UPDATE/DELETE hiç verilmez. Hüküm istemciden gelemez (C23).
       - Okuma yalnızca sahibine (kullanici = auth.uid()), yalnızca hazır
         ve süresi dolmamış satır. Gözetim rolü / kurum yöneticisi
         politikası BİLEREK yok (C15, C16).
       - Dosya gecici-pdf kovasında; kovada authenticated için hiçbir
         storage politikası yok (mevcut politikaların hepsi bucket_id =
         'project-files' koşullu). Baytlar yalnızca sunucunun yetkilendirdiği
         uç noktadan (app/api/gecici-pdf/[id]) akar.
       - 24 saat (son_kullanma). Temizlik: app/api/cron/gecici-pdf-temizle.
         Yol satır kimliğinden türetilir ve satır DOSYADAN ÖNCE ayrılır
         (hazir = false): her nesnenin bir satırı vardır, yarım kalan
         işlem sahipsiz dosya bırakmaz (C18). Temizlik önce nesneyi,
         sonra satırı siler.
       - Tutarlılık kısıtları NULL'a karşı coalesce ile: CHECK, ifadesi
         NULL olan satırı GEÇİRİR. 20261215091025'teki
         kaynak_pdfleri_dogrulandi_tam_check bu yüzden lisans_karari NULL
         iken "dogrulandi" hükmünü kabul ediyordu (aşağıda 3. parça).

  2. DOI'SİZ YAYIN (B11 entegrasyonu, C19/C20). literature_sources'a
     openalex_id (yalnızca "W" + rakam). DOI'siz yayının kaynak kaydı
     artık hangi OpenAlex eserine ait olduğunu taşır; atıf ve kaynakça
     PDF akışı (kaynakPdfleriniBul) onu kullanır. DOI sütunu (doi_or_url)
     uydurulmaz: DOI'siz kaynak DOI varmış gibi görünmez.

  3. HÜKÜM GÜVENLİĞİ (C24, C31).
     a. dogrulandi_tam kısıtı NULL'a dayanıklı yeniden kurulur.
     b. Hüküm düşürme tetikleyicisi künye METNİNİ de sayar; kaynak bağı
        (kaynak_id) başka bir kaynağa geçerse hüküm, bağlanan kaynağın
        DOI'si ya da OpenAlex kimliği hükmün yayın kimliğiyle aynı
        değilse düşer. İlk bağlama (NULL → kaynak) aynı kuralla: doğru
        yayına bağlamak hükmü korur, başka yayına bağlamak düşürür.
     c. kaynak_pdf_hukmu_yaz (service_role): GECİKMİŞ HÜKÜM YARIŞI.
        PDF doğrulanıp depoya yazıldıktan sonra kullanıcı dosyayı aynı
        yolda silip yeniden yükleyebilir (project-files'ta UPDATE
        politikası yok ama sil + yükle var). Sunucunun gecikmiş hüküm
        yazımı eski hükmü YENİ dosyaya bağlamasın diye yazma, sunucunun
        kendi yüklediği nesnenin kimliğine (upload yanıtındaki id) ve
        boyutuna bağlanır; nesne satırı FOR SHARE ile kilitlenir (aynı
        anda silinemez). Sıfır satır etkilenirse false döner; çağıran
        bunu başarı saymaz.

  4. Geri alma ve hosted notları: ~/kanit/arvolab-verified-sources/faz-1c/MIGRATION-1C.md

  İDEMPOTENT: if not exists, create or replace, drop ... if exists,
  on conflict do nothing. Eski satırlara UPDATE yok (B40).
*/

/* ---------- 2. literature_sources.openalex_id ---------- */
alter table public.literature_sources add column if not exists openalex_id text;
alter table public.literature_sources drop constraint if exists literature_sources_openalex_id_check;
alter table public.literature_sources add constraint literature_sources_openalex_id_check
  check (openalex_id is null or openalex_id ~ '^W[0-9]{1,12}$');

/* ---------- 3a. NULL'a dayanıklı "dogrulandi" kısıtı ---------- */
alter table public.kaynak_pdfleri drop constraint if exists kaynak_pdfleri_dogrulandi_tam_check;
alter table public.kaynak_pdfleri add constraint kaynak_pdfleri_dogrulandi_tam_check check (
  dogrulama_sinifi is distinct from 'dogrulandi'
  or coalesce(
       durum = 'indirildi' and depo_yolu is not null and pdf_sha256 is not null and yayin_kimligi is not null
       and lisans_karari = 'uygun' and yayin_surumu is not null and motor_surumu is not null
       and dogrulandi_at is not null and dogrulama_kanit is not null,
     false)
);

/* ---------- 3b. Hüküm düşürme: künye metni ve kaynak bağı ---------- */
/* Eski adımın yardımcı fonksiyonu varsa kaldırılır (yalnızca bu migration'ın ilk taslağında vardı). */
drop function if exists public.kaynak_pdf_kaynagi_uyuyor(uuid, text);

create or replace function public.kaynak_pdf_hukmu_dusur()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_dusur boolean := false;
begin
  -- Aynı komutta YENİ bir hüküm yazılıyorsa (yalnızca service_role yazabilir) o geçerli kalır.
  if new.dogrulandi_at is distinct from old.dogrulandi_at then
    return new;
  end if;
  if (new.depo_yolu, new.durum, new.project_id, new.kunye_anahtari, new.doi, new.kunye)
     is distinct from (old.depo_yolu, old.durum, old.project_id, old.kunye_anahtari, old.doi, old.kunye) then
    v_dusur := true;
  /* Kaynak bağı: başka yayının kaynağına bağlanan PDF'in hükmü düşer. Bağı
     kaldırmak (NULL) dosyayı da yayını da değiştirmez; hüküm kalır. */
  elsif new.kaynak_id is distinct from old.kaynak_id and new.kaynak_id is not null
        and old.dogrulama_sinifi is not null
        /* Bağlanan kaynak hükmün yayınına mı ait? Kaynak okunamıyorsa HAYIR (güvenli yön).
           Ayrı bir fonksiyon değil: tetikleyici çağıranın yetkisiyle çalışır,
           yardımcıyı authenticated'a açmak gereksiz bir uç nokta olurdu. */
        and not coalesce((
          select case
            when old.yayin_kimligi like 'doi:%' then
              lower(regexp_replace(coalesce(s.doi_or_url, ''), '^https?://(dx\.)?doi\.org/', '', 'i')) = substr(old.yayin_kimligi, 5)
            when old.yayin_kimligi like 'openalex:%' then s.openalex_id = substr(old.yayin_kimligi, 10)
            else false
          end
          from public.literature_sources s
          where s.id = new.kaynak_id
        ), false) then
    v_dusur := true;
  end if;
  if v_dusur then
    new.dogrulama_sinifi := null;
    new.dogrulama_kanit := null;
    new.pdf_sha256 := null;
    new.yayin_kimligi := null;
    new.lisans := null;
    new.lisans_karari := null;
    new.yayin_surumu := null;
    new.motor_surumu := null;
    new.dogrulandi_at := null;
  end if;
  return new;
end;
$$;

revoke all on function public.kaynak_pdf_hukmu_dusur() from public, anon, authenticated;

/* ---------- 3c. Koşullu hüküm yazımı (gecikmiş yazma yarışı) ---------- */
create or replace function public.kaynak_pdf_hukmu_yaz(
  p_id uuid,
  p_project uuid,
  p_kunye_anahtari text,
  p_durum text,
  p_depo_yolu text,
  p_nesne_id uuid,
  p_boyut bigint,
  p_hukum jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nesne uuid;
  v_boyut bigint;
  v_sayi integer;
begin
  if p_hukum is null or jsonb_typeof(p_hukum) <> 'object' then
    return false;
  end if;
  if p_depo_yolu is not null then
    /* Dosyalı hüküm: depodaki nesne HÂLÂ sunucunun yüklediği nesne mi?
       FOR SHARE: bu işlem bitene kadar nesne silinemez/değiştirilemez. */
    select o.id, nullif(o.metadata ->> 'size', '')::bigint
      into v_nesne, v_boyut
      from storage.objects o
     where o.bucket_id = 'project-files' and o.name = p_depo_yolu
       for share;
    if v_nesne is null or p_nesne_id is null or v_nesne <> p_nesne_id
       or p_boyut is null or v_boyut is distinct from p_boyut then
      return false;
    end if;
  elsif p_hukum ->> 'dogrulama_sinifi' = 'dogrulandi' then
    return false;
  end if;

  update public.kaynak_pdfleri k
     set dogrulama_sinifi = p_hukum ->> 'dogrulama_sinifi',
         dogrulama_kanit = p_hukum -> 'dogrulama_kanit',
         pdf_sha256 = p_hukum ->> 'pdf_sha256',
         yayin_kimligi = p_hukum ->> 'yayin_kimligi',
         lisans = p_hukum ->> 'lisans',
         lisans_karari = p_hukum ->> 'lisans_karari',
         yayin_surumu = p_hukum ->> 'yayin_surumu',
         motor_surumu = p_hukum ->> 'motor_surumu',
         dogrulandi_at = (p_hukum ->> 'dogrulandi_at')::timestamptz
   where k.id = p_id
     and k.project_id = p_project
     and k.kunye_anahtari = p_kunye_anahtari
     and k.durum = p_durum
     and k.depo_yolu is not distinct from p_depo_yolu;
  get diagnostics v_sayi = row_count;
  return v_sayi = 1;
end;
$$;

revoke all on function public.kaynak_pdf_hukmu_yaz(uuid, uuid, text, text, text, uuid, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.kaynak_pdf_hukmu_yaz(uuid, uuid, text, text, text, uuid, bigint, jsonb) to service_role;

/* ---------- 1. Geçici PDF kütüphanesi ---------- */
create table if not exists public.gecici_pdfler (
  id uuid primary key default gen_random_uuid(),
  kullanici uuid not null references auth.users(id) on delete cascade,
  yayin_kimligi text not null,
  doi text,
  openalex_id text,
  depo_yolu text not null unique,
  pdf_sha256 text,
  boyut bigint,
  sayfa_sayisi integer,
  dogrulama_kanit jsonb,
  lisans jsonb,
  lisans_sinifi text,
  yayin_surumu text,
  motor_surumu text,
  kunye jsonb,
  hazir boolean not null default false,
  olusturuldu timestamptz not null default now(),
  son_kullanma timestamptz not null default (now() + interval '24 hours')
);

alter table public.gecici_pdfler drop constraint if exists gecici_pdfler_bicim_check;
alter table public.gecici_pdfler add constraint gecici_pdfler_bicim_check check (coalesce(
  char_length(yayin_kimligi) <= 400
  and yayin_kimligi ~ '^(doi:10\.[^[:space:]]+|openalex:W[0-9]{1,12})$'
  and (doi is null or (char_length(doi) <= 300 and yayin_kimligi = 'doi:' || doi))
  and (openalex_id is null or openalex_id ~ '^W[0-9]{1,12}$')
  and (doi is not null or yayin_kimligi = 'openalex:' || openalex_id)
  -- Yol satırdan türer: kullanıcı/satır.pdf. Başka bir kullanıcının ya da satırın dosyasını gösteremez.
  and depo_yolu = kullanici::text || '/' || id::text || '.pdf'
  and (pdf_sha256 is null or pdf_sha256 ~ '^[0-9a-f]{64}$')
  and (dogrulama_kanit is null or pg_column_size(dogrulama_kanit) <= 65536)
  and (kunye is null or pg_column_size(kunye) <= 16384)
  and (lisans is null or pg_column_size(lisans) <= 4096)
  and son_kullanma > olusturuldu
  and son_kullanma <= olusturuldu + interval '24 hours',
  false));

/* Hazır satır TAM hükümdür; eksik alanla (NULL dahil) hazır olamaz. Lisans
   bildirimi yükümlülüğü varsa (CC BY/SA/ND) lisans adı VE kanonik adres
   zorunlu: bildirimi kurulamayan PDF doğrulanmış dağıtım sonucu olamaz (C32). */
alter table public.gecici_pdfler drop constraint if exists gecici_pdfler_hazir_tam_check;
alter table public.gecici_pdfler add constraint gecici_pdfler_hazir_tam_check check (
  not hazir
  or coalesce(
       pdf_sha256 is not null
       and boyut between 5 and 20971520
       and sayfa_sayisi between 1 and 1500
       and dogrulama_kanit is not null
       and dogrulama_kanit ->> 'sinif' = 'dogrulandi'
       and lisans_sinifi in ('cc0', 'kamu_mali', 'cc_by', 'cc_by_sa', 'cc_by_nd')
       and lisans is not null
       and char_length(lisans ->> 'lisansAdi') between 1 and 80
       and (lisans ->> 'lisansBildirimi' = 'false' or char_length(lisans ->> 'kanonikAdres') > 0)
       and yayin_surumu in ('publishedVersion', 'acceptedVersion', 'submittedVersion')
       and motor_surumu is not null
       and kunye is not null,
     false)
);

create index if not exists gecici_pdfler_kullanici_yayin on public.gecici_pdfler (kullanici, yayin_kimligi);
create index if not exists gecici_pdfler_son_kullanma on public.gecici_pdfler (son_kullanma);

alter table public.gecici_pdfler enable row level security;

drop policy if exists gecici_pdfler_sahibi_okur on public.gecici_pdfler;
create policy gecici_pdfler_sahibi_okur on public.gecici_pdfler
  for select to authenticated
  using (kullanici = (select auth.uid()) and hazir and son_kullanma > now());

revoke all on public.gecici_pdfler from public, anon, authenticated;
grant select on public.gecici_pdfler to authenticated;
grant all on public.gecici_pdfler to service_role;

/* Özel kova; authenticated için politika YOK (yalnızca service_role). */
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('gecici-pdf', 'gecici-pdf', false, 20971520, array['application/pdf'])
on conflict (id) do nothing;

notify pgrst, 'reload schema';
