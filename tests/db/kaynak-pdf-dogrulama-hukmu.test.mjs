// KAYNAK PDF DOĞRULAMA HÜKMÜ (Verified Sources, Faz 1B.1, 15.12.2026;
// migration 20261215091025; kabul senaryoları B32, B38, B39, B40, B42).
//
// Hüküm sütunlarını YALNIZCA service_role yazar; kullanıcı eski sütunları
// (durum, depo_yolu, baslik_eslesti…) yazmaya devam eder — elle yükleme
// ve kaynak bağı akışları bunlara dayanıyor — ama bunlar artık "sistem
// doğruladı" anlamına GELMEZ. Meşru akışlar da burada sınanır (AGENTS.md).
import { before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { islem, reddedilir, rol, veritabani } from "./ortam.mjs";

const OGRENCI = "00000000-0000-4000-8000-000000000b01";
const BASKA = "00000000-0000-4000-8000-000000000b02";
const KONTROLOR_B = "00000000-0000-4000-8000-000000000b03";
const KONTROLOR_A = "00000000-0000-4000-8000-000000000b04";
const KURUM = "00000000-0000-4000-8000-000000000bb1";
const BASKA_KURUM = "00000000-0000-4000-8000-000000000bb2";
const TEZ = "00000000-0000-4000-8000-000000000bc1";
const YOL = `${TEZ}/kaynak-pdf/oto-yilmaz.pdf`;
const SHA = "a".repeat(64);
const MIGRATION = fs.readFileSync(path.join(import.meta.dirname, "..", "..", "supabase", "migrations", "20261215091025_kaynak_pdf_dogrulama_hukmu.sql"), "utf8");

const HUKUM_SUTUNLARI = ["dogrulama_sinifi", "dogrulama_kanit", "pdf_sha256", "yayin_kimligi", "lisans", "lisans_karari", "yayin_surumu", "motor_surumu", "dogrulandi_at"];

let db;
before(async () => {
  db = await veritabani();
});

async function tohum() {
  await rol(db, "postgres");
  await db.exec(`
    insert into public.organizations (id, name) values ('${KURUM}', 'Kurum A'), ('${BASKA_KURUM}', 'Kurum B');
    insert into auth.users (id, email) values ('${OGRENCI}', 'o@x.co'), ('${BASKA}', 'b@x.co'), ('${KONTROLOR_B}', 'kb@x.co'), ('${KONTROLOR_A}', 'ka@x.co');
    update public.profiles set organization_id = '${KURUM}' where id = '${OGRENCI}';
    update public.profiles set organization_id = '${BASKA_KURUM}', role = 'controller' where id = '${KONTROLOR_B}';
    update public.profiles set organization_id = '${KURUM}', role = 'controller' where id = '${KONTROLOR_A}';
    insert into public.academic_projects (id, owner_id, organization_id, title, project_type) values
      ('${TEZ}', '${OGRENCI}', '${KURUM}', 'Tez', 'thesis');
  `);
}

/** Uygulamanın otomatik indirme akışı: kullanıcı satırı yazar, sunucu hükmü yazar. */
async function dogrulanmisSatir(anahtar = "yilmaz 2021", yol = YOL) {
  await rol(db, "postgres");
  await db.query(`insert into storage.objects (bucket_id, name, owner) values ('project-files', $1, $2)`, [yol, OGRENCI]);
  await rol(db, "authenticated", OGRENCI);
  const { rows } = await db.query(
    `insert into public.kaynak_pdfleri (project_id, olusturan, kunye_anahtari, kunye, doi, durum, depo_yolu, baslik_eslesti)
     values ($1, $2, $3, 'Yilmaz (2021). Supply chain resilience.', '10.1234/scr.2021.5', 'indirildi', $4, true) returning id`,
    [TEZ, OGRENCI, anahtar, yol],
  );
  await hukumYaz(rows[0].id, yol);
  return rows[0].id;
}

async function hukumYaz(id, yol, ek = {}) {
  await rol(db, "service_role");
  const v = { dogrulama_sinifi: "dogrulandi", pdf_sha256: SHA, yayin_kimligi: "doi:10.1234/scr.2021.5", lisans: "cc-by", lisans_karari: "uygun", yayin_surumu: "publishedVersion", motor_surumu: "1b.1", ...ek };
  const r = await db.query(
    `update public.kaynak_pdfleri set dogrulama_sinifi = $2, dogrulama_kanit = '{"surum":1}', pdf_sha256 = $3, yayin_kimligi = $4, lisans = $5,
       lisans_karari = $6, yayin_surumu = $7, motor_surumu = $8, dogrulandi_at = now()
     where id = $1 and project_id = $9 and durum = 'indirildi' and depo_yolu = $10 returning id`,
    [id, v.dogrulama_sinifi, v.pdf_sha256, v.yayin_kimligi, v.lisans, v.lisans_karari, v.yayin_surumu, v.motor_surumu, TEZ, yol],
  );
  return r.rows.length;
}

const hukum = async (id) => {
  await rol(db, "postgres");
  return (await db.query(`select ${HUKUM_SUTUNLARI.join(", ")} from public.kaynak_pdfleri where id = $1`, [id])).rows[0];
};
const bosMu = (h) => HUKUM_SUTUNLARI.every((s) => h[s] === null);

test("B32/B38 — kullanıcı hüküm sütunlarını PostgREST yoluyla YAZAMAZ (her sütun tek tek)", () =>
  islem(db, async () => {
    await tohum();
    const id = await dogrulanmisSatir();
    await rol(db, "authenticated", OGRENCI);
    for (const sutun of HUKUM_SUTUNLARI) {
      const deger = sutun === "dogrulama_kanit" ? `'{}'::jsonb` : sutun === "dogrulandi_at" ? "now()" : sutun === "pdf_sha256" ? `'${"b".repeat(64)}'` : sutun === "lisans_karari" ? "'uygun'" : sutun === "yayin_surumu" ? "'publishedVersion'" : sutun === "dogrulama_sinifi" ? "'dogrulandi'" : "'x'";
      await reddedilir(db, `update public.kaynak_pdfleri set ${sutun} = ${deger} where id = $1`, [id], /permission denied/);
    }
    // Ekleme sırasında da yazılamaz.
    await reddedilir(
      db,
      `insert into public.kaynak_pdfleri (project_id, olusturan, kunye_anahtari, kunye, durum, depo_yolu, dogrulama_sinifi) values ($1, $2, 'sahte', 'Sahte', 'indirildi', $3, 'dogrulandi')`,
      [TEZ, OGRENCI, `${TEZ}/kaynak-pdf/sahte.pdf`],
      /permission denied/,
    );
    await rol(db, "anon");
    await reddedilir(db, `update public.kaynak_pdfleri set dogrulama_sinifi = 'dogrulandi'`, [], /permission denied/);
  }));

test("B32 (eski açık kapandı) — kullanıcının yazdığı 'indirildi + baslik_eslesti = true' DOĞRULANMIŞ SAYILMAZ", () =>
  islem(db, async () => {
    await tohum();
    await rol(db, "authenticated", OGRENCI);
    const { rows } = await db.query(
      `insert into public.kaynak_pdfleri (project_id, olusturan, kunye_anahtari, kunye, durum, depo_yolu, baslik_eslesti) values ($1, $2, 'taklit', 'Taklit', 'indirildi', $3, true) returning id`,
      [TEZ, OGRENCI, `${TEZ}/kaynak-pdf/taklit.pdf`],
    );
    assert.ok(bosMu(await hukum(rows[0].id)), "hüküm sütunları boş kalmalı");
  }));

test("B32 — 'dogrulandi' eksik kanıtla ya da uygun olmayan lisansla service_role tarafından bile yazılamaz", () =>
  islem(db, async () => {
    await tohum();
    const id = await dogrulanmisSatir();
    for (const ek of [{ pdf_sha256: null }, { lisans_karari: "hukuki_inceleme" }, { lisans_karari: "dogrulanamadi" }, { yayin_kimligi: null }, { yayin_surumu: null }, { motor_surumu: null }]) {
      await rol(db, "service_role");
      await db.exec("savepoint s");
      await assert.rejects(hukumYaz(id, YOL, ek), /check constraint|violates/, JSON.stringify(ek));
      await db.exec("rollback to savepoint s");
    }
    // Biçim: SHA-256 küçük harf 64 hex.
    await rol(db, "service_role");
    await reddedilir(db, `update public.kaynak_pdfleri set pdf_sha256 = 'ABC' where id = $1`, [id], /check constraint/);
    // Elle yüklenen ('yuklendi') dosya sistem doğrulaması almaz.
    await rol(db, "postgres");
    await db.query(`update public.kaynak_pdfleri set durum = 'yuklendi' where id = $1`, [id]);
    await rol(db, "service_role");
    await reddedilir(db, `update public.kaynak_pdfleri set dogrulama_sinifi = 'dogrulandi', pdf_sha256 = $2, yayin_kimligi = 'doi:x', lisans_karari = 'uygun', yayin_surumu = 'publishedVersion', motor_surumu = '1b.1', dogrulandi_at = now(), dogrulama_kanit = '{}' where id = $1`, [id, SHA], /check constraint/);
    // Lisans reddi hükmü (dosyasız) yazılabilir: sınıf ayrı, SHA yok.
    await db.query(`update public.kaynak_pdfleri set durum = 'bulunamadi', depo_yolu = null where id = $1`, [id]);
    await db.query(`update public.kaynak_pdfleri set dogrulama_sinifi = 'kullanim_hakki_dogrulanamadi', lisans = 'cc-by-nc', lisans_karari = 'hukuki_inceleme', yayin_kimligi = 'doi:10.1234/scr.2021.5', motor_surumu = '1b.1', dogrulandi_at = now(), dogrulama_kanit = '{}' where id = $1`, [id]);
  }));

test("B38 — tetikleyici fonksiyonları doğrudan çağrılamaz; yalnızca NULL'a çeker", () =>
  islem(db, async () => {
    await tohum();
    for (const r of ["anon", "authenticated"]) {
      await rol(db, r, OGRENCI);
      for (const f of ["kaynak_pdf_hukmu_dusur", "kaynak_pdf_nesne_degisti"]) {
        await reddedilir(db, `select public.${f}()`, [], /permission denied|trigger functions can only be called as triggers/);
      }
    }
    assert.doesNotMatch(MIGRATION.split("create or replace function public.kaynak_pdf_nesne_degisti")[1].split("$$;")[0], /dogrulama_sinifi\s*=\s*'dogrulandi'/);
  }));

test("B39 — dosya yolu, durum, DOI ya da künye anahtarı değişince hüküm düşer", () =>
  islem(db, async () => {
    await tohum();
    for (const [ad, sql, kim] of [
      ["yol", `update public.kaynak_pdfleri set depo_yolu = '${TEZ}/kaynak-pdf/baska.pdf' where id = $1`, "authenticated"],
      ["durum", `update public.kaynak_pdfleri set durum = 'yuklendi' where id = $1`, "authenticated"],
      ["doi", `update public.kaynak_pdfleri set doi = '10.9999/baska' where id = $1`, "authenticated"],
      ["kimlik", `update public.kaynak_pdfleri set kunye_anahtari = 'baska 2020' where id = $1`, "service_role"],
    ]) {
      await db.exec("savepoint s");
      const id = await dogrulanmisSatir(`yilmaz ${ad}`, `${TEZ}/kaynak-pdf/${ad}.pdf`);
      assert.equal((await hukum(id)).dogrulama_sinifi, "dogrulandi", ad);
      await rol(db, kim, OGRENCI);
      await db.query(sql, [id]);
      assert.ok(bosMu(await hukum(id)), `${ad} değişince hüküm düşmeli`);
      await db.exec("rollback to savepoint s");
    }
  }));

test("B39 — Storage'da dosya silinir ya da aynı ada yeniden yüklenirse hüküm düşer (kullanıcı silse bile)", () =>
  islem(db, async () => {
    await tohum();
    const id = await dogrulanmisSatir();
    await rol(db, "postgres");
    await db.query(`delete from storage.objects where name = $1`, [YOL]);
    assert.ok(bosMu(await hukum(id)), "silinince düşmeli");
    // Sil + aynı ada başka içerik: yol aynı, dosya farklı.
    await rol(db, "postgres");
    await db.query(`insert into storage.objects (bucket_id, name, owner) values ('project-files', $1, $2)`, [YOL, OGRENCI]);
    await hukumYaz(id, YOL);
    assert.equal((await hukum(id)).dogrulama_sinifi, "dogrulandi");
    await rol(db, "postgres");
    await db.query(`insert into storage.objects (bucket_id, name, owner) values ('project-files', $1, $2)`, [YOL, OGRENCI]);
    assert.ok(bosMu(await hukum(id)), "aynı ada yükleme hükmü düşürmeli");
    // Başka kovadaki ya da başka yoldaki nesne dokunmaz.
    await hukumYaz(id, YOL);
    await rol(db, "postgres");
    await db.query(`insert into storage.buckets (id, name) values ('baska-kova', 'baska-kova') on conflict do nothing`);
    await db.query(`insert into storage.objects (bucket_id, name, owner) values ('baska-kova', $1, $2)`, [YOL, OGRENCI]);
    await db.query(`insert into storage.objects (bucket_id, name, owner) values ('project-files', $1, $2)`, [`${TEZ}/kaynak-pdf/ilgisiz.pdf`, OGRENCI]);
    assert.equal((await hukum(id)).dogrulama_sinifi, "dogrulandi");
  }));

test("B39 — service_role yolu değiştirip AYNI komutta yeni hüküm yazarsa yeni hüküm kalır", () =>
  islem(db, async () => {
    await tohum();
    const id = await dogrulanmisSatir();
    await rol(db, "service_role");
    const yeni = `${TEZ}/kaynak-pdf/yeni.pdf`;
    await db.query(`update public.kaynak_pdfleri set depo_yolu = $2, pdf_sha256 = $3, dogrulandi_at = now() + interval '1 second' where id = $1`, [id, yeni, "c".repeat(64)]);
    const h = await hukum(id);
    assert.deepEqual([h.dogrulama_sinifi, h.pdf_sha256], ["dogrulandi", "c".repeat(64)]);
  }));

test("B40 — eski PDF satırları doğrulanmış sayılmaz: migration veri güncellemez, yeniden çalışması da (idempotent) değiştirmez", () =>
  islem(db, async () => {
    await tohum();
    // Migration öncesinden kalmış gibi satırlar: otomatik indirilmiş, elle yüklenmiş, başlığı eşleşmiş.
    await rol(db, "postgres");
    const { rows } = await db.query(
      `insert into public.kaynak_pdfleri (project_id, olusturan, kunye_anahtari, kunye, durum, depo_yolu, baslik_eslesti) values
        ($1, $2, 'eski1', 'Eski 1', 'indirildi', $3, true), ($1, $2, 'eski2', 'Eski 2', 'yuklendi', $4, true), ($1, $2, 'eski3', 'Eski 3', 'bulunamadi', null, null)
       returning id`,
      [TEZ, OGRENCI, `${TEZ}/kaynak-pdf/eski1.pdf`, `${TEZ}/kaynak-pdf/eski2.pdf`],
    );
    // Migration'ı bir kez daha uygula (idempotent olmalı, hata vermemeli).
    await db.exec(MIGRATION);
    for (const r of rows) assert.ok(bosMu(await hukum(r.id)));
    // Migration gövdesinde (fonksiyonlar dışında) toplu UPDATE/INSERT yok.
    const fonksiyonsuz = MIGRATION.replace(/\$\$[\s\S]*?\$\$/g, "");
    assert.doesNotMatch(fonksiyonsuz, /\bupdate\s+public\.kaynak_pdfleri\b|\binsert\s+into\s+public\.kaynak_pdfleri\b/i);
    // Yetkiler ikinci çalıştırmadan sonra da aynı.
    await rol(db, "authenticated", OGRENCI);
    await reddedilir(db, `update public.kaynak_pdfleri set dogrulama_sinifi = 'dogrulandi' where id = $1`, [rows[0].id], /permission denied/);
  }));

test("B42 — çalışma ve kurum yalıtımı korunur; hüküm sütunları da aynı RLS ile okunur", () =>
  islem(db, async () => {
    await tohum();
    const id = await dogrulanmisSatir();
    for (const kim of [BASKA, KONTROLOR_B]) {
      await rol(db, "authenticated", kim);
      assert.equal((await db.query(`select dogrulama_sinifi from public.kaynak_pdfleri where id = $1`, [id])).rows.length, 0, kim);
      assert.equal((await db.query(`update public.kaynak_pdfleri set baslik_eslesti = false where id = $1 returning id`, [id])).rows.length, 0);
      assert.equal((await db.query(`delete from public.kaynak_pdfleri where id = $1 returning id`, [id])).rows.length, 0);
    }
    // Aynı kurumun kontrolörü okur (gözetim kapsamı), yazamaz.
    await rol(db, "authenticated", KONTROLOR_A);
    assert.deepEqual((await db.query(`select dogrulama_sinifi from public.kaynak_pdfleri where id = $1`, [id])).rows, [{ dogrulama_sinifi: "dogrulandi" }]);
    // Sunucunun koşullu hüküm yazması başka çalışmanın satırına değmez.
    await rol(db, "service_role");
    const r = await db.query(`update public.kaynak_pdfleri set motor_surumu = 'x' where id = $1 and project_id = $2 returning id`, [id, "00000000-0000-4000-8000-0000000000ff"]);
    assert.equal(r.rows.length, 0);
  }));

test("B42 meşru akışlar: elle yükleme, kaynak bağı, yeniden arama ve silme çalışır; AYNI yayının kaynağına bağ hükmü düşürmez", () =>
  islem(db, async () => {
    await tohum();
    const id = await dogrulanmisSatir();
    await rol(db, "postgres");
    const { rows: kaynak } = await db.query(
      /* Faz 1C: bağlanan kaynak hükmün yayınına (doi:10.1234/scr.2021.5) ait olmalı;
         başka yayının kaynağına bağ hükmü düşürür (kaynak-pdf-faz-1c.test.mjs). */
      `insert into public.literature_sources (owner_id, project_id, title, source_type, doi_or_url) values ($1, $2, 'Supply chain resilience', 'article', 'https://doi.org/10.1234/SCR.2021.5') returning id`,
      [OGRENCI, TEZ],
    );
    await rol(db, "authenticated", OGRENCI);
    // Kaynak bağı (pdfKaynaginiBagla) doğrulamadan hemen sonra: hüküm KALMALI.
    await db.query(`update public.kaynak_pdfleri set kaynak_id = $2 where id = $1`, [id, kaynak[0].id]);
    assert.equal((await hukum(id)).dogrulama_sinifi, "dogrulandi");
    // Elle yükleme (yuklemeyiYaz): eski sütunlar yazılabilir, hüküm düşer.
    await rol(db, "authenticated", OGRENCI);
    await db.query(`update public.kaynak_pdfleri set durum = 'yuklendi', depo_yolu = $2, baslik_eslesti = true, kaynak_adres = null, bakildi = now() where id = $1`, [id, `${TEZ}/kaynak-pdf/yukleme-${OGRENCI}-1.pdf`]);
    assert.ok(bosMu(await hukum(id)));
    // Otomatik yazmanın ON CONFLICT DO NOTHING + koşullu güncelleme yolu.
    await rol(db, "authenticated", OGRENCI);
    await db.query(
      `insert into public.kaynak_pdfleri (project_id, olusturan, kunye_anahtari, kunye, doi, durum, depo_yolu, kaynak_adres, baslik_eslesti, bakildi)
       values ($1, $2, 'yeni 2022', 'Yeni', null, 'bulunamadi', null, null, null, now()) on conflict (project_id, kunye_anahtari) do nothing`,
      [TEZ, OGRENCI],
    );
    await db.query(`update public.kaynak_pdfleri set durum = 'erisilemedi', kaynak_adres = 'https://x.example' where project_id = $1 and kunye_anahtari = 'yeni 2022' and durum not in ('indirildi', 'yuklendi')`, [TEZ]);
    await db.query(`delete from public.kaynak_pdfleri where project_id = $1 and kunye_anahtari = 'yeni 2022'`, [TEZ]);
  }));
