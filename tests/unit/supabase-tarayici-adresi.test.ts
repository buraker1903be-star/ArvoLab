import { test } from "node:test";
import assert from "node:assert/strict";
import { oturumCereziAdi, tarayiciSupabaseAdresi } from "@/lib/supabase/tarayici-adresi";

const YEREL = "http://127.0.0.1:54321";
const KOK = "https://lab.ornek.test";

test("vekil tanımlı değilse adres değişmez (bugünkü davranış)", () => {
  assert.equal(tarayiciSupabaseAdresi({ supabaseUrl: YEREL, sayfaKokeni: KOK }), YEREL);
  assert.equal(tarayiciSupabaseAdresi({ supabaseUrl: "https://abc.supabase.co", vekilKokeni: "", dagitimOrtami: "production" }), "https://abc.supabase.co");
});

test("yerel Supabase + aynı köken + Vercel dışı → sayfanın kökeni", () => {
  assert.equal(tarayiciSupabaseAdresi({ supabaseUrl: YEREL, vekilKokeni: `${KOK}/`, sayfaKokeni: KOK }), KOK);
  assert.equal(tarayiciSupabaseAdresi({ supabaseUrl: "http://localhost:54321", vekilKokeni: KOK, sayfaKokeni: KOK, dagitimOrtami: "" }), KOK);
});

test("Vercel'de vekil reddedilir", () => {
  for (const ortam of ["production", "preview", "development"]) {
    assert.throws(() => tarayiciSupabaseAdresi({ supabaseUrl: YEREL, vekilKokeni: KOK, sayfaKokeni: KOK, dagitimOrtami: ortam }), /Vercel/);
  }
});

test("barındırılan Supabase trafiği başka adrese yönlenmez", () => {
  assert.throws(() => tarayiciSupabaseAdresi({ supabaseUrl: "https://abc.supabase.co", vekilKokeni: KOK, sayfaKokeni: KOK }), /yerel/);
  assert.throws(() => tarayiciSupabaseAdresi({ supabaseUrl: "çöp", vekilKokeni: KOK, sayfaKokeni: KOK }), /yerel/);
});

test("başka köken, http ya da sunucu tarafı (köken yok) reddedilir", () => {
  assert.throws(() => tarayiciSupabaseAdresi({ supabaseUrl: YEREL, vekilKokeni: "https://saldirgan.test", sayfaKokeni: KOK }), /kendi kökeni/);
  assert.throws(() => tarayiciSupabaseAdresi({ supabaseUrl: YEREL, vekilKokeni: "http://lab.ornek.test", sayfaKokeni: "http://lab.ornek.test" }), /https/);
  assert.throws(() => tarayiciSupabaseAdresi({ supabaseUrl: YEREL, vekilKokeni: KOK, sayfaKokeni: null }), /kendi kökeni/);
  assert.throws(() => tarayiciSupabaseAdresi({ supabaseUrl: YEREL, vekilKokeni: "::", sayfaKokeni: KOK }), /geçersiz/);
});

test("vekil kullanılırken oturum çerezi adı sunucunun adresinden türetilir", () => {
  assert.equal(oturumCereziAdi(YEREL), "sb-127-auth-token");
  assert.equal(oturumCereziAdi("https://abcdefgh.supabase.co"), "sb-abcdefgh-auth-token");
  assert.notEqual(oturumCereziAdi(KOK), oturumCereziAdi(YEREL));
});
