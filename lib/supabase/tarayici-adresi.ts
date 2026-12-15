/*
  TARAYICININ GİDECEĞİ SUPABASE ADRESİ (Faz 1D, şifre korumalı önizleme).
  Saf modül; testi tests/unit/supabase-tarayici-adresi.test.ts.

  NEDEN: Yerel izole Supabase (Docker, 127.0.0.1:54321) ile çalışan önizleme
  HTTPS üzerinden uzaktan açılınca tarayıcı istemcisi derlemeye gömülü
  127.0.0.1 adresine gidiyordu, yani KULLANICININ KENDİ bilgisayarına.
  Sunucu tarafı çalışıyor, ama tarayıcıdan doğrudan yükleme (PDF, görsel,
  belge) ve imzalı indirme bağlantısı çalışmıyordu. Supabase portlarını
  internete açmak çözüm değil.

  KURAL: Tarayıcı, ancak üç koşul birlikte sağlanırsa sayfanın KENDİ
  kökenine yönlenir (o kökendeki vekil yalnızca birkaç depo/oturum yolunu
  yerel Supabase'e geçirir):
  - Vercel dışındayız (dağıtım ortamı boş). Vercel'de değişken tanımlı olsa
    bile yönlendirme yapılmaz, istemci kurulmaz (fail-closed).
  - Sunucunun Supabase adresi yerel (localhost / 127.0.0.1). Barındırılan
    bir projenin trafiği hiçbir koşulda başka bir adrese yönlenmez.
  - Vekil adresi https ve kökeni sayfanın kökeniyle AYNI. Değişken başka
    bir siteyi gösterirse oturum belirteci o siteye gitmesin diye ret.
  Değişken tanımlı değilse davranış eskisi gibidir.

  ÇEREZ ADI: supabase-js oturum çerezinin adını adresten türetir
  (sb-<ilk etiket>-auth-token). Sunucu çerezi 127.0.0.1 adresiyle
  ("sb-127-auth-token") yazar; tarayıcı vekil adresiyle kurulunca başka bir
  ad arar, oturumu bulamaz ve yükleme "Oturum bulunamadı" ile düşer
  (Faz 1D öykünmesinde görüldü). Vekil kullanılırken ad, sunucunun
  adresinden türetilip açıkça verilir.
*/

export type TarayiciAdresGirdisi = {
  /** NEXT_PUBLIC_SUPABASE_URL (sunucunun da kullandığı adres). */
  supabaseUrl: string;
  /** NEXT_PUBLIC_ARVOLAB_TARAYICI_SUPABASE_KOKENI; boşsa yönlendirme yok. */
  vekilKokeni?: string | null;
  /** ARVOLAB_DAGITIM_ORTAMI (VERCEL_ENV); Vercel dışında boş. */
  dagitimOrtami?: string | null;
  /** window.location.origin; sunucuda null. */
  sayfaKokeni?: string | null;
};

function yerelMi(adres: string): boolean {
  try {
    const h = new URL(adres).hostname;
    return h === "localhost" || h === "127.0.0.1";
  } catch {
    return false;
  }
}

export function tarayiciSupabaseAdresi(g: TarayiciAdresGirdisi): string {
  const vekil = g.vekilKokeni?.trim();
  if (!vekil) return g.supabaseUrl;
  if (g.dagitimOrtami?.trim()) throw new Error("Tarayıcı Supabase vekili Vercel dağıtımında kullanılamaz.");
  if (!yerelMi(g.supabaseUrl)) throw new Error("Tarayıcı Supabase vekili yalnızca yerel Supabase ile kullanılabilir.");
  let adres: URL;
  try {
    adres = new URL(vekil);
  } catch {
    throw new Error("Tarayıcı Supabase vekil adresi geçersiz.");
  }
  if (adres.protocol !== "https:") throw new Error("Tarayıcı Supabase vekili yalnızca https olabilir.");
  if (!g.sayfaKokeni || adres.origin !== g.sayfaKokeni) throw new Error("Tarayıcı Supabase vekili sayfanın kendi kökeni olmalı.");
  return adres.origin;
}

/** supabase-js'in varsayılan oturum çerezi adı (SupabaseClient: sb-<hostname'in ilk etiketi>-auth-token). */
export function oturumCereziAdi(supabaseUrl: string): string {
  return `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`;
}
