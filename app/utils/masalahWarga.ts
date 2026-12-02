/**
 * app/utils/masalahWarga.ts
 *
 * Deteksi data warga "bermasalah" (level PERINGATAN): data yang tetap boleh disimpan,
 * tetapi belum lengkap. Dipakai untuk highlight kuning di tabel Data Penerima (admin)
 * dan tabel warga di peta (WargaTable) agar aturannya selalu sama.
 *
 * Dihitung langsung dari data → highlight hilang otomatis setelah data dilengkapi.
 */

export const KOMPONEN_KEYS = ["aud", "sd", "smp", "sma", "disabilitas", "lansia"] as const;
export const KATEGORI_VALID = ["Rendah", "Sedang", "Tinggi"];

/** true jika keenam komponen bernilai 0 / kosong / bukan angka. */
export function isSemuaKomponenKosong(
  data: Partial<Record<(typeof KOMPONEN_KEYS)[number], unknown>>,
): boolean {
  return KOMPONEN_KEYS.every(k => (Number(data[k]) || 0) === 0);
}

/** Daftar alasan data bermasalah, mis. ["Komponen kosong", "Graduasi kosong"]. Kosong = data lengkap. */
export function masalahWarga(
  w: { alamat: string; kategoriGraduasi: string } & Record<(typeof KOMPONEN_KEYS)[number], number>,
): string[] {
  const list: string[] = [];
  const komponenKosong = isSemuaKomponenKosong(w);
  if (komponenKosong) list.push("Komponen kosong");
  // Graduasi dihitung otomatis dari komponen, jadi kosong-nya sudah tercakup "Komponen kosong".
  // Tetap dicek untuk data lama yang komponennya ada tapi kategorinya kosong.
  if (!komponenKosong && !KATEGORI_VALID.includes(w.kategoriGraduasi)) list.push("Graduasi kosong");
  if (!w.alamat?.trim()) list.push("Alamat kosong");
  return list;
}

/** Gaya highlight bersama (kuning). */
export const MASALAH_STYLE = {
  rowBg: "rgba(245, 158, 11, 0.10)",
  rowEdge: "inset 3px 0 0 #f59e0b",
  badgeBg: "rgba(245, 158, 11, 0.18)",
  badgeText: "#b45309",
} as const;
