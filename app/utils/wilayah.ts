/**
 * app/utils/wilayah.ts
 *
 * Validasi pasangan Kecamatan + Desa terhadap data master wilayah (PRD F4).
 * Data master: app/data/wilayahMaster.json (dibuat dari public/desa.geojson
 * lewat `node scripts/generate-wilayah-master.js`).
 *
 * Dipakai di client (preview import) dan server (API import / tambah / edit warga),
 * jadi file ini TIDAK boleh memakai modul Node (fs, prisma, dll).
 */

import WILAYAH_MASTER from "@/app/data/wilayahMaster.json";
import { desaKey, normalizeWilayahName } from "@/app/utils/mapUtils";

export interface WilayahPair {
  kecamatan: string;
  desa: string;
}

export type ResolveWilayahResult =
  | { ok: true; kecamatan: string; desa: string }
  | { ok: false; error: string };

const MASTER: WilayahPair[] = WILAYAH_MASTER;

/** "kec::desa" → nama resmi (sesuai GeoJSON) */
const pairByKey = new Map<string, WilayahPair>(MASTER.map(p => [desaKey(p.kecamatan, p.desa), p]));
/** nama desa → semua pasangan dengan nama itu (bisa > 1 kecamatan) */
const pairsByDesa = new Map<string, WilayahPair[]>();
for (const p of MASTER) {
  const k = normalizeWilayahName(p.desa);
  pairsByDesa.set(k, [...(pairsByDesa.get(k) ?? []), p]);
}
const kecamatanNames = new Set(MASTER.map(p => normalizeWilayahName(p.kecamatan)));

/**
 * Cocokkan kecamatan + desa dengan data master.
 * - Kecamatan kosong + nama desa unik  → kecamatan diisi otomatis.
 * - Kecamatan kosong + nama desa ganda → error (kecamatan wajib diisi).
 * - Pasangan tidak ada di master        → error.
 * Jika cocok, nama dikembalikan dalam ejaan resmi master.
 */
export function resolveWilayah(kecamatan: string | undefined, desa: string | undefined): ResolveWilayahResult {
  const kec = (kecamatan ?? "").trim();
  const des = (desa ?? "").trim();
  if (!des) return { ok: false, error: "Desa/Kelurahan tidak boleh kosong." };

  if (!kec) {
    const candidates = pairsByDesa.get(normalizeWilayahName(des)) ?? [];
    if (candidates.length === 1) return { ok: true, ...candidates[0] };
    if (candidates.length > 1) {
      const daftar = candidates.map(c => `Kec. ${c.kecamatan}`).join(" dan ");
      return { ok: false, error: `Kecamatan wajib diisi: Desa "${des}" ada di ${daftar}.` };
    }
    return { ok: false, error: `Desa "${des}" tidak ditemukan di data wilayah Purwakarta.` };
  }

  const pair = pairByKey.get(desaKey(kec, des));
  if (pair) return { ok: true, ...pair };
  if (!kecamatanNames.has(normalizeWilayahName(kec))) {
    return { ok: false, error: `Kecamatan "${kec}" tidak ditemukan di data wilayah Purwakarta.` };
  }
  return { ok: false, error: `Desa "${des}" tidak ditemukan di Kecamatan "${kec}".` };
}
