// lib/wilayahDb.ts
// Cari / buat record Kecamatan & Desa berdasarkan PASANGAN kecamatan + desa (PRD F4).
// Pemanggil WAJIB memvalidasi pasangan lebih dulu dengan resolveWilayah()
// (app/utils/wilayah.ts) dan mengirim nama resmi hasil resolve.

import { prisma } from "./prisma";
import { desaKey } from "@/app/utils/mapUtils";

/**
 * Kembalikan id Desa untuk pasangan (kecamatan, desa); dibuat jika belum ada.
 * Pencocokan nama di MySQL (collation *_ci) tidak peka huruf besar/kecil.
 */
export async function getOrCreateDesaId(kecamatan: string, desa: string): Promise<number> {
  const kec =
    (await prisma.kecamatan.findFirst({ where: { nama: kecamatan } })) ??
    (await prisma.kecamatan.create({ data: { nama: kecamatan } }));

  const des =
    (await prisma.desa.findFirst({ where: { nama: desa, kecamatanId: kec.id } })) ??
    (await prisma.desa.create({ data: { nama: desa, kecamatanId: kec.id } }));

  return des.id;
}

/**
 * Versi batch untuk import: kembalikan Map "kec::desa" → desaId.
 * Pasangan yang sama hanya diproses sekali.
 */
export async function getOrCreateDesaIds(
  pairs: { kecamatan: string; desa: string }[],
): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  for (const p of pairs) {
    const key = desaKey(p.kecamatan, p.desa);
    if (result.has(key)) continue;
    result.set(key, await getOrCreateDesaId(p.kecamatan, p.desa));
  }
  return result;
}
