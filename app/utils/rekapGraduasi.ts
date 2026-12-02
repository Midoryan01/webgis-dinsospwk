/**
 * app/utils/rekapGraduasi.ts
 *
 * SATU-SATUNYA tempat perhitungan rekap Potensi Graduasi per wilayah
 * (kelurahan/desa maupun kecamatan). Fungsi murni (tanpa database), jadi bisa
 * dipakai berulang di server (API, lib/rekapGraduasi.ts) maupun client (peta).
 *
 * Aturan:
 *  - total            = jumlah seluruh warga di wilayah (termasuk yang kategorinya kosong).
 *  - kategoriDominan  = kategori dengan jumlah warga TERBANYAK.
 *  - Seri (jumlah sama) → prioritas Tinggi > Sedang > Rendah.
 *  - Tidak ada warga berkategori → "Tidak Ada Data" (skor -1).
 *  - Rekap kecamatan = penjumlahan rekap seluruh desanya (bukan rata-rata dominan desa).
 */

export type KategoriGraduasi = "Rendah" | "Sedang" | "Tinggi";
export type KategoriDominan = KategoriGraduasi | "Tidak Ada Data";

/** Skor untuk pewarnaan peta choropleth. */
export const SKOR_KATEGORI: Record<KategoriGraduasi, number> = { Rendah: 0, Sedang: 50, Tinggi: 100 };

/** Urutan tie-break: index lebih besar = prioritas lebih tinggi saat jumlah sama. */
const PRIORITAS: KategoriGraduasi[] = ["Rendah", "Sedang", "Tinggi"];

export interface JumlahKategori {
  totalRendah: number;
  totalSedang: number;
  totalTinggi: number;
}

export interface RekapGraduasi extends JumlahKategori {
  /** Jumlah seluruh warga di wilayah (termasuk kategori kosong). */
  total: number;
  kategoriDominan: KategoriDominan;
  /** 0 / 50 / 100, atau -1 jika tidak ada data. */
  skorDominan: number;
  /** Jumlah warga pada kategori dominan. */
  jumlahDominan: number;
  /** Persentase kategori dominan terhadap total warga (0–100, dibulatkan). */
  persenDominan: number;
}

/** Rekap dari jumlah per kategori. `total` default = Rendah + Sedang + Tinggi. */
export function rekapDariJumlah(j: JumlahKategori, total?: number): RekapGraduasi {
  const jumlah: Record<KategoriGraduasi, number> = {
    Rendah: j.totalRendah,
    Sedang: j.totalSedang,
    Tinggi: j.totalTinggi,
  };
  const totalWarga = total ?? j.totalRendah + j.totalSedang + j.totalTinggi;

  let dominan: KategoriGraduasi | null = null;
  for (const k of PRIORITAS) {
    if (jumlah[k] > 0 && (dominan === null || jumlah[k] >= jumlah[dominan])) dominan = k; // ">=" → prioritas lebih tinggi menang saat seri
  }

  const jumlahDominan = dominan ? jumlah[dominan] : 0;
  return {
    ...j,
    total: totalWarga,
    kategoriDominan: dominan ?? "Tidak Ada Data",
    skorDominan: dominan ? SKOR_KATEGORI[dominan] : -1,
    jumlahDominan,
    persenDominan: totalWarga > 0 ? Math.round((jumlahDominan / totalWarga) * 100) : 0,
  };
}

/** Rekap dari daftar warga (dipakai untuk satu desa). */
export function rekapDariWarga(warga: { kategoriGraduasi: string }[]): RekapGraduasi {
  const j: JumlahKategori = { totalRendah: 0, totalSedang: 0, totalTinggi: 0 };
  for (const w of warga) {
    if (w.kategoriGraduasi === "Rendah") j.totalRendah++;
    else if (w.kategoriGraduasi === "Sedang") j.totalSedang++;
    else if (w.kategoriGraduasi === "Tinggi") j.totalTinggi++;
  }
  return rekapDariJumlah(j, warga.length);
}

/** Gabungkan beberapa rekap (mis. semua desa dalam satu kecamatan) menjadi satu rekap. */
export function gabungRekap(list: RekapGraduasi[]): RekapGraduasi {
  const j: JumlahKategori = { totalRendah: 0, totalSedang: 0, totalTinggi: 0 };
  let total = 0;
  for (const r of list) {
    j.totalRendah += r.totalRendah;
    j.totalSedang += r.totalSedang;
    j.totalTinggi += r.totalTinggi;
    total += r.total;
  }
  return rekapDariJumlah(j, total);
}

/** Teks ringkas untuk tooltip/legenda, mis. "Tinggi — 120 dari 200 warga (60%)". */
export function formatDominan(r: RekapGraduasi | undefined): string {
  if (!r || r.kategoriDominan === "Tidak Ada Data") return "Tidak ada data";
  return `${r.kategoriDominan} — ${r.jumlahDominan} dari ${r.total} warga (${r.persenDominan}%)`;
}

/** Teks rincian per kategori, mis. "Rendah 30 · Sedang 50 · Tinggi 120". */
export function formatRincian(r: RekapGraduasi | undefined): string {
  if (!r) return "";
  return `Rendah ${r.totalRendah} · Sedang ${r.totalSedang} · Tinggi ${r.totalTinggi}`;
}

// ─── Rekap komponen PKH (AUD, SD, SMP, SMA, Disabilitas, Lansia) ────────────

export const KOMPONEN_LIST = ["aud", "sd", "smp", "sma", "disabilitas", "lansia"] as const;
export type KomponenKey = (typeof KOMPONEN_LIST)[number];
export const KOMPONEN_LABEL: Record<KomponenKey, string> = {
  aud: "AUD", sd: "SD", smp: "SMP", sma: "SMA", disabilitas: "Disabilitas", lansia: "Lansia",
};

export interface JumlahKomponen {
  /** Jumlah jiwa = penjumlahan nilai kolom komponen (mis. total anak AUD). */
  jumlah: number;
  /** Jumlah KPM/keluarga yang memiliki komponen ini (nilai > 0). */
  kpm: number;
}
export type RekapKomponen = Record<KomponenKey, JumlahKomponen>;

export const komponenKosong = (): RekapKomponen =>
  Object.fromEntries(KOMPONEN_LIST.map(k => [k, { jumlah: 0, kpm: 0 }])) as RekapKomponen;

/** Total tiap komponen dari daftar warga (dipakai untuk satu desa). */
export function rekapKomponenDariWarga(warga: Partial<Record<KomponenKey, unknown>>[]): RekapKomponen {
  const r = komponenKosong();
  for (const w of warga) {
    for (const k of KOMPONEN_LIST) {
      const v = Number(w[k]) || 0;
      if (v > 0) { r[k].jumlah += v; r[k].kpm += 1; }
    }
  }
  return r;
}

/** Gabungkan rekap komponen beberapa desa (untuk kecamatan). */
export function gabungRekapKomponen(list: RekapKomponen[]): RekapKomponen {
  const r = komponenKosong();
  for (const item of list) {
    for (const k of KOMPONEN_LIST) { r[k].jumlah += item[k].jumlah; r[k].kpm += item[k].kpm; }
  }
  return r;
}

// ─── Ringkasan kecamatan (panel saat kecamatan diklik di peta) ───────────────

export interface RingkasanDesa {
  desa: string;
  rekap: RekapGraduasi;
}

/** Ringkasan satu desa/kelurahan (angka agregat, tanpa data pribadi). */
export interface RingkasanDesaAgregat {
  rekap: RekapGraduasi;
  komponen: RekapKomponen;
}

export interface RingkasanKecamatan {
  kecamatan: string;
  /** Rekap seluruh kecamatan (gabungan semua desa). */
  rekap: RekapGraduasi;
  /** Total komponen PKH seluruh kecamatan. */
  komponen: RekapKomponen;
  /** Rekap tiap desa di kecamatan ini, termasuk desa tanpa data (total 0). */
  desa: RingkasanDesa[];
}

/** Rekap kosong untuk wilayah tanpa data warga. */
export const REKAP_KOSONG: RekapGraduasi = rekapDariJumlah({ totalRendah: 0, totalSedang: 0, totalTinggi: 0 }, 0);

/**
 * Susun ringkasan kecamatan dari daftar nama desa + fungsi pengambil rekap per desa.
 * Rekap kecamatan dihitung ulang dari rekap desa (gabungRekap) agar selalu konsisten dengan tabel.
 */
export function buatRingkasanKecamatan(
  kecamatan: string,
  namaDesa: string[],
  getRekapDesa: (desa: string) => RekapGraduasi | undefined,
  /** Total komponen per desa (agregat dari /api/map-data — tidak butuh daftar warga). */
  getKomponenDesa: (desa: string) => RekapKomponen | undefined,
): RingkasanKecamatan {
  const desa = namaDesa.map(d => ({ desa: d, rekap: getRekapDesa(d) ?? REKAP_KOSONG }));
  const komponen = gabungRekapKomponen(namaDesa.map(d => getKomponenDesa(d) ?? komponenKosong()));
  return { kecamatan, rekap: gabungRekap(desa.map(d => d.rekap)), komponen, desa };
}
