# Asistan, kanıt ve makale değişmezleri

<!-- AGENTS.md'den taşındı: her oturumda okunması gerekmeyen ayrıntılar. Metin değiştirilmeden, olduğu gibi aktarıldı. -->

- **Asistan yalnızca SOHBETTE yazar; belgeye eklemek kullanıcının eylemidir.**
  03.11.2026'ya kadar kural "asistan denetler, yazmaz" idi; kurum sahibi
  ürünü Jenni AI'ın karşısına koymak için değiştirdi. Yazım asistanı
  (`lib/ai/yazim-asistani.ts`, editörde `yazim-paneli.tsx`) paragraf
  yazabilir, ama metin belgeye hiçbir zaman kendiliğinden girmez: "İmlece
  ekle" / "Seçilenin yerine koy" kullanıcının düğmesidir. Satır içi öneri
  (03.11.2026, `lib/tiptap-satir-ici-oneri.ts`) bu kuralın genişletilmiş
  hâli: öneri imlecin önünde gri görünür ama bir SÜSLEMEDİR, belgenin
  düğümü değil — kaydedilmez, hiçbir çıktıya girmez; Tab kullanıcının
  kabulüdür. Öneriyi belgeye düğüm olarak yazan bir yol bu kuralı çiğner.
  Ana hat ve öneri yazım asistanının görevleridir (`anahat`, `tamamla`):
  aynı atıf/sayı denetiminden geçer. Eklenen metin
  görünmez bir asistan izi taşır (`lib/tiptap-asistan-izi.ts`); yazarlık
  raporu (`lib/yazarlik-raporu.ts`) payı ondan sayar. İz hiçbir çıktıya
  (yazdırma, paylaşım, Word) girmez; yeni bir ekleme yolu yazarken izi
  koymayı unutmak raporu sessizce temiz gösterir. Öteki yetenekler
  (analiz, kaynakça, literatür, belge, kanıt, makale, kılavuz) DENETÇİ
  olarak kaldı: çıktı kanalları bulgu listesi (`bulgulariCozumle` başka
  biçimi okumaz), başlık 60 ve açıklama 400 karakterle sınırlı. Yeni bir
  yetenek yazarken hangisi olduğuna karar verin; denetçiye metin
  ürettirmeyin. Yazım asistanında da iki kural kodda yapısaldır ve
  çiğneyen cevap DÜŞER: atıf yalnızca öğrencinin Literatür kütüphanesinden
  (eşleşmeyen tek atıf yeter), sayı yalnızca bağlamdan; künye ve DOI
  üretilmez.
- **Asistanın ürettiği her sayı girdide geçmek zorunda.** `lib/ai/bulgu.ts`
  çıktıyı tarar; bağlamda geçmeyen tek bir değer varsa cevabın tamamı düşer
  ve kullanıcıya hiç gösterilmez. Bir kısmı doğru olan listeye güvenmek en
  tehlikelisidir — hangi değerin uydurulduğunu kullanıcı ayıklayamaz.
  Denetim **sayısal bir VERİ değeri** taşıyan yeteneklerde uygulanır: analizde
  p değeri ve etki büyüklüğü, kaynakçada yıl, cilt, sayfa. Literatür
  tavsiyesinde böyle bir değer yoktur ("COVID-19", "2000'ler", "son 15-20
  yıl"); orada denetim yerine `kunyeIzi` çalışır. Yanlış alarm, kaçırılan
  uydurmadan sinsidir: kullanıcı doğru çalışan aracı kullanmayı bırakır.
  Girdide yazılı olmadığı hâlde kabul edilenler `lib/ai/sayi-denetimi.ts`'te
  bedeliyle birlikte sayılı: Cohen eşikleri, oranın yüzde yazımı ve —
  YALNIZCA analiz yeteneğinde — yapısal türetmeler (n − 1, n − 2, ikili
  karşılaştırma sayısı). Kaynakçada türetme yok: "yıl − 1" uydurma yıldır.
- **Asistan kaynak önermez.** Literatür yeteneği arama stratejisi üretir;
  yazar, başlık, dergi ya da DOI yazması yasaktır (`kunyeIzi` kodda da
  denetler). Uydurma künye akademik çalışmada en ağır hatadır.
- **Her asistan çalışması kaydedilir** (`lib/ai/kayit.ts` →
  `ai_assistant_runs`). Bu tablo ArvoLab'ın kendi modelini eğitecek veridir;
  asıl varlık model değil, buradaki gerçek girdi/çıktı ve kullanıcının
  değerlendirmesidir. Kayıt akışı düşürmez: yazılamazsa yalnızca log'a gider.
  İçerik sonradan değiştirilemez (`guard_ai_run_update`).
- **Yeni yetenek `lib/ai/erisim.ts` kapısından geçer.** Oturum, abonelik,
  kurulum ve KULLANICI başına saatlik hak orada; yetenek başına ayrı sayaç
  tutulmaz, yoksa aynı kullanıcı her yetenekten ayrı hak kazanır.
  **Tek istisna satır içi tamamlama** (`tamamla` görevi, otomatik ya da
  Alt+/; 21.11.2026 kararı): saatlik haktan düşmez, çünkü sohbetle ortak
  hak yazarken 4 dakikada doluyordu. Abonelik, deneme, aylık kredi ve
  sunucudaki en az aralık tamamlamada da geçerli; liste
  `lib/ai/sinirlar.ts` → `SAATLIK_HAKTAN_MUAF_GOREVLER`. Başka bir görevi
  muaf tutmak bir karar ister.
- **Kanıt durumları birbirinin yerine geçmez** (`lib/kanit/durum.ts`,
  `kanit_kayitlari`). Künye doğrulandı ≠ iddia destekleniyor ≠ bulgu
  doğru; her biri ayrı sütun, tek bir "doğrulandı" ya da yüzde yok.
  Veritabanı üç kuralı kendisi uygular: alıntı incelenen metinde geçmeli
  (`kanit_metni_normallestir`, TS karşılığı `lib/kanit/alinti.ts` — ikisi
  birbirine karşı sınanır), metin ve alıntı olmadan destek hükmü
  verilemez, metin/iddia değişince eski hüküm düşer. Asistan hükmü
  tamamlanmış bir `kanit` asistan kaydına bağlanır; asistanın alıntısı
  metinde birebir geçmiyorsa cevabın tamamı düşer. Sayfa numarası
  yalnızca kullanıcının yazdığıdır, tahmin edilmez. Dizine
  ulaşılamadığında künye sonucu YAZILMAZ ("doğrulanamadı" kalıcı bir
  hükümdür, geçici arızaya verilmez).
- **Makale çalışma alanı kabul olasılığı ve "dergiye uygun" hükmü
  vermez.** Dergi kuralları doğrulanmıyor; yalnızca kullanıcının kontrol
  tarihi tutulur ve eskidikçe hatırlatılır (`lib/makale/`).
