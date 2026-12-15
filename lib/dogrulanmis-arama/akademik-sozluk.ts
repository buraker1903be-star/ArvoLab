/*
  TÜRKÇE ↔ İNGİLİZCE AKADEMİK KAVRAM SÖZLÜĞÜ (Verified Sources, Faz 1D,
  15.12.2026). Konu uyumu (konu-uyumu.ts) ve OpenAlex sorgu genişletmesi
  için. Bilerek küçük ve elle yazılmış: yeni bir AI modeli ya da kredi
  tüketimi yok (ürün sahibi şartı, Faz 1D §7).

  NEDEN: Türkçe sorgu İngilizce başlıklı yayında hiçbir sözcükle
  eşleşmez; "hemşirelik öğrencilerinde kaygı" araması "anxiety in nursing
  students" makalesini ilgisiz sayardı. Her satır bir kavram: Türkçe biçimler
  (`tr`) ve İngilizce karşılıklar (`en`). Çok sözcüklü
  kavramlar ("ruh sağlığı") tek kavramdır; sözcükleri ayrı ayrı sayılmaz.

  Yazım: küçük harf, Türkçe karakterli. Eşleme konu-uyumu.ts'te katlanmış
  (ı→i, ş→s…) ve ek toleranslı yapılır; burada çekimli biçim yazmayın.
  Bir terimi eklemek ilgililiği değiştirir: ölçümü (faz-1d/olcum-1d.mts)
  yeniden koşun.
*/

/** Bir kavramın Türkçe ve İngilizce biçimleri (eş anlamlılar dahil). */
export type Kavram = { tr: readonly string[]; en: readonly string[] };

export const AKADEMIK_SOZLUK: readonly Kavram[] = [
  // Sağlık ve hemşirelik
  { tr: ["hemşirelik", "hemşire"], en: ["nursing", "nurse"] },
  { tr: ["öğrenci"], en: ["student", "undergraduate"] },
  { tr: ["kaygı", "anksiyete"], en: ["anxiety"] },
  { tr: ["depresyon"], en: ["depression", "depressive"] },
  { tr: ["stres"], en: ["stress"] },
  { tr: ["tükenmişlik"], en: ["burnout"] },
  { tr: ["ruh sağlığı"], en: ["mental health", "psychological well-being"] },
  { tr: ["iyi oluş"], en: ["well-being", "wellbeing"] },
  { tr: ["yaşam kalitesi"], en: ["quality of life"] },
  { tr: ["hasta"], en: ["patient"] },
  { tr: ["hastane"], en: ["hospital"] },
  { tr: ["sağlık"], en: ["health"] },
  { tr: ["halk sağlığı"], en: ["public health"] },
  { tr: ["yoğun bakım"], en: ["intensive care", "icu"] },
  { tr: ["ağrı"], en: ["pain"] },
  { tr: ["diyabet"], en: ["diabetes"] },
  { tr: ["obezite"], en: ["obesity"] },
  { tr: ["kanser"], en: ["cancer", "oncology"] },
  { tr: ["gebelik", "hamilelik"], en: ["pregnancy", "pregnant"] },
  { tr: ["emzirme"], en: ["breastfeeding"] },
  { tr: ["yaşlı"], en: ["elderly", "older adults", "aged"] },
  { tr: ["çocuk"], en: ["child", "children", "pediatric", "paediatric"] },
  { tr: ["ergen"], en: ["adolescent", "adolescence"] },
  { tr: ["uyku"], en: ["sleep"] },
  { tr: ["beslenme"], en: ["nutrition", "diet"] },
  { tr: ["fiziksel aktivite"], en: ["physical activity", "exercise"] },
  { tr: ["covid-19", "pandemi"], en: ["covid", "sars-cov-2", "pandemic", "coronavirus"] },
  { tr: ["aşı"], en: ["vaccine", "vaccination"] },
  { tr: ["sigara"], en: ["smoking", "tobacco"] },
  { tr: ["madde bağımlılığı"], en: ["substance use", "addiction"] },
  { tr: ["bağımlılık"], en: ["addiction", "dependence"] },
  { tr: ["empati"], en: ["empathy"] },
  { tr: ["öz yeterlik", "özyeterlik"], en: ["self-efficacy"] },
  { tr: ["dayanıklılık", "psikolojik sağlamlık"], en: ["resilience"] },
  { tr: ["farkındalık"], en: ["mindfulness", "awareness"] },
  { tr: ["sosyal destek"], en: ["social support"] },
  { tr: ["yalnızlık"], en: ["loneliness"] },
  { tr: ["intihar"], en: ["suicide", "suicidal"] },
  { tr: ["şiddet"], en: ["violence"] },
  { tr: ["zorbalık", "akran zorbalığı"], en: ["bullying"] },
  { tr: ["mobbing", "işyerinde psikolojik taciz"], en: ["mobbing", "workplace bullying"] },
  // Eğitim
  { tr: ["eğitim"], en: ["education", "educational", "training"] },
  { tr: ["öğretmen"], en: ["teacher"] },
  { tr: ["öğretim"], en: ["teaching", "instruction"] },
  { tr: ["öğrenme"], en: ["learning"] },
  { tr: ["uzaktan eğitim"], en: ["distance education", "online learning", "e-learning"] },
  { tr: ["akademik başarı"], en: ["academic achievement", "academic performance"] },
  { tr: ["motivasyon"], en: ["motivation"] },
  { tr: ["tutum"], en: ["attitude"] },
  { tr: ["algı"], en: ["perception"] },
  { tr: ["okul"], en: ["school"] },
  { tr: ["üniversite"], en: ["university", "higher education"] },
  { tr: ["müfredat", "öğretim programı"], en: ["curriculum"] },
  { tr: ["matematik"], en: ["mathematics", "math"] },
  { tr: ["fen"], en: ["science"] },
  { tr: ["okuma"], en: ["reading"] },
  { tr: ["yazma"], en: ["writing"] },
  { tr: ["dijital okuryazarlık"], en: ["digital literacy"] },
  { tr: ["yapay zekâ", "yapay zeka"], en: ["artificial intelligence"] },
  { tr: ["makine öğrenmesi"], en: ["machine learning"] },
  { tr: ["derin öğrenme"], en: ["deep learning"] },
  // Sosyal bilimler, işletme
  { tr: ["örgütsel bağlılık"], en: ["organizational commitment"] },
  { tr: ["iş tatmini"], en: ["job satisfaction"] },
  { tr: ["liderlik"], en: ["leadership"] },
  { tr: ["çalışan"], en: ["employee", "worker"] },
  { tr: ["performans"], en: ["performance"] },
  { tr: ["girişimcilik"], en: ["entrepreneurship"] },
  { tr: ["tüketici"], en: ["consumer"] },
  { tr: ["pazarlama"], en: ["marketing"] },
  { tr: ["sosyal medya"], en: ["social media"] },
  { tr: ["internet", "çevrim içi"], en: ["internet", "online"] },
  { tr: ["kadın"], en: ["women", "female"] },
  { tr: ["toplumsal cinsiyet"], en: ["gender"] },
  { tr: ["göç", "mülteci"], en: ["migration", "immigrant", "refugee"] },
  { tr: ["yoksulluk"], en: ["poverty"] },
  { tr: ["sürdürülebilirlik"], en: ["sustainability", "sustainable"] },
  { tr: ["iklim değişikliği"], en: ["climate change"] },
  { tr: ["enerji"], en: ["energy"] },
  { tr: ["yenilenebilir enerji"], en: ["renewable energy"] },
  { tr: ["turizm"], en: ["tourism"] },
  { tr: ["ekonomi"], en: ["economy", "economic"] },
  { tr: ["muhasebe"], en: ["accounting"] },
  { tr: ["finans"], en: ["finance", "financial"] },
  { tr: ["hukuk"], en: ["law", "legal"] },
  { tr: ["siyaset"], en: ["politics", "political"] },
  { tr: ["din"], en: ["religion", "religious"] },
  { tr: ["aile"], en: ["family"] },
  { tr: ["ebeveyn"], en: ["parent", "parental"] },
  // Yöntem
  { tr: ["nitel"], en: ["qualitative"] },
  { tr: ["nicel"], en: ["quantitative"] },
  { tr: ["ölçek"], en: ["scale"] },
  { tr: ["geçerlik"], en: ["validity"] },
  { tr: ["güvenirlik"], en: ["reliability"] },
  { tr: ["meta-analiz"], en: ["meta-analysis"] },
  { tr: ["sistematik derleme"], en: ["systematic review"] },
  { tr: ["kesitsel"], en: ["cross-sectional"] },
  { tr: ["deneysel"], en: ["experimental", "randomized", "randomised"] },
  { tr: ["türkiye", "türk"], en: ["turkey", "turkish"] },
];
