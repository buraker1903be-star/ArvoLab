// VERIFIED SOURCES FAZ 1C (migration 20261215102844; kabul C15, C16, C17,
// C18, C20, C23, C24, C31, C32 ve hüküm kısıtının NULL açığı).
//
// Geçici PDF kütüphanesini YALNIZCA sunucu yazar; sahibi dışında kimse
// (kurum kontrolörü dahil) okuyamaz. kaynak_pdfleri hükmü, sunucunun
// kendi yüklediği depo nesnesine bağlanmadan yazılamaz.
import { before, test } from "node:test";
import assert from "node:assert/strict";
import { islem, reddedilir, rol, veritabani } from "./ortam.mjs";

const OGRENCI = "00000000-0000-4000-8000-000000000c01";
const BASKA = "00000000-0000-4000-8000-000000000c02";
const KONTROLOR_A = "00000000-0000-4000-8000-000000000c03";
const YONETICI_A = "00000000-0000-4000-8000-000000000c05";
const KURUM = "00000000-0000-4000-8000-000000000cb1";
const TEZ = "00000000-0000-4000-8000-000000000cc1";
const SATIR = "00000000-0000-4000-8000-000000000cd1";
const YOL = `${TEZ}/kaynak-pdf/oto-kaya.pdf`;
const SHA = "b".repeat(64);
const BILDIRIM = { lisansAdi: "CC BY 4.0", kanonikAdres: "https://creativecommons.org/licenses/by/4.0/", atif: true, lisansBildirimi: true, degistirmeden: false, ayniLisanslaUyarlama: false, gerekliYuzeyler: ["goruntuleyici", "zip", "kaynak_karti"] };

let db;
before(async () => {
  db = await veritabani();
});

async function tohum() {
  await rol(db, "postgres");
  await db.exec(`
    insert into public.organizations (id, name) values ('${KURUM}', 'Kurum A');
    insert into auth.users (id, email) values ('${OGRENCI}', 'o@x.co'), ('${BASKA}', 'b@x.co'), ('${KONTROLOR_A}', 'k@x.co'), ('${YONETICI_A}', 'y@x.co');
    update public.profiles set organization_id = '${KURUM}' where id in ('${OGRENCI}', '${BASKA}');
    update public.profiles set organization_id = '${KURUM}', role = 'controller' where id = '${KONTROLOR_A}';
    update public.profiles set organization_id = '${KURUM}', role = 'academic_manager' where id = '${YONETICI_A}';
    insert into public.academic_projects (id, owner_id, organization_id, title, project_type) values
      ('${TEZ}', '${OGRENCI}', '${KURUM}', 'Tez', 'thesis');
  `);
}

/** Sunucunun geçici PDF yazımı: önce satır (hazir=false), dosyadan sonra hazir=true. */
async function geciciPdf({ kullanici = OGRENCI, id = SATIR, son = "now() + interval '24 hours'", hazir = true, ek = {} } = {}) {
  await rol(db, "service_role");
  await db.query(
    `insert into public.gecici_pdfler (id, kullanici, yayin_kimligi, doi, depo_yolu, son_kullanma) values ($1, $2, 'doi:10.5555/kaya.2020', '10.5555/kaya.2020', $3, ${son})`,
    [id, kullanici, `${kullanici}/${id}.pdf`],
  );
  if (!hazir) return id;
  const v = {
    pdf_sha256: SHA, boyut: 1000, sayfa_sayisi: 12, dogrulama_kanit: { sinif: "dogrulandi" }, lisans: BILDIRIM,
    lisans_sinifi: "cc_by", yayin_surumu: "publishedVersion", motor_surumu: "1c", kunye: { baslik: "Kaya" }, ...ek,
  };
  await db.query(
    `update public.gecici_pdfler set pdf_sha256 = $2, boyut = $3, sayfa_sayisi = $4, dogrulama_kanit = $5, lisans = $6,
       lisans_sinifi = $7, yayin_surumu = $8, motor_surumu = $9, kunye = $10, hazir = true where id = $1`,
    [id, v.pdf_sha256, v.boyut, v.sayfa_sayisi, v.dogrulama_kanit && JSON.stringify(v.dogrulama_kanit), v.lisans && JSON.stringify(v.lisans), v.lisans_sinifi, v.yayin_surumu, v.motor_surumu, v.kunye && JSON.stringify(v.kunye)],
  );
  return id;
}

const gorunur = async (kim, id = SATIR) => {
  await rol(db, "authenticated", kim);
  return (await db.query(`select id from public.gecici_pdfler where id = $1`, [id])).rows.length === 1;
};

test("C15/C16: geçici PDF yalnızca sahibine görünür; başka öğrenci, kontrolör ve akademik yönetici göremez", () =>
  islem(db, async () => {
    await tohum();
    await geciciPdf();
    assert.equal(await gorunur(OGRENCI), true);
    for (const kim of [BASKA, KONTROLOR_A, YONETICI_A]) assert.equal(await gorunur(kim), false, kim);
    await rol(db, "anon");
    await reddedilir(db, `select id from public.gecici_pdfler`, [], /permission denied/);
  }));

test("C17: süresi dolan ve hazır olmayan satır sahibine de görünmez; süre 24 saati aşamaz", () =>
  islem(db, async () => {
    await tohum();
    await geciciPdf({ id: "00000000-0000-4000-8000-000000000cd2", hazir: false });
    assert.equal(await gorunur(OGRENCI, "00000000-0000-4000-8000-000000000cd2"), false);
    await geciciPdf({ id: "00000000-0000-4000-8000-000000000cd3", son: "now() + interval '1 second'" });
    await rol(db, "postgres");
    await db.query(`update public.gecici_pdfler set olusturuldu = now() - interval '2 days', son_kullanma = now() - interval '1 day' where id = '00000000-0000-4000-8000-000000000cd3'`);
    assert.equal(await gorunur(OGRENCI, "00000000-0000-4000-8000-000000000cd3"), false);
    await rol(db, "service_role");
    await reddedilir(db, `insert into public.gecici_pdfler (kullanici, yayin_kimligi, doi, depo_yolu, son_kullanma) values ($1, 'doi:10.1/x', '10.1/x', 'x', now() + interval '25 hours')`, [OGRENCI], /check constraint/);
  }));

test("C23: kullanıcı geçici PDF satırı ya da hükmü yazamaz, kovaya dosya koyamaz/okuyamaz", () =>
  islem(db, async () => {
    await tohum();
    await geciciPdf();
    await rol(db, "authenticated", OGRENCI);
    await reddedilir(db, `insert into public.gecici_pdfler (kullanici, yayin_kimligi, depo_yolu) values ($1, 'doi:10.1/x', 'x')`, [OGRENCI], /permission denied/);
    await reddedilir(db, `update public.gecici_pdfler set hazir = true, son_kullanma = now() + interval '20 hours' where id = $1`, [SATIR], /permission denied/);
    await reddedilir(db, `delete from public.gecici_pdfler where id = $1`, [SATIR], /permission denied/);
    // Kovada authenticated için politika yok: ekleme RLS'ten döner, okuma boş.
    await reddedilir(db, `insert into storage.objects (bucket_id, name, owner) values ('gecici-pdf', $1, $2)`, [`${OGRENCI}/sahte.pdf`, OGRENCI], /row-level security/);
    await rol(db, "service_role");
    await db.query(`insert into storage.objects (bucket_id, name) values ('gecici-pdf', $1)`, [`${OGRENCI}/${SATIR}.pdf`]);
    await rol(db, "authenticated", OGRENCI);
    assert.equal((await db.query(`select id from storage.objects where bucket_id = 'gecici-pdf'`)).rows.length, 0);
  }));

test("C32 ve NULL açığı: hazır satır eksik/NULL alanla, NC lisansla ya da kanonik adressiz CC BY bildirimiyle yazılamaz", () =>
  islem(db, async () => {
    await tohum();
    const durumlar = [
      { pdf_sha256: null }, { boyut: null }, { sayfa_sayisi: null }, { sayfa_sayisi: 0 }, { dogrulama_kanit: null },
      { dogrulama_kanit: { sinif: "kimlik_dogrulanamadi" } }, { lisans: null }, { lisans_sinifi: null }, { lisans_sinifi: "cc_by_nc" },
      { lisans: { ...BILDIRIM, kanonikAdres: null } }, { lisans: { ...BILDIRIM, lisansAdi: null } }, { yayin_surumu: null }, { motor_surumu: null }, { kunye: null },
    ];
    let i = 10;
    for (const ek of durumlar) {
      const id = `00000000-0000-4000-8000-000000000e${String(i++).padStart(2, "0")}`;
      await db.exec("savepoint deneme");
      await assert.rejects(geciciPdf({ id, ek }), /check constraint/, JSON.stringify(ek));
      await db.exec("rollback to savepoint deneme");
    }
    // CC0'da bildirim yükümlülüğü yok: kanonik adres zorunlu değil.
    await geciciPdf({ id: "00000000-0000-4000-8000-000000000e99", ek: { lisans_sinifi: "cc0", lisans: { ...BILDIRIM, lisansAdi: "CC0", kanonikAdres: null, lisansBildirimi: false } } });
    // Yol satırdan türer: başka kullanıcının klasörünü gösteremez.
    await rol(db, "service_role");
    await reddedilir(db, `insert into public.gecici_pdfler (id, kullanici, yayin_kimligi, doi, depo_yolu) values ($1, $2, 'doi:10.1/x', '10.1/x', $3)`, ["00000000-0000-4000-8000-000000000e98", OGRENCI, `${BASKA}/00000000-0000-4000-8000-000000000e98.pdf`], /check constraint/);
    // DOI'siz satır: yayın kimliği OpenAlex kimliğiyle aynı olmalı.
    await reddedilir(db, `insert into public.gecici_pdfler (id, kullanici, yayin_kimligi, openalex_id, depo_yolu) values ($1, $2, 'openalex:W1', 'W2', $3)`, ["00000000-0000-4000-8000-000000000e97", OGRENCI, `${OGRENCI}/00000000-0000-4000-8000-000000000e97.pdf`], /check constraint/);
  }));

/* ---------- kaynak_pdfleri: kısıt, düşürme ve koşullu yazma ---------- */

async function pdfSatiri() {
  await rol(db, "service_role");
  const { rows: nesne } = await db.query(`insert into storage.objects (bucket_id, name, owner, metadata) values ('project-files', $1, $2, '{"size": 4096}') returning id`, [YOL, OGRENCI]);
  await rol(db, "authenticated", OGRENCI);
  const { rows } = await db.query(
    `insert into public.kaynak_pdfleri (project_id, olusturan, kunye_anahtari, kunye, doi, durum, depo_yolu, baslik_eslesti)
     values ($1, $2, 'kaya 2020', 'Kaya (2020). Başlık.', '10.5555/kaya.2020', 'indirildi', $3, true) returning id`,
    [TEZ, OGRENCI, YOL],
  );
  return { id: rows[0].id, nesne: nesne[0].id };
}

const HUKUM = {
  dogrulama_sinifi: "dogrulandi", dogrulama_kanit: { surum: 1 }, pdf_sha256: SHA, yayin_kimligi: "doi:10.5555/kaya.2020",
  lisans: "cc-by", lisans_karari: "uygun", yayin_surumu: "publishedVersion", motor_surumu: "1c", dogrulandi_at: new Date().toISOString(),
};
const yaz = async (id, nesne, boyut = 4096, yol = YOL) => {
  await rol(db, "service_role");
  const { rows } = await db.query(`select public.kaynak_pdf_hukmu_yaz($1, $2, 'kaya 2020', 'indirildi', $3, $4, $5, $6) as sonuc`, [id, TEZ, yol, nesne, boyut, JSON.stringify(HUKUM)]);
  return rows[0].sonuc;
};
const sinif = async (id) => {
  await rol(db, "postgres");
  return (await db.query(`select dogrulama_sinifi from public.kaynak_pdfleri where id = $1`, [id])).rows[0]?.dogrulama_sinifi ?? null;
};

test("C31: gecikmiş hüküm, kullanıcı dosyayı aynı yolda sil + yeniden yükle yaptıysa yazılmaz (sıfır satır = false)", () =>
  islem(db, async () => {
    await tohum();
    const { id, nesne } = await pdfSatiri();
    // Kullanıcı sunucunun dosyasını siler, aynı ada kendi dosyasını koyar.
    await rol(db, "postgres");
    await db.query(`delete from storage.objects where id = $1`, [nesne]);
    await db.query(`insert into storage.objects (bucket_id, name, owner, metadata) values ('project-files', $1, $2, '{"size": 4096}')`, [YOL, OGRENCI]);
    assert.equal(await yaz(id, nesne), false, "eski nesne kimliğiyle hüküm yazılmamalı");
    assert.equal(await sinif(id), null);
  }));

test("C31: nesne yoksa, boyut tutmuyorsa ya da satır değişmişse hüküm yazılmaz; doğru nesnede bir kez yazılır", () =>
  islem(db, async () => {
    await tohum();
    const { id, nesne } = await pdfSatiri();
    assert.equal(await yaz(id, nesne, 9999), false, "boyut farklı");
    assert.equal(await yaz(id, "00000000-0000-4000-8000-0000000000aa"), false, "başka nesne");
    assert.equal(await yaz(id, nesne, 4096, `${TEZ}/kaynak-pdf/baska.pdf`), false, "yol farklı");
    assert.equal(await sinif(id), null);
    assert.equal(await yaz(id, nesne), true);
    assert.equal(await sinif(id), "dogrulandi");
    // Dosyasız "dogrulandi" hükmü fonksiyondan da geçemez.
    await rol(db, "service_role");
    const { rows } = await db.query(`select public.kaynak_pdf_hukmu_yaz($1, $2, 'kaya 2020', 'indirildi', null, null, null, $3) as sonuc`, [id, TEZ, JSON.stringify(HUKUM)]);
    assert.equal(rows[0].sonuc, false);
  }));

test("C23: kaynak_pdf_hukmu_yaz yalnızca service_role'e açık", () =>
  islem(db, async () => {
    await tohum();
    const { id, nesne } = await pdfSatiri();
    for (const r of ["authenticated", "anon"]) {
      await rol(db, r, r === "authenticated" ? OGRENCI : undefined);
      await reddedilir(db, `select public.kaynak_pdf_hukmu_yaz($1, $2, 'kaya 2020', 'indirildi', $3, $4, 4096, $5)`, [id, TEZ, YOL, nesne, JSON.stringify(HUKUM)], /permission denied/);
    }
  }));

test("NULL açığı kapandı: lisans_karari NULL iken 'dogrulandi' hükmü kısıttan geçemez", () =>
  islem(db, async () => {
    await tohum();
    const { id } = await pdfSatiri();
    await rol(db, "service_role");
    await reddedilir(
      db,
      `update public.kaynak_pdfleri set dogrulama_sinifi = 'dogrulandi', dogrulama_kanit = '{}', pdf_sha256 = $2, yayin_kimligi = 'doi:10.5555/kaya.2020',
         lisans_karari = null, yayin_surumu = 'publishedVersion', motor_surumu = '1c', dogrulandi_at = now() where id = $1`,
      [id, SHA],
      /check constraint/,
    );
  }));

test("C24: künye metni değişince ya da PDF başka yayının kaynağına bağlanınca hüküm düşer; doğru yayına (DOI ya da OpenAlex) bağ korur", () =>
  islem(db, async () => {
    await tohum();
    const { id, nesne } = await pdfSatiri();
    assert.equal(await yaz(id, nesne), true);
    await rol(db, "postgres");
    const { rows: k } = await db.query(
      `insert into public.literature_sources (owner_id, project_id, title, source_type, doi_or_url) values
         ($1, $2, 'Doğru', 'article', 'https://doi.org/10.5555/kaya.2020'),
         ($1, $2, 'Başka', 'article', 'https://doi.org/10.5555/kaya.2020.supp') returning id`,
      [OGRENCI, TEZ],
    );
    await rol(db, "authenticated", OGRENCI);
    await db.query(`update public.kaynak_pdfleri set kaynak_id = $2 where id = $1`, [id, k[0].id]);
    assert.equal(await sinif(id), "dogrulandi", "aynı DOI'li kaynağa bağ");
    await rol(db, "authenticated", OGRENCI);
    await db.query(`update public.kaynak_pdfleri set kaynak_id = $2 where id = $1`, [id, k[1].id]);
    assert.equal(await sinif(id), null, "başka yayının kaynağına bağ");

    // Künye metni değişimi.
    await rol(db, "postgres");
    await db.query(`update public.kaynak_pdfleri set kaynak_id = null where id = $1`, [id]);
    assert.equal(await yaz(id, nesne), true);
    await rol(db, "authenticated", OGRENCI);
    await db.query(`update public.kaynak_pdfleri set kunye = 'Kaya (2020). Başka başlık.' where id = $1`, [id]);
    assert.equal(await sinif(id), null, "künye metni");
  }));

test("C20: literature_sources.openalex_id yalnızca W+rakam; DOI'siz yayının hükmü OpenAlex kimliğiyle bağlanır", () =>
  islem(db, async () => {
    await tohum();
    await rol(db, "authenticated", OGRENCI);
    await reddedilir(db, `insert into public.literature_sources (owner_id, title, source_type, openalex_id) values ($1, 'x', 'article', 'https://openalex.org/W1')`, [OGRENCI], /check constraint/);
    const { rows: k } = await db.query(`insert into public.literature_sources (owner_id, project_id, title, source_type, openalex_id) values ($1, $2, 'DOI''siz', 'article', 'W123') returning id`, [OGRENCI, TEZ]);
    const { id, nesne } = await pdfSatiri();
    await rol(db, "service_role");
    await db.query(`select public.kaynak_pdf_hukmu_yaz($1, $2, 'kaya 2020', 'indirildi', $3, $4, 4096, $5)`, [id, TEZ, YOL, nesne, JSON.stringify({ ...HUKUM, yayin_kimligi: "openalex:W123" })]);
    await rol(db, "authenticated", OGRENCI);
    await db.query(`update public.kaynak_pdfleri set kaynak_id = $2 where id = $1`, [id, k[0].id]);
    assert.equal(await sinif(id), "dogrulandi");
  }));
