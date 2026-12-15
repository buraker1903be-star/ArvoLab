// PDF doğrulama statüsü istemciden taklit edilebilir mi? (Verified Sources
// Faz 1B, kabul senaryosu B32, 15.12.2026.)
//
// Faz 1B veritabanını DEĞİŞTİRMEDİ (migration yok). Doğrulama sonucu
// mevcut sütunlara eşlenerek yazılıyor (lib/pdf-dogrulama/esleme.ts):
// durum = 'indirildi' ve baslik_eslesti = true. Bu test bugünkü durumu
// SABİTLER — korunanı da, korunmayanı da:
//   korunan  : başka kullanıcı/kurum yazamaz (RLS); yol çalışmanın klasörü
//              dışına çıkamaz; dosyasız 'indirildi' olamaz.
//   AÇIK     : çalışmaya yazabilen kullanıcı PostgREST'e doğrudan giderek
//              kendi satırına durum='indirildi', baslik_eslesti=true
//              yazabilir; "sistem doğruladı" ile "kullanıcı yazdı" DB'de
//              ayırt edilemez. Öneri (uygulanmadı, onay bekliyor):
//              ~/kanit/arvolab-verified-sources/faz-1b/ altındaki migration
//              önerisi — doğrulama sütunları yalnızca service_role'e açık.
// Öneri uygulanınca "AÇIK" testi tersine dönmeli (reddedilir).
import { before, test } from "node:test";
import assert from "node:assert/strict";
import { islem, reddedilir, rol, veritabani } from "./ortam.mjs";

const OGRENCI = "00000000-0000-4000-8000-000000000a01";
const BASKA = "00000000-0000-4000-8000-000000000a02";
const KURUM = "00000000-0000-4000-8000-000000000aa1";
const BASKA_KURUM = "00000000-0000-4000-8000-000000000aa2";
const KONTROLOR_B = "00000000-0000-4000-8000-000000000a03";
const TEZ = "00000000-0000-4000-8000-000000000ab1";

let db;
before(async () => {
  db = await veritabani();
});

async function tohum() {
  await rol(db, "postgres");
  await db.exec(`
    insert into public.organizations (id, name) values ('${KURUM}', 'Kurum A'), ('${BASKA_KURUM}', 'Kurum B');
    insert into auth.users (id, email) values ('${OGRENCI}', 'o@x.co'), ('${BASKA}', 'b@x.co'), ('${KONTROLOR_B}', 'k@x.co');
    update public.profiles set organization_id = '${KURUM}' where id = '${OGRENCI}';
    update public.profiles set organization_id = '${BASKA_KURUM}', role = 'controller' where id = '${KONTROLOR_B}';
    insert into public.academic_projects (id, owner_id, organization_id, title, project_type) values
      ('${TEZ}', '${OGRENCI}', '${KURUM}', 'Tez', 'thesis');
  `);
}

const EKLE = `insert into public.kaynak_pdfleri (project_id, olusturan, kunye_anahtari, kunye, durum, depo_yolu, baslik_eslesti)
  values ($1, $2, $3, 'Yilmaz (2021). Supply chain resilience.', $4, $5, $6)`;

test("B32 korunan: başka kullanıcı ve başka kurumun kontrolörü 'doğrulandı' satırı yazamaz, göremez", () =>
  islem(db, async () => {
    await tohum();
    await rol(db, "authenticated", BASKA);
    await reddedilir(db, EKLE, [TEZ, BASKA, "yilmaz 2021", "indirildi", `${TEZ}/kaynak-pdf/x.pdf`, true], /row-level security/);
    await rol(db, "authenticated", OGRENCI);
    await db.query(EKLE, [TEZ, OGRENCI, "yilmaz 2021", "bulunamadi", null, false]);
    for (const kim of [BASKA, KONTROLOR_B]) {
      await rol(db, "authenticated", kim);
      const r = await db.query(`update public.kaynak_pdfleri set baslik_eslesti = true returning id`);
      assert.equal(r.rows.length, 0, "RLS güncellemeyi hiçbir satıra değdirmemeli");
      assert.equal((await db.query(`select id from public.kaynak_pdfleri`)).rows.length, 0);
    }
  }));

test("B32 korunan: dosyasız 'indirildi' ve klasör dışı yol taklit edilemez", () =>
  islem(db, async () => {
    await tohum();
    await rol(db, "authenticated", OGRENCI);
    await reddedilir(db, EKLE, [TEZ, OGRENCI, "a", "indirildi", null, true], /check constraint/);
    await reddedilir(db, EKLE, [TEZ, OGRENCI, "b", "indirildi", `${OGRENCI}/baska/x.pdf`, true], /check constraint/);
  }));

test("B32 BİLİNEN AÇIK (Faz 1C migration önerisi): sahibi kendi satırına 'indirildi + baslik_eslesti=true' yazabiliyor", () =>
  islem(db, async () => {
    await tohum();
    await rol(db, "authenticated", OGRENCI);
    await db.query(EKLE, [TEZ, OGRENCI, "yilmaz 2021", "bulunamadi", null, false]);
    const r = await db.query(
      `update public.kaynak_pdfleri set durum = 'indirildi', depo_yolu = $1, baslik_eslesti = true where kunye_anahtari = 'yilmaz 2021' returning baslik_eslesti`,
      [`${TEZ}/kaynak-pdf/sahte.pdf`],
    );
    // Bugün GEÇİYOR. Migration önerisi uygulanınca bu satır reddedilir olmalı.
    assert.deepEqual(r.rows, [{ baslik_eslesti: true }]);
  }));
