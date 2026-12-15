import { createHash } from "node:crypto";

/*
  TEST PDF ÜRETİCİSİ (Verified Sources, Faz 1B). Gerçek pdfjs'nin
  ayrıştırdığı, elle kurulmuş küçük PDF'ler: sayfa metni, meta veri
  (Title, Subject) ve isteğe bağlı RC4 şifreleme (Standart güvenlik
  işleyicisi, R2/40 bit). Dış dosya ya da ağ yok; testler hangi baytı
  doğruladığını görebilsin diye kod içinde.
  Metin WinAnsi (Helvetica) ile yazılır: yalnızca ASCII güvenli.
*/

export type PdfTanimi = {
  sayfalar: string[][];
  baslik?: string;
  konu?: string;
  /** Kullanıcı parolası: verilirse PDF şifrelenir (açmak için parola gerekir). */
  parola?: string;
};

const DOLGU = Buffer.from("28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a", "hex");

function rc4(anahtar: Buffer, veri: Buffer): Buffer {
  const s = Array.from({ length: 256 }, (_, i) => i);
  let j = 0;
  for (let i = 0; i < 256; i++) {
    j = (j + s[i] + anahtar[i % anahtar.length]) & 0xff;
    [s[i], s[j]] = [s[j], s[i]];
  }
  const cikti = Buffer.alloc(veri.length);
  let i = 0;
  j = 0;
  for (let k = 0; k < veri.length; k++) {
    i = (i + 1) & 0xff;
    j = (j + s[i]) & 0xff;
    [s[i], s[j]] = [s[j], s[i]];
    cikti[k] = veri[k] ^ s[(s[i] + s[j]) & 0xff];
  }
  return cikti;
}

const md5 = (...parcalar: Buffer[]) => createHash("md5").update(Buffer.concat(parcalar)).digest();
const dolgulu = (p: string) => Buffer.concat([Buffer.from(p, "latin1"), DOLGU]).subarray(0, 32);

const kacis = (s: string) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

export function pdfUret(t: PdfTanimi): Uint8Array {
  const kimlik = createHash("md5").update(JSON.stringify(t)).digest();
  let anahtar: Buffer | null = null;
  let sifreSozlugu = "";
  if (t.parola !== undefined) {
    const P = -44;
    const oAnahtar = md5(dolgulu(`${t.parola}-sahip`)).subarray(0, 5);
    const O = rc4(oAnahtar, dolgulu(t.parola));
    const pBayt = Buffer.alloc(4);
    pBayt.writeInt32LE(P);
    anahtar = md5(dolgulu(t.parola), O, pBayt, kimlik).subarray(0, 5);
    const U = rc4(anahtar, DOLGU);
    sifreSozlugu = `<< /Filter /Standard /V 1 /R 2 /O <${O.toString("hex")}> /U <${U.toString("hex")}> /P ${P} >>`;
  }
  const nesneAnahtari = (no: number) => {
    const ek = Buffer.from([no & 0xff, (no >> 8) & 0xff, (no >> 16) & 0xff, 0, 0]);
    return md5(anahtar!, ek).subarray(0, 10);
  };
  const dize = (no: number, s: string) => (anahtar ? `<${rc4(nesneAnahtari(no), Buffer.from(s, "latin1")).toString("hex")}>` : `(${kacis(s)})`);

  const nesneler: (string | ((no: number) => Buffer))[] = [];
  const ekle = (n: string | ((no: number) => Buffer)) => (nesneler.push(n), nesneler.length);
  const katalog = ekle("");
  const sayfalarNo = ekle("");
  const yazi = ekle("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const sayfaNolari: number[] = [];
  for (const satirlar of t.sayfalar) {
    const icerik = ["BT", "/F1 11 Tf", "50 760 Td", "14 TL", ...satirlar.map((s) => `(${kacis(s)}) Tj T*`), "ET"].join("\n");
    const akis = ekle((no) => {
      const govde = anahtar ? rc4(nesneAnahtari(no), Buffer.from(icerik, "latin1")) : Buffer.from(icerik, "latin1");
      return Buffer.concat([Buffer.from(`<< /Length ${govde.length} >>\nstream\n`, "latin1"), govde, Buffer.from("\nendstream", "latin1")]);
    });
    sayfaNolari.push(ekle(`<< /Type /Page /Parent ${sayfalarNo} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${yazi} 0 R >> >> /Contents ${akis} 0 R >>`));
  }
  nesneler[katalog - 1] = `<< /Type /Catalog /Pages ${sayfalarNo} 0 R >>`;
  nesneler[sayfalarNo - 1] = `<< /Type /Pages /Kids [${sayfaNolari.map((n) => `${n} 0 R`).join(" ")}] /Count ${sayfaNolari.length} >>`;
  const bilgiNo = nesneler.length + 1;
  nesneler.push((no) => Buffer.from(`<< ${t.baslik ? `/Title ${dize(no, t.baslik)}` : ""} ${t.konu ? `/Subject ${dize(no, t.konu)}` : ""} /Producer ${dize(no, "ArvoLab test")} >>`, "latin1"));
  let sifreNo = 0;
  if (sifreSozlugu) sifreNo = (nesneler.push(sifreSozlugu), nesneler.length);

  const parcalar: Buffer[] = [Buffer.from("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", "latin1")];
  let konum = parcalar[0].length;
  const konumlar: number[] = [];
  nesneler.forEach((n, i) => {
    const no = i + 1;
    const govde = typeof n === "string" ? Buffer.from(n, "latin1") : n(no);
    const parca = Buffer.concat([Buffer.from(`${no} 0 obj\n`, "latin1"), govde, Buffer.from("\nendobj\n", "latin1")]);
    konumlar.push(konum);
    parcalar.push(parca);
    konum += parca.length;
  });
  const xref = [`xref\n0 ${nesneler.length + 1}\n0000000000 65535 f \n`, ...konumlar.map((k) => `${String(k).padStart(10, "0")} 00000 n \n`)].join("");
  const kimlikHex = kimlik.toString("hex");
  const trailer = `trailer\n<< /Size ${nesneler.length + 1} /Root ${katalog} 0 R /Info ${bilgiNo} 0 R /ID [<${kimlikHex}> <${kimlikHex}>]${sifreNo ? ` /Encrypt ${sifreNo} 0 R` : ""} >>\nstartxref\n${konum}\n%%EOF\n`;
  parcalar.push(Buffer.from(xref + trailer, "latin1"));
  return new Uint8Array(Buffer.concat(parcalar));
}

/* Bir makale düzeni: 1. sayfa başlık/yazar/DOI/özet, gövde sayfaları, son sayfa kaynakça. */
export type MakaleTanimi = {
  baslik: string;
  yazarlar: string[];
  yil: number;
  doi?: string;
  dergi?: string;
  govdeSayfasi?: number;
  kaynakca?: string[];
  metaBaslik?: string;
  parola?: string;
};

export function makalePdf(m: MakaleTanimi): Uint8Array {
  const ilk = [
    m.dergi ?? "Journal of Test Studies",
    `Vol. 12 (${m.yil}) pp. 1-20`,
    m.doi ? `https://doi.org/${m.doi}` : "",
    "",
    m.baslik,
    m.yazarlar.join(", "),
    "",
    "Abstract",
    "This study examines the questions described in the title using a mixed methods design with survey and interview data collected",
    "from participants across several institutions. Results indicate meaningful differences and the implications are discussed.",
    "Keywords: research design, analysis, evidence",
  ];
  const govde = Array.from({ length: m.govdeSayfasi ?? 4 }, (_, i) => [
    `${i + 1}. Section heading`,
    "The body of the article continues with the literature review, the method, the findings and the discussion of the results.",
    "Participants completed the instruments and the data were analysed with appropriate statistical procedures and checks.",
    "Further paragraphs elaborate on reliability, validity and the limitations of the present study in considerable detail.",
  ]);
  const son = ["References", ...(m.kaynakca ?? ["Smith, J. (2019). An earlier study. Journal of Prior Work, 3(2), 10-20."])];
  return pdfUret({ sayfalar: [ilk.filter((s) => s !== undefined), ...govde, son], baslik: m.metaBaslik, parola: m.parola });
}
