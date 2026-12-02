"use client";

/**
 * app/components/map/RingkasanKecamatanPanel.tsx
 *
 * Isi panel tabel di bawah peta saat POLIGON KECAMATAN diklik:
 *  1. Kartu ringkasan (RingkasanCards): total warga, graduasi tertinggi, total komponen.
 *  2. Tabel per desa/kelurahan: total, graduasi dominan, rincian Rendah/Sedang/Tinggi (bisa diurutkan).
 *
 * Angka dihitung oleh app/utils/rekapGraduasi.ts (sumber rumus yang sama dengan tooltip & peta).
 */

import { useMemo, useState } from "react";
import { KATEGORI_TEXT_COLOR } from "@/app/utils/komponenColors";
import RingkasanCards from "./RingkasanCards";
import type { KategoriDominan, RingkasanKecamatan } from "@/app/utils/rekapGraduasi";

type SortKey = "desa" | "total" | "dominan" | "totalRendah" | "totalSedang" | "totalTinggi";

const BG_KATEGORI: Record<string, string> = {
  Rendah: "rgba(34, 197, 94, 0.15)",
  Sedang: "rgba(234, 179, 8, 0.18)",
  Tinggi: "rgba(239, 68, 68, 0.15)",
};

function KategoriBadge({ kategori }: { kategori: KategoriDominan }) {
  if (kategori === "Tidak Ada Data") {
    return <span style={{ fontSize: 11, color: "var(--map-panel-text-muted,#7090aa)" }}>Tidak ada data</span>;
  }
  return (
    <span style={{
      display: "inline-block", padding: "2px 8px", borderRadius: 6, fontSize: 11, fontWeight: 700,
      background: BG_KATEGORI[kategori], color: KATEGORI_TEXT_COLOR[kategori],
    }}>
      {kategori}
    </span>
  );
}

export default function RingkasanKecamatanPanel({ data }: { data: RingkasanKecamatan }) {
  const [sortKey, setSortKey] = useState<SortKey>("total");
  const [sortDesc, setSortDesc] = useState(true);

  const rows = useMemo(() => {
    const val = (d: RingkasanKecamatan["desa"][number]): number | string => {
      if (sortKey === "desa") return d.desa.toLowerCase();
      if (sortKey === "dominan") return d.rekap.skorDominan * 1e6 + d.rekap.jumlahDominan; // kategori dulu, lalu jumlah
      return d.rekap[sortKey];
    };
    return [...data.desa].sort((a, b) => {
      const va = val(a), vb = val(b);
      const cmp = typeof va === "string" ? va.localeCompare(vb as string, "id") : (va as number) - (vb as number);
      return sortDesc ? -cmp : cmp;
    });
  }, [data.desa, sortKey, sortDesc]);

  const handleSort = (k: SortKey) => {
    if (k === sortKey) setSortDesc(v => !v);
    else { setSortKey(k); setSortDesc(k !== "desa"); }
  };

  const desaBerdata = data.desa.filter(d => d.rekap.total > 0).length;

  const Th = ({ k, label, align = "center", color }: { k: SortKey; label: string; align?: "left" | "center"; color?: string }) => (
    <th
      onClick={() => handleSort(k)}
      title={`Urutkan berdasarkan ${label}`}
      style={{ ...thS, textAlign: align, cursor: "pointer", userSelect: "none", color: color ?? thS.color }}
    >
      {label}{" "}
      <span style={{ opacity: sortKey === k ? 0.9 : 0.25 }}>{sortKey === k && !sortDesc ? "▲" : "▼"}</span>
    </th>
  );

  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
      {/* ── Kartu ringkasan: total, graduasi tertinggi, total komponen ───── */}
      <RingkasanCards
        rekap={data.rekap}
        komponen={data.komponen}
        keteranganTotal={`${desaBerdata} dari ${data.desa.length} desa/kelurahan memiliki data`}
      />

      {/* ── Tabel per desa ──────────────────────────────────────────────── */}
      <div style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5, color: "var(--map-panel-text,#0d1f33)" }}>
          <thead>
            <tr style={{ background: "var(--map-panel-row-odd,#f7f9fc)", position: "sticky", top: 0, zIndex: 1 }}>
              <th style={{ ...thS, width: 38 }}>No</th>
              <Th k="desa" label="Desa / Kelurahan" align="left" />
              <Th k="total" label="Total" />
              <Th k="dominan" label="Graduasi Dominan" />
              <Th k="totalRendah" label="Rendah" color={KATEGORI_TEXT_COLOR.Rendah} />
              <Th k="totalSedang" label="Sedang" color={KATEGORI_TEXT_COLOR.Sedang} />
              <Th k="totalTinggi" label="Tinggi" color={KATEGORI_TEXT_COLOR.Tinggi} />
            </tr>
          </thead>
          <tbody>
            {rows.map((d, i) => {
              const kosong = d.rekap.total === 0;
              return (
                <tr
                  key={d.desa}
                  style={{
                    background: i % 2 === 0 ? "var(--map-panel-row-even,#fff)" : "var(--map-panel-row-odd,#f7f9fc)",
                    opacity: kosong ? 0.6 : 1,
                  }}
                >
                  <td style={{ ...tdS, fontVariantNumeric: "tabular-nums" }}>{i + 1}</td>
                  <td style={{ ...tdS, fontWeight: 600 }}>{d.desa}</td>
                  <td style={{ ...tdS, textAlign: "center", fontWeight: 700 }}>{d.rekap.total}</td>
                  <td style={{ ...tdS, textAlign: "center" }}>
                    <KategoriBadge kategori={d.rekap.kategoriDominan} />
                    {!kosong && d.rekap.kategoriDominan !== "Tidak Ada Data" && (
                      <div style={{ fontSize: 10.5, color: "var(--map-panel-text-muted,#7090aa)", marginTop: 2 }}>
                        {d.rekap.jumlahDominan} warga ({d.rekap.persenDominan}%)
                      </div>
                    )}
                  </td>
                  <td style={{ ...tdS, textAlign: "center", color: KATEGORI_TEXT_COLOR.Rendah }}>{d.rekap.totalRendah}</td>
                  <td style={{ ...tdS, textAlign: "center", color: KATEGORI_TEXT_COLOR.Sedang }}>{d.rekap.totalSedang}</td>
                  <td style={{ ...tdS, textAlign: "center", color: KATEGORI_TEXT_COLOR.Tinggi }}>{d.rekap.totalTinggi}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const thS: React.CSSProperties = {
  padding: "9px 14px",
  textAlign: "left",
  fontSize: 10.5, fontWeight: 700,
  textTransform: "uppercase",
  letterSpacing: "0.06em",
  color: "var(--map-panel-text-muted,#7090aa)",
  borderBottom: "1px solid var(--map-panel-border,#e2e9f0)",
  whiteSpace: "nowrap",
};

const tdS: React.CSSProperties = {
  padding: "8px 14px",
  borderBottom: "1px solid var(--map-panel-border,#e2e9f0)",
  verticalAlign: "middle",
};
