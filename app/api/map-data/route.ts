import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { desaKey, normalizeWilayahName } from "@/app/utils/mapUtils";

// Helper function to calculate the dominant graduation category with tie-breaker: Tinggi > Sedang > Rendah
function getDominantCategory(rendah: number, sedang: number, tinggi: number) {
  if (rendah === 0 && sedang === 0 && tinggi === 0) {
    return { nama: "Tidak Ada Data", jumlah: 0, skor: -1 };
  }
  const categories = [
    { nama: "Rendah", jumlah: rendah, skor: 0 },
    { nama: "Sedang", jumlah: sedang, skor: 50 },
    { nama: "Tinggi", jumlah: tinggi, skor: 100 },
  ];
  categories.sort((a, b) => {
    if (b.jumlah !== a.jumlah) {
      return b.jumlah - a.jumlah;
    }
    return b.skor - a.skor;
  });
  return categories[0];
}

export async function GET() {
  try {
    // 1. Fetch kecamatan along with their villages, rekap graduasi, and warga details in a single query
    const kecamatans = await prisma.kecamatan.findMany({
      include: {
        desa: {
          include: {
            rekapGraduasi: true,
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

    const kecamatanStats: Record<string, any> = {};
    const desaStats: Record<string, any> = {};
    const masyarakat: Record<string, any[]> = {};

    for (const kec of kecamatans) {
      let kecJumlah = 0;
      let kecTotalRendah = 0;
      let kecTotalSedang = 0;
      let kecTotalTinggi = 0;

      for (const d of kec.desa) {
        let desaTotalRendah = 0;
        let desaTotalSedang = 0;
        let desaTotalTinggi = 0;

        if (d.rekapGraduasi) {
          desaTotalRendah = d.rekapGraduasi.totalRendah;
          desaTotalSedang = d.rekapGraduasi.totalSedang;
          desaTotalTinggi = d.rekapGraduasi.totalTinggi;
        } else {
          // Fallback if rekap is missing
          for (const w of d.warga) {
            if (w.kategoriGraduasi === "Rendah") desaTotalRendah++;
            else if (w.kategoriGraduasi === "Sedang") desaTotalSedang++;
            else if (w.kategoriGraduasi === "Tinggi") desaTotalTinggi++;
          }
        }

        kecJumlah += d.warga.length;
        kecTotalRendah += desaTotalRendah;
        kecTotalSedang += desaTotalSedang;
        kecTotalTinggi += desaTotalTinggi;

        const desaDominant = getDominantCategory(desaTotalRendah, desaTotalSedang, desaTotalTinggi);

        // Key = pasangan kecamatan::desa (PRD F4) — nama desa saja tidak unik.
        const key = desaKey(kec.nama, d.nama);
        desaStats[key] = {
          jumlah: d.warga.length,
          kategoriDominan: desaDominant.nama,
          skorDominan: desaDominant.skor,
        };

        masyarakat[key] = d.warga;
      }

      const kecDominant = getDominantCategory(kecTotalRendah, kecTotalSedang, kecTotalTinggi);

      kecamatanStats[normalizeWilayahName(kec.nama)] = {
        jumlah: kecJumlah,
        kategoriDominan: kecDominant.nama,
        skorDominan: kecDominant.skor,
      };
    }

    return NextResponse.json({
      kecamatanStats,
      desaStats,
      masyarakat,
    });
  } catch (err: any) {
    console.error("[MAP_DATA_API] Error:", err);
    return NextResponse.json({ error: "Terjadi kesalahan server saat memuat data peta." }, { status: 500 });
  }
}
