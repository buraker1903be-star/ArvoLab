import { getAuthContext } from "@/lib/auth-guards";
import { pdfMi } from "@/lib/kaynak-pdf";
import { PDF_EN_FAZLA_BAYT, sha256 } from "@/lib/pdf-dogrulama/butunluk";
import { geciciDepo } from "@/lib/gecici-pdf/depo";
import { sunulabilir } from "@/lib/gecici-pdf/donusum";

export const runtime = "nodejs";

/*
  GEÇİCİ (KULLANICIYA ÖZEL) DOĞRULANMIŞ PDF'İN BAYTLARI (Verified
  Sources, Faz 1C). Çalışma PDF'lerinin uç noktasından (app/api/kaynak-pdf)
  BİLEREK AYRI: yetki modelleri farklı (orada çalışmanın klasörü, burada
  yalnızca sahibi) ve birinin kuralı ötekine sızmamalı.

  Her istekte (C15, C16, C17, §13):
    - oturum (getAuthContext; ilk şifre kapısı dahil)
    - sahiplik ve geçerlilik: satır kullanıcının KENDİ istemcisiyle okunur
      (RLS: kullanici = auth.uid(), hazır, son_kullanma > now()); kurum
      yöneticisinin de politikası yok. Kodda ikinci kez sınanır (sunulabilir).
    - doğrulama hükmü ve lisans hakkı (satırdaki hüküm sınıfı, lisans
      sınıfı, bildirim tamlığı)
    - dosya bütünlüğü: depodan inen baytların SHA-256'sı satırdakiyle aynı
      olmalı ve dosya PDF imzası taşımalı. CC BY-ND PDF'i DEĞİŞTİRİLMEDEN
      sunulur: bayt bayt doğrulanan dosyanın aynısı.
  Başkasının kimliği gönderilirse 404 ("var ama yetkin yok" ile "yok"
  ayırt edilmez). Depo adresi dışarı verilmez (imzalı bağlantı yok).

  Yeni sekme açılmaz (C12): görüntüleyici baytları fetch ile alır;
  doğrudan açılırsa indirme olarak gelir (betik çalışmaz).
*/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OZEL = { "Cache-Control": "private, no-store" };
const bulunamadi = () => new Response("Not found", { status: 404, headers: { ...OZEL, "Content-Type": "text/plain; charset=utf-8" } });

export async function GET(_istek: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return bulunamadi();
  const ctx = await getAuthContext();
  if (!ctx) return new Response("Unauthorized", { status: 401, headers: OZEL });
  const depo = geciciDepo();
  if (!depo) return new Response("Unavailable", { status: 503, headers: OZEL });

  const satir = await depo.sahibininSatiri(ctx.supabase, ctx.user.id, id);
  if (satir === "hata") return new Response("Error", { status: 500, headers: OZEL });
  if (!sunulabilir(satir, ctx.user.id, new Date())) return bulunamadi();

  const bayt = await depo.indir(satir!.depo_yolu);
  if (!bayt) return bulunamadi();
  if (bayt.byteLength > PDF_EN_FAZLA_BAYT) return new Response("Too large", { status: 413, headers: OZEL });
  if (!pdfMi(bayt) || sha256(bayt) !== satir!.pdf_sha256) {
    // Depodaki dosya doğrulanan dosya değil: sunulmaz (bütünlük).
    console.error("[gecici-pdf] bütünlük tutmadı:", id);
    return bulunamadi();
  }
  return new Response(bayt as BodyInit, {
    status: 200,
    headers: {
      ...OZEL,
      "Content-Type": "application/pdf",
      "Content-Length": String(bayt.byteLength),
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": 'attachment; filename="kaynak.pdf"',
    },
  });
}
