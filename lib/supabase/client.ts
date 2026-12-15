import { createBrowserClient } from "@supabase/ssr";
import { supabaseOrtaminiDogrula } from "./ortam-guvenligi";
import { oturumCereziAdi, tarayiciSupabaseAdresi } from "./tarayici-adresi";

/*
  Tarayıcıda process.env bir nesne olarak YOK; Next yalnızca adıyla yazılan
  değerleri derlemede gömer. Ortam güvenliği değişkenleri next.config.ts'te
  (env) gömülür; hepsi gizli olmayan değerler (proje kimlikleri ve etiket).
  Gizli anahtarlar buraya hiç yazılmaz.
*/
const tarayiciOrtami = () => ({
  VERCEL_ENV: process.env.ARVOLAB_DAGITIM_ORTAMI,
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  ARVOLAB_SUPABASE_ORTAMI: process.env.ARVOLAB_SUPABASE_ORTAMI,
  ARVOLAB_URETIM_SUPABASE_REF: process.env.ARVOLAB_URETIM_SUPABASE_REF,
  ARVOLAB_TEST_SUPABASE_REF: process.env.ARVOLAB_TEST_SUPABASE_REF,
  ARVOLAB_ONIZLEME: process.env.ARVOLAB_ONIZLEME,
  ARVOLAB_TEK_PROJE: process.env.ARVOLAB_TEK_PROJE,
});

export function createClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabasePublishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!supabaseUrl || !supabasePublishableKey) {
    throw new Error(
      "Supabase ortam değişkenleri eksik. NEXT_PUBLIC_SUPABASE_URL ve NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY değerlerini tanımlayın.",
    );
  }

  /* Yalnızca yerel izole önizlemede, sayfanın kendi kökenindeki vekile (kurallar lib/supabase/tarayici-adresi.ts). */
  const adres = tarayiciSupabaseAdresi({
    supabaseUrl,
    vekilKokeni: process.env.NEXT_PUBLIC_ARVOLAB_TARAYICI_SUPABASE_KOKENI,
    dagitimOrtami: process.env.ARVOLAB_DAGITIM_ORTAMI,
    sayfaKokeni: typeof window === "undefined" ? null : window.location.origin,
  });
  /*
    Tarayıcının yazdığı oturum çerezi (belirteç yenilemesi) HTTPS'te Secure. Eskiden
    @supabase/ssr varsayılanıyla Secure'süzdü. HTTP'deki yerel geliştirmede eklenmez:
    WebKit 127.0.0.1 üzerinde http'de Secure çerezi düşürür.
  */
  const secure = typeof window !== "undefined" && window.location.protocol === "https:";
  /* Vekil kullanılırken: sunucunun yazdığı oturum çerezini bulsun diye ad sunucunun adresinden. */
  const name = adres === supabaseUrl ? undefined : oturumCereziAdi(supabaseUrl);
  /* Merkezi ortam kararı istemciden HEMEN önce (tests/unit/supabase-ortam-guvenligi.test.ts kaynak sözleşmesi). */
  supabaseOrtaminiDogrula(tarayiciOrtami());
  return createBrowserClient(adres, supabasePublishableKey, { cookieOptions: { secure, ...(name ? { name } : {}) } });
}
