/**
 * app/utils/komponenColors.ts
 *
 * Sumber tunggal warna kategori graduasi & komponen PKH (PRD F3).
 * Dipakai oleh tabel Data Penerima (admin) dan WargaTable (peta) agar selalu sama.
 *
 *   AUD, SD           → Rendah → hijau
 *   SMP, Disabilitas  → Sedang → kuning/oranye
 *   SMA, Lansia       → Tinggi → merah
 */

export type KategoriGraduasi = "Rendah" | "Sedang" | "Tinggi";

/** Warna teks per kategori graduasi (sama dengan peta: Rendah hijau, Tinggi merah). */
export const KATEGORI_TEXT_COLOR: Record<KategoriGraduasi, string> = {
  Rendah: "#16a34a", // hijau
  Sedang: "#d97706", // kuning/oranye
  Tinggi: "#dc2626", // merah
};

/** Kelompok kategori untuk setiap kolom komponen PKH. */
export const KOMPONEN_KATEGORI = {
  aud: "Rendah",
  sd: "Rendah",
  smp: "Sedang",
  sma: "Tinggi",
  disabilitas: "Sedang",
  lansia: "Tinggi",
} as const satisfies Record<string, KategoriGraduasi>;

export type KomponenKey = keyof typeof KOMPONEN_KATEGORI;

/** Warna teks angka komponen (dipakai jika nilainya > 0). */
export const KOMPONEN_COLOR = Object.fromEntries(
  Object.entries(KOMPONEN_KATEGORI).map(([k, kat]) => [k, KATEGORI_TEXT_COLOR[kat]]),
) as Record<KomponenKey, string>;
