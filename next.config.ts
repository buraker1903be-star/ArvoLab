import type { NextConfig } from "next";
import { guvenlikBasliklari } from "./lib/guvenlik-basliklari";
import { anahtarAyrimiKarari, ortamGirdisi, supabaseOrtamKarari } from "./lib/supabase/ortam-guvenligi";

const PDF_WORKER = "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs";
/*
  PDF doğrulama motorunun ayrıştırıcısı (lib/pdf-dogrulama/ayristirici.ts)
  pdfjs'yi ayrı bir iş parçacığında, ÇALIŞMA ANINDA çözülen bir yoldan
  yükler; dosya izleyicisi bunu görmez (Verified Sources, Faz 1B).
*/
const PDF_ANA = "./node_modules/pdfjs-dist/legacy/build/pdf.mjs";

/*
  OCR işçisi ve wasm çekirdeği (lib/ocr.ts).

  PDF worker'la AYNI sınıf hata, aynı çözüm: tesseract.js OCR'ı
  worker_threads ile ayrı bir iş parçacığında koşuyor ve betiğin yolunu
  çalışma anında __dirname'den kuruyor (node_modules/tesseract.js/src/
  worker/node/defaultOptions.js). Böyle bir yolu dosya izleyicisi göremez;
  betik dağıtım paketine hiç girmedi. Sonuç: taranmış bir PDF kılavuz
  kuyruğa girdiği 05.10.2026'dan 25.10.2026'ya kadar
  /api/cron/guideline-refresh her gece 02:17'de
  "Cannot find module .../worker-script/node/index.js" ile DÜŞTÜ — o turun
  kılavuz keşfi ve yeniden taraması hiç koşmadı. Aynı yol panelden elle
  tarama yapan yöneticiyi de vuruyordu (/dashboard/guidelines).

  İzleyici, işçinin içinden yapılan require'ları da göremiyor; bu yüzden
  işçinin kendi bağımlılıkları da listede. Dosya eksikse işin nasıl
  davrandığı lib/ocr.ts'te yazılı.
*/
const OCR_ISCISI = [
  "./node_modules/tesseract.js/src/**/*",
  /*
    İşçinin ilk satırlarında istenen paketler. node-fetch, idb-keyval ve
    zlibjs YOK: birincisi yalnızca global fetch bulunmazsa (Node 22'de var),
    ikisi tarayıcı dalında isteniyor.
  */
  "./node_modules/regenerator-runtime/**/*",
  "./node_modules/is-url/**/*",
  "./node_modules/bmp-js/**/*",
  "./node_modules/wasm-feature-detect/**/*",
  /*
    Çekirdekler. worker-script/node/getCore.js wasm özellik algılamasına
    göre (relaxedsimd / simd / düz) birini istiyor; hangisi olacağı çalışma
    anında belli, bu yüzden hepsi izde.

    Eskiden yalnızca LSTM sürümleri listedeydi: createWorker'ın öntanımlı
    OEM'i LSTM_ONLY olduğu için getCore'un onları isteyeceği sanıldı. Oysa
    tesseract.js 7.0.0'da işçi getCore'a OEM sayısını değil `lstmOnly`
    BOOLEAN'ını geçiriyor (worker-script/index.js) ve getCore onu
    [OEM.DEFAULT, OEM.LSTM_ONLY] = [3, 1] içinde arıyor: true hiçbir zaman
    eşleşmiyor, Node'da HER ZAMAN tam çekirdek isteniyor. İşçi betiği pakete
    girdikten sonraki ilk gece (26.10.2026) tur
    "Cannot find module 'tesseract.js-core/tesseract-core-relaxedsimd'" ile
    düştü. LSTM sürümleri de kalıyor: kütüphane bu hatayı düzelttiği gün
    onlar istenecek. tests/unit/ocr-paketi.test.ts getCore'un istediği her
    dosyanın burada olduğunu sınıyor.

    *.wasm.js yedekleri (25 MB) bilerek dışarıda: onlar WebAssembly'nin
    hiç bulunmadığı ortam için ve Node 22'de o dal çalışmıyor.
  */
  "./node_modules/tesseract.js-core/package.json",
  "./node_modules/tesseract.js-core/tesseract-core.js",
  "./node_modules/tesseract.js-core/tesseract-core.wasm",
  "./node_modules/tesseract.js-core/tesseract-core-lstm.js",
  "./node_modules/tesseract.js-core/tesseract-core-lstm.wasm",
  "./node_modules/tesseract.js-core/tesseract-core-simd.js",
  "./node_modules/tesseract.js-core/tesseract-core-simd.wasm",
  "./node_modules/tesseract.js-core/tesseract-core-simd-lstm.js",
  "./node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm",
  "./node_modules/tesseract.js-core/tesseract-core-relaxedsimd.js",
  "./node_modules/tesseract.js-core/tesseract-core-relaxedsimd.wasm",
  "./node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.js",
  "./node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm",
];

/*
  YEREL ÖNİZLEME (04.11.2026, `npm run onizleme`): Supabase istemcileri
  örnek veri döndüren sahteleriyle değiştirilir (scripts/onizleme/). Panel
  ekranları geliştirme makinesinde veritabanı ve oturum olmadan
  açılabilsin, tasarım görülerek yapılsın diye. Üretim derlemesinde
  bayrak açıksa derleme DURUR: sahte istemcinin canlıya çıkması, her
  sorgunun "başarılı" görünüp hiçbir şey yazmaması demek.
*/
const ONIZLEME = process.env.ARVOLAB_ONIZLEME === "1";
if (ONIZLEME && process.env.NODE_ENV === "production") {
  throw new Error("ARVOLAB_ONIZLEME üretim derlemesinde açık olamaz.");
}

/*
  SUPABASE ORTAM GÜVENLİĞİ — DERLEME ANI (Güvenli Test Ortamı, Aşama 1).
  Karar lib/supabase/ortam-guvenligi.ts'te. Ret varsa derleme (ve `next
  dev`) DURUR: Vercel'de başarısız bir dağıtım öncekini
  canlıda bırakır, yani yanlış yapılandırılmış bir ortam hiç yayına
  çıkmaz. Tarayıcı istemcisi adresi derlemede gömdüğü için onun asıl
  korunması da budur; çalışma anındaki denetim (sunucu, ara katman,
  yönetim istemcisi) ikinci savunma hattı.
  Denetim yalnızca Next'in yapılandırmayı KULLANDIĞI evrelerde çalışır;
  dosyayı okuyan birim testleri (ocr-paketi) etkilenmez.

  `next start` (phase-production-server) BİLEREK listede değil (Durak 0).
  Eskiden oradaydı: bu dosya o evrede yeniden çalışıyor ama derlemede
  gömülen ortamı (ARVOLAB_DAGITIM_ORTAMI) GÖREMİYOR — yalnızca o anki
  process.env'e bakıyor. Üretim için derlenmiş paket, çalışma anında
  VERCEL_ENV olmadan başlatılınca kendini üretim dışı sanıp açılmayı
  reddediyordu; çalışma anı denetimi (sunucu, yönetim istemcisi, ara
  katman) ise derleme yedeğiyle doğru karar veriyordu. İki karar
  ayrışmasın diye çalışma anının tek sahibi o üç yol. Vercel bu dosyayı
  çalışma anında zaten çalıştırmıyor (yapılandırma derlemede sabitlenir).
*/
// next/constants'taki PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD (test yükleyicisi alt yolu çözemediği için metin olarak).
const DENETLENEN_EVRELER = new Set<string>(["phase-development-server", "phase-production-build"]);
function ortamDenetimi() {
  const karar = supabaseOrtamKarari(ortamGirdisi(process.env));
  if (karar.tur === "red") throw new Error(`Supabase ortam güvenliği: ${karar.mesaj} (${karar.neden}). Ayrıntı: docs/test-ortami.md`);
  if (karar.uyari) console.warn(`[supabase-ortam] ${karar.uyari}`);
  /* Test ortamında üretimin AI, e-posta, cron ve köprü anahtarları kullanılmasın (beyan kuralı, aynı modül). */
  const anahtar = anahtarAyrimiKarari(process.env);
  if (anahtar.tur === "red") throw new Error(`Anahtar ayrımı: ${anahtar.mesaj} Ayrıntı: docs/test-ortami.md`);
  if (anahtar.uyari) console.warn(`[supabase-ortam] ${anahtar.uyari}`);
}

const nextConfig: NextConfig = {
  ...(ONIZLEME
    ? {
        /*
          Şifre korumalı önizleme (Faz 1D §13): Caddy, örn. lab.….sslip.io →
          127.0.0.1:3150. Next 16 geliştirme sunucusu başka kökenden gelen
          geliştirme isteklerini (HMR, _next varlıkları) engelliyor; eskiden
          önizleme yalnızca 127.0.0.1'den açıldığı için gerekmiyordu. Kök adı
          ortamdan gelir, kodda sabit alan adı yok; yalnızca önizleme dalında.
        */
        ...(process.env.ARVOLAB_ONIZLEME_KOKEN ? { allowedDevOrigins: [process.env.ARVOLAB_ONIZLEME_KOKEN] } : {}),
        turbopack: {
          resolveAlias: {
            "@/lib/supabase/server": "./scripts/onizleme/server.ts",
            "@/lib/supabase/client": "./scripts/onizleme/client.ts",
            "@/lib/supabase/admin": "./scripts/onizleme/admin.ts",
            /* Geçici PDF kaydı bellekte (Verified Sources, Faz 1C): önizlemede yönetim istemcisi yok. */
            "@/lib/gecici-pdf/depo": "./scripts/onizleme/gecici-depo.ts",
            /* Yalnızca ARVOLAB_ONIZLEME_ORNEK_HAVUZ=1 ile örnek havuz (OpenAlex kotası dolu ağda ekran görüntüsü); yoksa gerçek modül. */
            "@/lib/dogrulanmis-arama/saglayici": "./scripts/onizleme/dogrulanmis-saglayici.ts",
          },
        },
      }
    : {}),
  /*
    Tarayıcı istemcisinin ortam denetimi için gömülen değerler (lib/supabase/client.ts).
    YALNIZCA gizli olmayanlar: dağıtım türü, etiket ve proje kimlikleri (adresin
    parçası). Anahtarlar buraya ASLA eklenmez — burada yazılan her şey istemci
    paketine girer.
    ARVOLAB_DAGITIM_ORTAMI sunucu paketine de gömülür ve çalışma anında
    VERCEL_ENV gelmezse YEDEK olarak kullanılır (server.ts, admin.ts, proxy.ts;
    ortam-guvenligi.ts → dagitimOrtamiCoz). Eskiden yalnızca çalışma anındaki
    değere bakılıyordu; o değer eksik gelse üretim kendini önizleme sanıp 503
    dönerdi.
  */
  env: {
    ARVOLAB_DAGITIM_ORTAMI: process.env.VERCEL_ENV ?? "",
    ARVOLAB_SUPABASE_ORTAMI: process.env.ARVOLAB_SUPABASE_ORTAMI ?? "",
    ARVOLAB_URETIM_SUPABASE_REF: process.env.ARVOLAB_URETIM_SUPABASE_REF ?? "",
    ARVOLAB_TEST_SUPABASE_REF: process.env.ARVOLAB_TEST_SUPABASE_REF ?? "",
    ARVOLAB_ONIZLEME: process.env.ARVOLAB_ONIZLEME ?? "",
    ARVOLAB_TEK_PROJE: process.env.ARVOLAB_TEK_PROJE ?? "",
  },
  poweredByHeader: false,
  /* Güvenlik başlıkları her yanıtta; ne zorlandığı, ne yalnızca raporlandığı ve nedeni lib/guvenlik-basliklari.ts'te. */
  async headers() {
    return [
      {
        source: "/:path*",
        headers: guvenlikBasliklari({
          supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
          gelistirme: process.env.NODE_ENV !== "production",
        }),
      },
    ];
  },
  reactStrictMode: true,
  /*
    tesseract.js listede: işçi yolu __dirname'den kuruluyor, yani paketin
    gerçek node_modules yerinde durması gerekiyor. Paketlenirse __dirname
    derleme çıktısını gösterir ve yol yeniden kırılır.
  */
  serverExternalPackages: ["@napi-rs/canvas", "pdf-parse", "pdfjs-dist", "tesseract.js"],
  /*
    pdfjs (pdf-parse içinden) worker dosyasını çalışma anında dinamik yükler;
    Vercel'in dosya izleyicisi onu görmez, pakete eklemek gerekir. Eskiden
    yalnızca cron rotasına ekliyordu: Belge Kontrol'de PDF yükleme ve
    Kılavuzlar'da PDF tarama (server action'ları bu sayfaların paketinde)
    "metin çıkarılırken hata" veriyordu. PDF okuyan yeni bir sayfa eklenirse
    buraya da ekleyin.

    OCR yalnızca kılavuz taramasının iki girişinde: cron turu ve Kılavuzlar
    sayfasının server action'ı. Belge Kontrol OCR'a hiç girmiyor
    (lib/document-extract.ts), oraya ~18 MB'lık çekirdekleri taşımak gereksiz.
  */
  outputFileTracingIncludes: {
    "/api/cron/guideline-refresh": [PDF_WORKER, ...OCR_ISCISI],
    "/dashboard/documents": [PDF_WORKER],
    /*
      Doğrulanmış arama (Faz 1C) PDF'leri bir UÇ NOKTADA ayrıştırıyor; uç
      noktanın izi sayfanınkinden ayrı. İlk derlemede listede yoktu ve
      izde ne pdf.mjs ne worker vardı: üretimde her doğrulama ayrıştırıcıyı
      yükleyemeyip düşecek, hiçbir sonuç gösterilmeyecekti.
    */
    "/api/dogrulanmis-arama": [PDF_WORKER, PDF_ANA],
    /*
      Kaynak PDF'inde başlık eşleşmesi (app/actions/kaynak-pdf.ts) de PDF
      okuyor; listede yoktu. ÜAK tablosu okuma da buradaydı, doçentlik
      modülüyle birlikte 20.11.2026'da kaldırıldı.
    */
    "/dashboard/citations": [PDF_WORKER, PDF_ANA],
    /*
      Kaynaklar sayfası kaynakça penceresini (KaynakcaPenceresi →
      kaynakPdfleriniBul) barındırıyor; otomatik indirilen PDF artık
      doğrulama motorunda ayrıştırılıyor (Faz 1B). Eskiden bu sayfada PDF
      yalnızca indiriliyordu, ayrıştırılmıyordu.
    */
    "/dashboard/literature": [PDF_WORKER, PDF_ANA],
    /*
      Öğrencinin kendi kılavuzunu yüklemesi (app/actions/calisma-kilavuzu.ts →
      lib/guideline-scan.ts) aynı tarayıcıyı ve OCR'ı kullanıyor; işlem
      Çalışmalarım ve çalışma sayfalarından çağrılıyor. Katalog sayfası
      (26.10.2026'da kaldırıldı) listede olduğu için yöneticinin taraması
      çalışıyordu, öğrencinin taranmış PDF'i ise işçi dosyası pakette
      olmadığından düşebilirdi.
    */
    "/dashboard/editor": [PDF_WORKER, PDF_ANA, ...OCR_ISCISI],
    "/dashboard/editor/**": [PDF_WORKER, PDF_ANA, ...OCR_ISCISI],
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "25mb",
    },
  },
};

/* Next yapılandırmayı evresiyle birlikte çağırır; ortam denetimi burada. */
export default function yapilandirma(evre: string): NextConfig {
  if (DENETLENEN_EVRELER.has(evre)) ortamDenetimi();
  return nextConfig;
}
