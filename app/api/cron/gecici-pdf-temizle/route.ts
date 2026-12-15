import { cronYetkiliMi } from "@/lib/cron-yetki";
import { createAdminClient } from "@/lib/supabase/admin";
import { supabaseGeciciDepo } from "@/lib/gecici-pdf/depo";

export const runtime = "nodejs";
export const maxDuration = 60;

/*
  GEÇİCİ PDF TEMİZLİĞİ (Verified Sources, Faz 1C; C17, C18). Saatte bir.
  Süresi dolan (24 saat) ve yarım kalan (hazır olmayan, bir saatten eski)
  satırların önce DOSYASI, sonra SATIRI silinir; dosya silinemezse satır
  kalır ve bir sonraki çalışmada yeniden denenir (sahipsiz dosya
  bırakılmaz). Satırı olmayan bir saatten eski nesneler de silinir.
  Erişim zaten süreyle kapalıdır (RLS ve uç nokta); temizlik depolamayı
  boşaltır. Kurallar lib/gecici-pdf/donusum.ts (testli).
*/
export async function GET(request: Request) {
  if (!cronYetkiliMi(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const sonuc = await supabaseGeciciDepo(createAdminClient()).temizle(new Date());
  return Response.json(sonuc, { status: sonuc.hata ? 500 : 200 });
}
