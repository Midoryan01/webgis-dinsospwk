import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyToken } from "@/lib/auth";
import { desaKey, normalizeWilayahName } from "@/app/utils/mapUtils";
import {
  gabungRekap,
  gabungRekapKomponen,
  rekapDariWarga,
  rekapKomponenDariWarga,
  type RekapGraduasi,
  type RekapKomponen,
} from "@/app/utils/rekapGraduasi";

/**
 * GET /api/map-data — dipakai peta publik (/map) dan dashboard admin.
 *
 * Privasi (EVALUASI H2):
 *  - kecamatanStats / desaStats = angka AGREGAT saja (rekap graduasi + total komponen) → publik.
 *  - masyarakat = daftar warga per desa (nama, alamat) → HANYA dikirim jika request punya sesi login valid.
 *  - isLoggedIn memberi tahu client apakah daftar warga tersedia.
 */
export async function GET(req: NextRequest) {
  try {
    const token = req.cookies.get("sig_session")?.value;
    const isLoggedIn = token ? (await verifyToken(token)) !== null : false;

    // Ambil kecamatan → desa → warga dalam satu query. Rekap graduasi dihitung langsung dari
    // data warga dengan app/utils/rekapGraduasi.ts (sumber rumus yang sama dengan tabel rekap DB).
    const kecamatans = await prisma.kecamatan.findMany({
      include: {
        desa: {
          include: {
            warga: {
              select: {
                id: true,
                nama: true,
                alamat: true,
                aud: true,
                sd: true,
                smp: true,
                sma: true,
                disabilitas: true,
                lansia: true,
                kategoriGraduasi: true,
              },
            },
          },
        },
      },
    });

    // stats = RekapGraduasi + `jumlah` (alias total, dipakai peta & dashboard) + total komponen
    type Stat = RekapGraduasi & { jumlah: number; komponen: RekapKomponen };
    const kecamatanStats: Record<string, Stat> = {};
    const desaStats: Record<string, Stat> = {};
    const masyarakat: Record<string, any[]> = {};

    for (const kec of kecamatans) {
      const rekapDesaList: RekapGraduasi[] = [];
      const komponenDesaList: RekapKomponen[] = [];

      for (const d of kec.desa) {
        const rekap = rekapDariWarga(d.warga);
        const komponen = rekapKomponenDariWarga(d.warga);
        rekapDesaList.push(rekap);
        komponenDesaList.push(komponen);

        // Key = pasangan kecamatan::desa (PRD F4) — nama desa saja tidak unik.
        const key = desaKey(kec.nama, d.nama);
        desaStats[key] = { ...rekap, jumlah: rekap.total, komponen };
        if (isLoggedIn) masyarakat[key] = d.warga;
      }

      // Rekap kecamatan = gabungan seluruh desanya
      const rekapKec = gabungRekap(rekapDesaList);
      kecamatanStats[normalizeWilayahName(kec.nama)] = {
        ...rekapKec,
        jumlah: rekapKec.total,
        komponen: gabungRekapKomponen(komponenDesaList),
      };
    }

    return NextResponse.json(
      { kecamatanStats, desaStats, masyarakat, isLoggedIn },
      // Respons berbeda per sesi → jangan di-cache bersama
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err: any) {
    console.error("[MAP_DATA_API] Error:", err);
    return NextResponse.json({ error: "Terjadi kesalahan server saat memuat data peta." }, { status: 500 });
  }
}
