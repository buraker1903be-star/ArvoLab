/*
  KAYNAK PDF DOĞRULAMA HÜKMÜ (Verified Sources, Faz 1B.1, 15.12.2026;
  kabul senaryoları B32, B38, B39, B40, B42).

  NEDEN: kaynak_pdfleri'nin UPDATE politikası çalışmaya yazabilen her
  kullanıcıya satırın BÜTÜN sütunlarını açıyordu. Öğrenci PostgREST'e
  doğrudan giderek kendi satırına durum = 'indirildi', baslik_eslesti =
  true yazabiliyordu (tests/db/kaynak-pdf-dogrulama-statusu.test.mjs, Faz
  1B'de "BİLİNEN AÇIK" diye sabitlenmişti). "Sistem doğruladı" ile
  "kullanıcı yazdı" ayırt edilemiyordu.

  ÇÖZÜM:
    1. Doğrulama hükmü AYRI sütunlarda. baslik_eslesti tek başına
       doğrulama kanıtı DEĞİLDİR (eski, kullanıcının da yazdığı alan;
       elle yükleme akışı onu kullanmaya devam ediyor).
    2. Sütun düzeyinde yetki: authenticated yalnızca eski sütunları
       ekleyip güncelleyebilir; hüküm sütunlarını YALNIZCA service_role
       (sunucu, app/actions/kaynak-pdf.ts → lib/pdf-dogrulama/hukum.ts)
       yazar. RLS politikaları değişmedi; satır kapsamı aynı.
    3. Tutarlılık kısıtı: "dogrulandi" hükmü dosya yolu, SHA-256, yayın
       kimliği, lisans kararı "uygun", motor sürümü ve zaman olmadan
       yazılamaz; yalnızca otomatik indirilen ('indirildi') dosyaya
       verilir.
    4. Hüküm düşer (B39): dosya yolu, durum, çalışma, künye anahtarı ya
       da DOI değişince (service_role aynı komutta YENİ hüküm yazmıyorsa;
       kaynak bağı kaynak_id hariç) ve Storage'da o yoldaki nesne
       silinince/yeniden yüklenince. project-files kovasında UPDATE politikası yok (üzerine
       yazma kapalı), ama sil + aynı ada yükle mümkün: içerik değişir, yol
       aynı kalır. Bu yüzden storage.objects tetikleyicisi de var.
    5. Eski satırlar (B40): yeni sütunlar NULL başlar; hiçbir eski PDF
       "doğrulandı" sayılmaz. Toplu güncelleme YOK.

  İDEMPOTENT: add column if not exists, create or replace (fonksiyon ve
  tetikleyici), drop constraint if exists; yetkiler her çalıştırmada aynı
  sonuca götürür.

  GERİ ALMA: ~/kanit/arvolab-verified-sources/faz-1b-1/MIGRATION-B32.md
  (tetikleyiciler ve fonksiyonlar düşürülür, tablo düzeyi yetki geri
  verilir, sütunlar düşürülür; durum/depo_yolu/dosyalar etkilenmez).
*/

alter table public.kaynak_pdfleri
  add column if not exists dogrulama_sinifi text,
  add column if not exists dogrulama_kanit jsonb,
  add column if not exists pdf_sha256 text,
  add column if not exists yayin_kimligi text,
  add column if not exists lisans text,
  add column if not exists lisans_karari text,
  add column if not exists yayin_surumu text,
  add column if not exists motor_surumu text,
  add column if not exists dogrulandi_at timestamptz;

alter table public.kaynak_pdfleri drop constraint if exists kaynak_pdfleri_dogrulama_sinifi_check;
alter table public.kaynak_pdfleri add constraint kaynak_pdfleri_dogrulama_sinifi_check check (
  dogrulama_sinifi is null or dogrulama_sinifi in (
    'dogrulandi', 'kimlik_eslesmedi', 'kimlik_dogrulanamadi', 'pdf_gecersiz', 'tam_metin_degil',
    'erisim_engeli', 'gecici_hata', 'islem_siniri', 'kullanim_hakki_dogrulanamadi', 'aday_yok'));

alter table public.kaynak_pdfleri drop constraint if exists kaynak_pdfleri_dogrulama_alanlari_check;
alter table public.kaynak_pdfleri add constraint kaynak_pdfleri_dogrulama_alanlari_check check (
  (pdf_sha256 is null or pdf_sha256 ~ '^[0-9a-f]{64}$')
  and (yayin_kimligi is null or char_length(yayin_kimligi) <= 400)
  and (lisans is null or char_length(lisans) <= 400)
  and (lisans_karari is null or lisans_karari in ('uygun', 'hukuki_inceleme', 'dogrulanamadi'))
  and (yayin_surumu is null or yayin_surumu in ('publishedVersion', 'acceptedVersion', 'submittedVersion'))
  and (motor_surumu is null or char_length(motor_surumu) <= 40)
  and (dogrulama_kanit is null or pg_column_size(dogrulama_kanit) <= 65536)
);

/* "dogrulandi" eksik kanıtla yazılamaz ve yalnızca sistemin indirdiği dosyaya verilir. */
alter table public.kaynak_pdfleri drop constraint if exists kaynak_pdfleri_dogrulandi_tam_check;
alter table public.kaynak_pdfleri add constraint kaynak_pdfleri_dogrulandi_tam_check check (
  dogrulama_sinifi is distinct from 'dogrulandi'
  or (durum = 'indirildi' and depo_yolu is not null and pdf_sha256 is not null and yayin_kimligi is not null
      and lisans_karari = 'uygun' and yayin_surumu is not null and motor_surumu is not null
      and dogrulandi_at is not null and dogrulama_kanit is not null)
);

/* ---------- Sütun düzeyinde yetki ----------
   Tablo düzeyindeki INSERT/UPDATE geri alınır (sütun düzeyindeki revoke,
   tablo düzeyi yetki varken etkisizdir), yalnızca eski sütunlar verilir.
   SELECT ve DELETE aynı kalır. */
revoke insert, update on public.kaynak_pdfleri from public, anon, authenticated;
grant insert (id, project_id, kunye_anahtari, kunye, doi, durum, depo_yolu, kaynak_adres, baslik_eslesti, bakildi, olusturan, kaynak_id)
  on public.kaynak_pdfleri to authenticated;
grant update (kunye, doi, durum, depo_yolu, kaynak_adres, baslik_eslesti, bakildi, kaynak_id)
  on public.kaynak_pdfleri to authenticated;
grant all on public.kaynak_pdfleri to service_role;

/* ---------- Hüküm düşürme: satır değişince ---------- */
create or replace function public.kaynak_pdf_hukmu_dusur()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  /* kaynak_id BİLEREK yok: Literatür kütüphanesine bağlamak (pdfKaynaginiBagla)
     doğrulamadan hemen sonra yapılır; dosyayı da yayın kimliğini de değiştirmez. */
  if (new.depo_yolu, new.durum, new.project_id, new.kunye_anahtari, new.doi)
     is distinct from (old.depo_yolu, old.durum, old.project_id, old.kunye_anahtari, old.doi)
     -- Aynı komutta YENİ bir hüküm yazılıyorsa (yalnızca service_role yazabilir) o geçerli kalır.
     and new.dogrulandi_at is not distinct from old.dogrulandi_at
  then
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

create or replace trigger kaynak_pdf_hukmu_dusur_trigger
  before update on public.kaynak_pdfleri
  for each row execute function public.kaynak_pdf_hukmu_dusur();

/* ---------- Hüküm düşürme: Storage'daki dosya değişince ----------
   SECURITY DEFINER: tetikleyici, nesneyi silen kullanıcının yetkisiyle
   değil fonksiyon sahibinin yetkisiyle hüküm sütunlarını boşaltır
   (authenticated bu sütunları yazamaz). Yalnızca NULL'a çeker; hiçbir
   koşulda hüküm ÜRETMEZ. Kullanıcıdan parametre almaz. */
create or replace function public.kaynak_pdf_nesne_degisti()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ad text := coalesce(new.name, old.name);
  v_kova text := coalesce(new.bucket_id, old.bucket_id);
begin
  if v_kova = 'project-files' and v_ad like '%/kaynak-pdf/%' then
    update public.kaynak_pdfleri
       set dogrulama_sinifi = null, dogrulama_kanit = null, pdf_sha256 = null, yayin_kimligi = null,
           lisans = null, lisans_karari = null, yayin_surumu = null, motor_surumu = null, dogrulandi_at = null
     where depo_yolu = v_ad and dogrulama_sinifi is not null;
  end if;
  return null;
end;
$$;

revoke all on function public.kaynak_pdf_nesne_degisti() from public, anon, authenticated;

/* DROP TRIGGER değil CREATE OR REPLACE: hosted Supabase'te storage.objects'in
   sahibi supabase_storage_admin; postgres'in TRIGGER yetkisi var (oluşturur,
   değiştirir) ama sahip olmadığı için DROP edemez (arvolab-test'te salt
   okunur katalog sorgusuyla doğrulandı, 15.12.2026). Yeniden çalıştırma da
   böylece hata vermez. */
create or replace trigger kaynak_pdf_nesne_silindi_trigger
  after delete on storage.objects
  for each row execute function public.kaynak_pdf_nesne_degisti();

create or replace trigger kaynak_pdf_nesne_yuklendi_trigger
  after insert or update on storage.objects
  for each row execute function public.kaynak_pdf_nesne_degisti();

notify pgrst, 'reload schema';
