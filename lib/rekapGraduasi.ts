// lib/rekapGraduasi.ts
// Service untuk menghitung & menyimpan Rekap Graduasi per Desa/Kelurahan.
//
// PENTING: field di sini disesuaikan dengan schema.prisma AKTUAL kamu saat ini
// (model RekapGraduasiDesa: totalRendah, totalSedang, totalTinggi,
// kategoriDominan, skorDominan) — BUKAN nama field versi sebelumnya.

import { prisma } from "./prisma";
import { rekapDariJumlah, type KategoriGraduasi } from "@/app/utils/rekapGraduasi";

export type { KategoriGraduasi };

interface HasilRekap {
  desaId: number;
  kategoriDominan: KategoriGraduasi | "Tidak Ada Data";
  skorDominan: number;
  totalRendah: number;
  totalSedang: number;
  totalTinggi: number;
}

/**
 * Menghitung rekap graduasi untuk satu Desa (tanpa menyimpan ke DB).
 * Aturan dominan & tie-break ada di app/utils/rekapGraduasi.ts (dipakai bersama peta).
 */
export async function hitungRekapDesa(desaId: number): Promise<HasilRekap> {
  const grouped = await prisma.warga.groupBy({
    by: ["kategoriGraduasi"],
    where: { desaId },
    _count: { kategoriGraduasi: true },
  });

  const jumlah = { totalRendah: 0, totalSedang: 0, totalTinggi: 0 };
  for (const row of grouped) {
    if (row.kategoriGraduasi === "Rendah") jumlah.totalRendah = row._count.kategoriGraduasi;
    else if (row.kategoriGraduasi === "Sedang") jumlah.totalSedang = row._count.kategoriGraduasi;
    else if (row.kategoriGraduasi === "Tinggi") jumlah.totalTinggi = row._count.kategoriGraduasi;
  }

  const rekap = rekapDariJumlah(jumlah);
  return {
    desaId,
    kategoriDominan: rekap.kategoriDominan,
    skorDominan: rekap.skorDominan,
    ...jumlah,
  };
}

/**
 * Menghitung rekap satu Desa lalu langsung upsert ke tabel RekapGraduasiDesa.
 * INI yang harus dipanggil di API import, bukan `hitungRekapDesa` saja.
 */
export async function hitungDanSimpanRekapDesa(desaId: number) {
  const hasil = await hitungRekapDesa(desaId);

  return prisma.rekapGraduasiDesa.upsert({
    where: { desaId },
    create: {
      desaId: hasil.desaId,
      kategoriDominan: hasil.kategoriDominan,
      skorDominan: hasil.skorDominan,
      totalRendah: hasil.totalRendah,
      totalSedang: hasil.totalSedang,
      totalTinggi: hasil.totalTinggi,
    },
    update: {
      kategoriDominan: hasil.kategoriDominan,
      skorDominan: hasil.skorDominan,
      totalRendah: hasil.totalRendah,
      totalSedang: hasil.totalSedang,
      totalTinggi: hasil.totalTinggi,
    },
  });
}

/**
 * Menghitung ulang rekap untuk SEMUA Desa. Cocok untuk cron job atau
 * tombol "Hitung Ulang Semua" di admin panel.
 */
export async function hitungUlangSemuaDesa() {
  const semuaDesa = await prisma.desa.findMany({ select: { id: true } });
  const hasil = [];
  for (const desa of semuaDesa) {
    hasil.push(await hitungDanSimpanRekapDesa(desa.id));
  }
  return hasil;
}