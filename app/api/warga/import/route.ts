// app/api/warga/import/route.ts
// Import massal data warga dari preview Excel (tab Import di Admin › Penerima).
//
// Aturan validasi (sama dengan preview di client):
//  ERROR (seluruh import ditolak 400, baris bermasalah disebutkan):
//   - Nama kosong.
//   - PRD F4: pasangan Kecamatan + Desa harus ada di data master wilayah
//     (app/data/wilayahMaster.json). Kecamatan/desa di luar master tidak dibuat otomatis.
//  PERINGATAN (tetap disimpan, diberi highlight di tab Daftar):
//   - Semua komponen PKH kosong/0, Alamat kosong.
//   - Kategori Graduasi kosong/tidak dikenali → disimpan "" (tidak dihitung di rekap graduasi).

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyToken } from "@/lib/auth";
import { hitungDanSimpanRekapDesa } from "@/lib/rekapGraduasi";
import { getOrCreateDesaIds } from "@/lib/wilayahDb";
import { resolveWilayah } from "@/app/utils/wilayah";
import { desaKey } from "@/app/utils/mapUtils";
import type { Prisma } from "@prisma/client";

const KATEGORI_VALID = ["Rendah", "Sedang", "Tinggi"];

/** Susun pesan error "N baris ditolak karena ...: #1 NAMA, #2 NAMA, ..." */
function pesanBarisDitolak(alasan: string, daftar: { baris: number; nama: string; detail?: string }[]) {
  const contoh = daftar
    .slice(0, 5)
    .map(d => `#${d.baris} ${d.nama || "(tanpa nama)"}${d.detail ? ` (${d.detail})` : ""}`)
    .join(", ");
  return `${daftar.length} baris ditolak karena ${alasan}: ${contoh}${daftar.length > 5 ? ", ..." : ""}.`;
}

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get("sig_session")?.value;
    if (!token) {
      return NextResponse.json({ error: "Sesi tidak valid. Silakan login terlebih dahulu." }, { status: 401 });
    }
    const session = await verifyToken(token);
    if (!session || (session.role !== "operator" && session.role !== "administrator")) {
      return NextResponse.json({ error: "Akses ditolak. Perlu peran operator atau administrator." }, { status: 403 });
    }

    const body = await req.json();
    const { wargaList } = body as { wargaList: any[] };

    if (!Array.isArray(wargaList) || wargaList.length === 0) {
      return NextResponse.json({ error: "Data yang dikirimkan tidak valid atau kosong." }, { status: 400 });
    }

    const rows = wargaList.map((row) => ({
      kecamatan: String(row.kecamatan ?? "").trim(),
      desa: String(row.desa ?? "").trim(),
      nama: String(row.nama ?? "").trim(),
      alamat: String(row.alamat ?? "").trim(),
      aud: Number(row.aud) || 0,
      sd: Number(row.sd) || 0,
      smp: Number(row.smp) || 0,
      sma: Number(row.sma) || 0,
      disabilitas: Number(row.disabilitas) || 0,
      lansia: Number(row.lansia) || 0,
      // Hanya Rendah/Sedang/Tinggi yang diterima; selain itu disimpan kosong (PERINGATAN).
      kategoriGraduasi: KATEGORI_VALID.includes(String(row.kategoriGraduasi)) ? String(row.kategoriGraduasi) : "",
    }));

    // ── ERROR: nama wajib diisi
    const barisTanpaNama = rows
      .map((r, i) => ({ baris: i + 1, nama: r.nama }))
      .filter(r => !r.nama);
    if (barisTanpaNama.length > 0) {
      return NextResponse.json(
        { error: pesanBarisDitolak("nama kosong", barisTanpaNama) },
        { status: 400 },
      );
    }

    // ── PRD F4: cocokkan pasangan kecamatan + desa dengan data master
    const barisWilayahSalah: { baris: number; nama: string; detail: string }[] = [];
    rows.forEach((r, i) => {
      const hasil = resolveWilayah(r.kecamatan, r.desa);
      if (hasil.ok) {
        r.kecamatan = hasil.kecamatan; // ejaan resmi master
        r.desa = hasil.desa;
      } else {
        barisWilayahSalah.push({ baris: i + 1, nama: r.nama, detail: hasil.error });
      }
    });
    if (barisWilayahSalah.length > 0) {
      return NextResponse.json(
        { error: pesanBarisDitolak("kecamatan/desa tidak cocok dengan data wilayah", barisWilayahSalah) },
        { status: 400 },
      );
    }

    // ── Cari / buat Desa per pasangan (kecamatan, desa) → "kec::desa" → desaId
    const desaIdMap = await getOrCreateDesaIds(rows);
    const desaIdOf = (r: { kecamatan: string; desa: string }) => desaIdMap.get(desaKey(r.kecamatan, r.desa))!;

    const desaIdTerlibat = [...new Set(rows.map(desaIdOf))];
    const wargaAda = await prisma.warga.findMany({
      where: { desaId: { in: desaIdTerlibat } },
      select: { id: true, nama: true, alamat: true, desaId: true },
    });

    const cleanStr = (s: string) =>
      (s || "")
        .toLowerCase()
        .replace(/[\.\,\-\/\\]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    // Map berbasis desaId + nama + alamat (mencegah tabrakan nama sama di desa yang sama)
    const exactWargaMap = new Map<string, number>();
    // Tracking frekuensi nama per desa
    const nameCountPerDesa = new Map<string, number>();
    const singleNameMap = new Map<string, number>();

    for (const w of wargaAda) {
      const exactKey = `${w.desaId}::${cleanStr(w.nama)}::${cleanStr(w.alamat)}`;
      exactWargaMap.set(exactKey, w.id);

      const nameKey = `${w.desaId}::${cleanStr(w.nama)}`;
      nameCountPerDesa.set(nameKey, (nameCountPerDesa.get(nameKey) || 0) + 1);
      singleNameMap.set(nameKey, w.id);
    }

    const toCreate: Prisma.WargaCreateManyInput[] = [];
    const toUpdate: { id: number; data: any }[] = [];
    const affectedDesaIds = new Set<number>();
    const usedExistingIds = new Set<number>();

    for (const row of rows) {
      const desaId = desaIdOf(row);
      affectedDesaIds.add(desaId);

      const exactKey = `${desaId}::${cleanStr(row.nama)}::${cleanStr(row.alamat)}`;
      const nameKey = `${desaId}::${cleanStr(row.nama)}`;

      let existingId: number | undefined = undefined;

      // 1. Cek kecocokan persis: desaId + nama + alamat
      if (exactWargaMap.has(exactKey)) {
        const candidateId = exactWargaMap.get(exactKey)!;
        if (!usedExistingIds.has(candidateId)) {
          existingId = candidateId;
        }
      }

      // 2. Fallback: hanya jika nama tersebut BENAR-BENAR UNIK (hanya ada 1 orang dengan nama itu di desa tersebut)
      //    Jika ada lebih dari 1 orang dengan nama itu (misal ada dua "NENI"), JANGAN fallback ke nama saja agar tidak tertukar!
      if (!existingId && (nameCountPerDesa.get(nameKey) === 1)) {
        const candidateId = singleNameMap.get(nameKey)!;
        if (!usedExistingIds.has(candidateId)) {
          existingId = candidateId;
        }
      }

      const data = {
        alamat: row.alamat,
        aud: row.aud,
        sd: row.sd,
        smp: row.smp,
        sma: row.sma,
        disabilitas: row.disabilitas,
        lansia: row.lansia,
        kategoriGraduasi: row.kategoriGraduasi,
      };

      if (existingId) {
        usedExistingIds.add(existingId);
        toUpdate.push({ id: existingId, data });
      } else {
        toCreate.push({ nama: row.nama, desaId, ...data });
      }
    }

    if (toCreate.length > 0) {
      await prisma.warga.createMany({ data: toCreate });
    }

    if (toUpdate.length > 0) {
      await prisma.$transaction(
        toUpdate.map((u) => prisma.warga.update({ where: { id: u.id }, data: u.data })),
        { timeout: 30_000 }
      );
    }

    await Promise.all([...affectedDesaIds].map((id) => hitungDanSimpanRekapDesa(id)));

    return NextResponse.json({
      success: true,
      count: rows.length,
      created: toCreate.length,
      updated: toUpdate.length,
    });
  } catch (err: any) {
    console.error("[WARGA_IMPORT] Error:", err);
    return NextResponse.json({ error: `${err.message || err}` }, { status: 500 });
  }
}
