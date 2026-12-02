import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { verifyToken } from "@/lib/auth";
import { hitungDanSimpanRekapDesa } from "@/lib/rekapGraduasi";

const bulkDeleteSchema = z.discriminatedUnion("scope", [
  z.object({
    scope: z.literal("selected"),
    ids: z.array(z.number().int().positive()).min(1).max(10000),
  }),
  z.object({
    scope: z.literal("desa"),
    desaId: z.number().int().positive(),
  }),
]);

type BulkDeletionResult = {
  notFound: boolean;
  deletedCount: number;
  desaIds: number[];
};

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

    const parseResult = bulkDeleteSchema.safeParse(await req.json());
    if (!parseResult.success) {
      return NextResponse.json({ error: "Data penghapusan tidak valid." }, { status: 400 });
    }

    const normalizedIds = parseResult.data.scope === "selected"
      ? [...new Set(parseResult.data.ids)]
      : null;
    const where = parseResult.data.scope === "selected"
      ? { id: { in: normalizedIds ?? [] } }
      : { desaId: parseResult.data.desaId };

    const deletion: BulkDeletionResult = await prisma.$transaction(async (tx: Prisma.TransactionClient): Promise<BulkDeletionResult> => {
      const matched = await tx.warga.findMany({
        where,
        select: { id: true, desaId: true },
      });

      if (
        matched.length === 0 ||
        (normalizedIds && matched.length !== normalizedIds.length)
      ) {
        return { notFound: true, deletedCount: 0, desaIds: [] as number[] };
      }

      const result = await tx.warga.deleteMany({ where });
      return {
        notFound: false,
        deletedCount: result.count,
        desaIds: [...new Set(matched.map(w => w.desaId))],
      };
    });

    if (deletion.notFound) {
      const message = parseResult.data.scope === "desa"
        ? "Tidak ada data warga di desa tersebut."
        : "Sebagian data sudah tidak tersedia. Muat ulang daftar lalu coba lagi.";
      return NextResponse.json({ error: message }, { status: 404 });
    }

    await Promise.all(deletion.desaIds.map(id => hitungDanSimpanRekapDesa(id)));

    return NextResponse.json({ success: true, deletedCount: deletion.deletedCount });
  } catch (err) {
    console.error("[WARGA_BULK_DELETE] Error:", err);
    return NextResponse.json({ error: "Gagal menghapus data warga." }, { status: 500 });
  }
}
