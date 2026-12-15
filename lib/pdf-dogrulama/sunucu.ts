import { adminIstemcisiVarsa } from "@/lib/supabase/admin";
import { kullaniciBirimi, pdfDogrulamaHakki, supabaseSayaci } from "./paylasimli-sayac";
import { AlanSinirlayici } from "./sinir";
import type { BirimKarari } from "./motor";

/*
  SUNUCU ORTAMI (Verified Sources, Faz 1B, 15.12.2026). Bilerek "use
  server" DEĞİL (AGENTS.md). Süreç başına TEK alan adı sınırlayıcısı:
  aynı Vercel örneğinde aynı anda çalışan bütün server action'lar alan adı
  başına 1, toplam 4 indirme sınırını paylaşır. Örnekler arası pay
  paylaşımlı sayaçta (lib/pdf-dogrulama/paylasimli-sayac.ts).
*/

let sinirlayici: AlanSinirlayici | null = null;

export function pdfDogrulamaOrtami(kullaniciId: string): { sinirlayici: AlanSinirlayici; birimAl: () => Promise<BirimKarari> } {
  const admin = adminIstemcisiVarsa();
  sinirlayici ??= new AlanSinirlayici({ alanBasina: 1, toplam: 4, alanDakikaSiniri: 20, paylasimli: admin ? supabaseSayaci(admin) : null });
  return { sinirlayici, birimAl: kullaniciBirimi(kullaniciId, admin, pdfDogrulamaHakki(process.env.PDF_DOGRULAMA_SAATLIK)) };
}

/*
  HÜKMÜ YAZ (Faz 1B.1, B32/B38; Faz 1C §9). Hüküm sütunlarını yalnızca
  service_role yazabilir (migration 20261215091025). Bu çağrıdan ÖNCE
  kullanıcının kendi oturumuyla satır yazılmış olmalı: kullanıcının
  çalışmaya yazma yetkisi RLS'te orada ayrıca doğrulanır, service_role
  yetki kararı VERMEZ.

  Yazma koşullu ve tek bir veritabanı işleminde (kaynak_pdf_hukmu_yaz,
  migration 20261215102844): aynı satır (id + çalışma + künye anahtarı),
  bu çağrının yazdığı durum/dosya yolu hâlâ yerinde VE depodaki nesne
  hâlâ sunucunun yüklediği nesne (upload yanıtındaki kimlik + bayt
  boyutu, FOR SHARE kilidiyle). Eskiden (1B.1) yalnızca satır alanlarına
  bakan bir UPDATE vardı: doğrulama ile hüküm yazımı arasında kullanıcı
  dosyayı aynı yolda silip başka bir PDF yüklerse eski "doğrulandı"
  hükmü YENİ dosyaya bağlanıyordu (gecikmiş hüküm yarışı, C31). Ayrıca
  sıfır satır etkileyen UPDATE "yazıldı" sayılıyordu; artık false →
  "atlandi" (başarı değil).

  Yönetim istemcisi yoksa (önizleme, anahtarsız ortam) hüküm YAZILMAZ:
  satır hükümsüz kalır, yani "doğrulandı" sayılmaz (güvenli yön).
*/
export async function hukmuYaz(
  satir: { id: string; project_id: string; kunye_anahtari: string; durum: string; depo_yolu: string | null },
  hukum: Record<string, unknown>,
  nesne: { id: string | null; boyut: number } | null,
): Promise<"yazildi" | "atlandi" | "hata"> {
  const admin = adminIstemcisiVarsa();
  if (!admin) return "atlandi";
  const { data, error } = await admin.rpc("kaynak_pdf_hukmu_yaz", {
    p_id: satir.id,
    p_project: satir.project_id,
    p_kunye_anahtari: satir.kunye_anahtari,
    p_durum: satir.durum,
    p_depo_yolu: satir.depo_yolu,
    p_nesne_id: nesne?.id ?? null,
    p_boyut: nesne?.boyut ?? null,
    p_hukum: hukum,
  });
  if (error) {
    console.error("[kaynak-pdf] doğrulama hükmü yazılamadı:", error.message);
    return "hata";
  }
  if (data !== true) {
    console.warn("[kaynak-pdf] doğrulama hükmü yazılmadı: satır ya da depodaki nesne değişmiş", satir.id);
    return "atlandi";
  }
  return "yazildi";
}
