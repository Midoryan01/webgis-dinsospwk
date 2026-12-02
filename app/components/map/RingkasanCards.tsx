"use client";

/**
 * app/components/map/RingkasanCards.tsx
 *
 * Kartu ringkasan wilayah di panel bawah peta — dipakai saat KECAMATAN maupun
 * DESA/KELURAHAN diklik:
 *  1. Total penerima PKH
 *  2. Graduasi tertinggi (kategori terbanyak) + rincian Rendah/Sedang/Tinggi
 *  3. Total komponen: jumlah jiwa per komponen (AUD, SD, …) + jumlah KPM yang memilikinya
 */

import { KATEGORI_TEXT_COLOR, KOMPONEN_COLOR } from "@/app/utils/komponenColors";
import {
  KOMPONEN_LABEL,
  KOMPONEN_LIST,
  type RekapGraduasi,
  type RekapKomponen,
} from "@/app/utils/rekapGraduasi";

interface Props {
  rekap: RekapGraduasi;
  komponen: RekapKomponen;
  /** Keterangan kecil di bawah total, mis. "8 dari 10 desa/kelurahan memiliki data". */
  keteranganTotal?: string;
}

export default function RingkasanCards({ rekap: r, komponen, keteranganTotal }: Props) {
  return (
    <div style={{
      display: "flex", flexWrap: "wrap", gap: 10, padding: "10px 14px", flexShrink: 0,
      borderBottom: "1px solid var(--map-panel-border,#e2e9f0)",
    }}>
      {/* Total */}
      <div style={{ ...cardS, flex: "1 1 160px" }}>
        <div style={labelS}>Total Penerima PKH</div>
        <div style={{ fontSize: 20, fontWeight: 800, color: "var(--map-panel-text,#0d1f33)" }}>
          {r.total.toLocaleString("id-ID")} <span style={{ fontSize: 12, fontWeight: 500 }}>warga</span>
        </div>
        {keteranganTotal && <div style={mutedS}>{keteranganTotal}</div>}
      </div>

      {/* Graduasi tertinggi */}
      <div style={{ ...cardS, flex: "1 1 200px" }}>
        <div style={labelS}>Graduasi Tertinggi</div>
        {r.kategoriDominan === "Tidak Ada Data" ? (
          <div style={{ ...mutedS, fontSize: 13, marginTop: 4 }}>Tidak ada data</div>
        ) : (
          <>
            <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 20, fontWeight: 800, color: KATEGORI_TEXT_COLOR[r.kategoriDominan] }}>
                {r.kategoriDominan}
              </span>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--map-panel-text,#0d1f33)" }}>
                {r.jumlahDominan.toLocaleString("id-ID")} warga ({r.persenDominan}%)
              </span>
            </div>
            <div style={mutedS}>
              <span style={{ color: KATEGORI_TEXT_COLOR.Rendah }}>Rendah {r.totalRendah}</span>
              {" · "}
              <span style={{ color: KATEGORI_TEXT_COLOR.Sedang }}>Sedang {r.totalSedang}</span>
              {" · "}
              <span style={{ color: KATEGORI_TEXT_COLOR.Tinggi }}>Tinggi {r.totalTinggi}</span>
            </div>
          </>
        )}
      </div>

      {/* Total komponen */}
      <div style={{ ...cardS, flex: "2 1 320px" }}>
        <div style={labelS}>Total Komponen (jiwa)</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(6, minmax(0, 1fr))", gap: 6, marginTop: 2 }}>
          {KOMPONEN_LIST.map(k => (
            <div key={k} title={`${KOMPONEN_LABEL[k]}: ${komponen[k].jumlah} jiwa dari ${komponen[k].kpm} KPM`}>
              <div style={{ fontSize: 10, fontWeight: 700, color: KOMPONEN_COLOR[k], textTransform: "uppercase" }}>
                {KOMPONEN_LABEL[k]}
              </div>
              <div style={{ fontSize: 16, fontWeight: 800, color: komponen[k].jumlah > 0 ? KOMPONEN_COLOR[k] : "var(--map-panel-text-muted,#7090aa)" }}>
                {komponen[k].jumlah.toLocaleString("id-ID")}
              </div>
              <div style={{ ...mutedS, fontSize: 10 }}>{komponen[k].kpm} KPM</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const cardS: React.CSSProperties = {
  padding: "8px 12px",
  borderRadius: 10,
  border: "1px solid var(--map-panel-border,#e2e9f0)",
  background: "var(--map-panel-row-odd,#f7f9fc)",
  minWidth: 0,
};

const labelS: React.CSSProperties = {
  fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em",
  color: "var(--map-panel-text-muted,#7090aa)", marginBottom: 2,
};

const mutedS: React.CSSProperties = {
  fontSize: 11,
  color: "var(--map-panel-text-muted,#7090aa)",
};
