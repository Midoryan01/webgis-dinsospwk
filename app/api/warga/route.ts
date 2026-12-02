import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { verifyToken } from "@/lib/auth";
import { hitungDanSimpanRekapDesa } from "@/lib/rekapGraduasi";
import { getOrCreateDesaId } from "@/lib/wilayahDb";
import { resolveWilayah } from "@/app/utils/wilayah";
import { hitungKategoriGraduasi } from "@/app/utils/graduasi";

const createWargaSchema = z.object({
  nama: z.string().min(1, "Nama wajib diisi."),
  alamat: z.string().min(1, "Alamat wajib diisi."),
  kecamatan: z.string().min(1, "Kecamatan wajib diisi."),
  desa: z.string().min(1, "Desa wajib diisi."),
  aud: z.coerce.number().default(0),
  sd: z.coerce.number().default(0),
  smp: z.coerce.number().default(0),
  sma: z.coerce.number().default(0),
  disabilitas: z.coerce.number().default(0),
  lansia: z.coerce.number().default(0),
  // Diabaikan — kategori dihitung otomatis dari komponen (hitungKategoriGraduasi)
  kategoriGraduasi: z.string().optional(),
});

export async function GET(req: NextRequest) {
  try {
    // Data warga (nama, alamat) adalah data pribadi → wajib login (EVALUASI H1).
    const token = req.cookies.get("sig_session")?.value;
    const session = token ? await verifyToken(token) : null;
    if (!session) {
      return NextResponse.json({ error: "Sesi tidak valid. Silakan login." }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const pageParam = searchParams.get("page");
    const limitParam = searchParams.get("limit");

    const usePagination = pageParam !== null || limitParam !== null;

    const page = Math.max(1, Number(pageParam) || 1);
    const limit = Math.min(200, Math.max(1, Number(limitParam) || 50));

    const [warga, total] = await Promise.all([
      prisma.warga.findMany({
        include: {
          desa: {
            include: {
              kecamatan: true,
            },
          },
        },
        orderBy: { id: "desc" },
        ...(usePagination
          ? { skip: (page - 1) * limit, take: limit }
          : {}),
      }),
      usePagination ? prisma.warga.count() : Promise.resolve(null),
    ]);

    const formatted = warga.map((w: any) => ({
      id: w.id,
      desaId: w.desaId,
      nama: w.nama,
      alamat: w.alamat,
      aud: w.aud,
      sd: w.sd,
      smp: w.smp,
      sma: w.sma,
      disabilitas: w.disabilitas,
      lansia: w.lansia,
      kategoriGraduasi: w.kategoriGraduasi,
      desa: w.desa.nama,
      kecamatan: w.desa.kecamatan.nama,
    }));

    if (!usePagination) {
      return NextResponse.json(formatted);
    }

    return NextResponse.json({
      data: formatted,
      page,
      limit,
      total,
      totalPages: Math.ceil((total ?? 0) / limit),
    });
  } catch (err: any) {
    console.error("[WARGA_GET] Error:", err);
    return NextResponse.json({ error: "Gagal memuat data warga." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get("sig_session")?.value;
    if (!token) {
      return NextResponse.json({ error: "Sesi tidak valid. Silakan login." }, { status: 401 });
    }
    const session = await verifyToken(token);
    if (!session || (session.role !== "operator" && session.role !== "administrator")) {
      return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
    }

    const body = await req.json();
    const parseResult = createWargaSchema.safeParse(body);

    if (!parseResult.success) {
      const firstError = parseResult.error.issues[0]?.message || "Input tidak valid.";
      return NextResponse.json({ error: firstError }, { status: 400 });
    }

    const {
      nama,
      alamat,
      kecamatan,
      desa,
      aud,
      sd,
      smp,
      sma,
      disabilitas,
      lansia,
    } = parseResult.data;
    const kategoriGraduasi = hitungKategoriGraduasi({ aud, sd, smp, sma, disabilitas, lansia });

    // Resolve Desa berdasarkan PASANGAN kecamatan + desa (PRD F4)
    const wilayah = resolveWilayah(kecamatan, desa);
    if (!wilayah.ok) {
      return NextResponse.json({ error: wilayah.error }, { status: 400 });
    }
    const desaObj = { id: await getOrCreateDesaId(wilayah.kecamatan, wilayah.desa) };

    const warga = await prisma.warga.create({
      data: {
        nama: nama.trim(),
        alamat: alamat.trim(),
        aud,
        sd,
        smp,
        sma,
        disabilitas,
        lansia,
        kategoriGraduasi,
        desaId: desaObj.id,
      },
    });

    await hitungDanSimpanRekapDesa(desaObj.id);

    return NextResponse.json({ success: true, warga });
  } catch (err: any) {
    console.error("[WARGA_POST] Error:", err);
    return NextResponse.json({ error: `Gagal menambahkan data warga: ${err.message || err}` }, { status: 500 });
  }
}