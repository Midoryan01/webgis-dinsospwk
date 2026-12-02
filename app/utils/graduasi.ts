/**
 * app/utils/graduasi.ts
 *
 * Rumus Potensi Graduasi otomatis — SATU-SATUNYA sumber rumus, dipakai di:
 *  - preview import Excel (client) & API import (server)
 *  - form Tambah/Edit warga (client) & API POST/PUT warga (server)
 *
 * Setara dengan rumus Excel (kolom D..I = AUD, SD, SMP, SMA, DISABILITAS, LANSIA):
 *   =IF(OR(D2>0;E2>0);"Rendah";IF(OR(F2>0;H2>0);"Sedang";IF(OR(G2>0;I2>0);"Tinggi";"")))
 *
 * Urutan cek penting: AUD/SD diperiksa lebih dulu, jadi warga dengan SD=1 & Lansia=1 → "Rendah".
 */

export type KategoriGraduasiHasil = "Rendah" | "Sedang" | "Tinggi" | "";

export interface KomponenPKH {
  aud: unknown;
  sd: unknown;
  smp: unknown;
  sma: unknown;
  disabilitas: unknown;
  lansia: unknown;
}

const ada = (v: unknown) => (Number(v) || 0) > 0;

/** Hitung kategori graduasi dari komponen PKH. "" jika semua komponen 0. */
export function hitungKategoriGraduasi(k: KomponenPKH): KategoriGraduasiHasil {
  if (ada(k.aud) || ada(k.sd)) return "Rendah";
  if (ada(k.smp) || ada(k.disabilitas)) return "Sedang";
  if (ada(k.sma) || ada(k.lansia)) return "Tinggi";
  return "";
}
