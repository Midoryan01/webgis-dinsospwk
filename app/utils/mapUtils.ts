/**
 * app/utils/mapUtils.ts
 * Utility functions untuk visualisasi peta choropleth.
 */

import type { MetricType } from "@/app/types";

export function normalizeWilayahName(name: string | undefined): string {
  return name?.trim().replace(/\s+/g, " ").toLowerCase() ?? "";
}

/**
 * Key unik desa = pasangan kecamatan + desa (PRD F4).
 * Nama desa saja TIDAK unik (mis. Citalang ada di Kec. Purwakarta & Tegalwaru).
 */
export function desaKey(kecamatan: string | undefined, desa: string | undefined): string {
  return `${normalizeWilayahName(kecamatan)}::${normalizeWilayahName(desa)}`;
}

/**
 * Hitung nilai metrik untuk sebuah record.
 * - "jumlah": mengembalikan jumlah penerima absolut
 * - "graduasi": mengembalikan skor dominan (0, 50, 100)
 */
export function valueFor(record: any | undefined, metric: MetricType): number {
  if (!record || record.jumlah === 0) return -1;
  if (metric === "jumlah") return record.jumlah;
  if (metric === "graduasi") return record.skorDominan ?? -1;
  return -1;
}

/**
 * Hitung quantile breaks untuk klasifikasi choropleth.
 * @param values Array nilai numerik (sudah difilter NaN)
 * @param n Jumlah kelas
 * @returns Array breaks sebanyak n+1 elemen [min, ..., max]
 */
export function quantileBreaks(values: number[], n: number): number[] {
  if (values.length === 0) return Array(n + 1).fill(0);
  const sorted = [...values].sort((a, b) => a - b);
  const breaks: number[] = [sorted[0]];
  for (let i = 1; i <= n; i++) {
    const idx = Math.floor((i / n) * (sorted.length - 1));
    breaks.push(sorted[idx]);
  }
  return breaks;
}

/**
 * Palet warna choropleth — YlOrRd (asli, 5 kelas)
 * Kuning muda (rendah) → merah tua (tinggi) — familiar & intuitif
 */
export const CHOROPLETH_COLORS = [
  "#ffffb2", // kelas 1 — sangat rendah
  "#fecc5c", // kelas 2 — rendah
  "#fd8d3c", // kelas 3 — menengah
  "#f03b20", // kelas 4 — tinggi
  "#bd0026", // kelas 5 — sangat tinggi
] as const;

/**
 * Warna choropleth Potensi Graduasi — SATU sumber untuk peta & legenda (MapLegend.tsx).
 */
export const GRADUASI_COLORS = {
  Rendah: "#22c55e",       // hijau
  Sedang: "#eab308",       // kuning
  Tinggi: "#ef4444",       // merah
  TidakAdaData: "#d4dde8", // abu-abu netral
} as const;

/** Warna stroke layer GeoJSON — solid dan tegas */
export const STROKE_KEC  = "#1e293b" as const; // slate-900 — kecamatan, tebal & gelap
export const STROKE_DESA = "#334155" as const; // slate-700 — desa, lebih tipis

/**
 * Dapatkan warna choropleth untuk nilai tertentu berdasarkan breaks.
 * Mengembalikan abu-abu neutral jika value < 0 (tidak ada data).
 */
export function getColorFor(value: number, breaks: number[], metric?: MetricType): string {
  if (value < 0 || value === undefined) return GRADUASI_COLORS.TidakAdaData;
  if (metric === "graduasi") {
    if (value === 0) return GRADUASI_COLORS.Rendah;
    if (value === 50) return GRADUASI_COLORS.Sedang;
    if (value === 100) return GRADUASI_COLORS.Tinggi;
    return GRADUASI_COLORS.TidakAdaData;
  }
  if (value === 0 || breaks.length < 2) return "#d4dde8"; // no-data color
  for (let i = 0; i < CHOROPLETH_COLORS.length; i++) {
    if (value <= breaks[i + 1]) return CHOROPLETH_COLORS[i];
  }
  return CHOROPLETH_COLORS[CHOROPLETH_COLORS.length - 1];
}
