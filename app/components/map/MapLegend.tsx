"use client";

/**
 * app/components/map/MapLegend.tsx
 *
 * Legenda peta choropleth Potensi Graduasi (pojok kanan bawah).
 * - Warna diambil dari GRADUASI_COLORS (sama persis dengan pewarnaan poligon).
 * - Ikut dark/light mode lewat helper P (IndicatorControl).
 * - Collapsible seperti panel lain: klik "–" → jadi pill "Legenda".
 */

import { useState } from "react";
import { P } from "@/app/components/IndicatorControl";
import { GRADUASI_COLORS, STROKE_KEC, STROKE_DESA } from "@/app/utils/mapUtils";

const KATEGORI = [
  { label: "Tinggi",          color: GRADUASI_COLORS.Tinggi },
  { label: "Sedang",          color: GRADUASI_COLORS.Sedang },
  { label: "Rendah",          color: GRADUASI_COLORS.Rendah },
  { label: "Tidak ada data",  color: GRADUASI_COLORS.TidakAdaData },
];

const FONT = "'Inter','Segoe UI',system-ui,sans-serif";

export default function MapLegend({ isDark }: { isDark: boolean }) {
  const [open, setOpen] = useState(true);

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} title="Tampilkan legenda" style={{
        display: "flex", alignItems: "center", gap: 6, padding: "7px 12px",
        background: P.bg(isDark), border: P.border(isDark),
        borderRadius: 999, boxShadow: P.shadow(isDark), backdropFilter: "blur(12px)",
        cursor: "pointer", fontSize: 11.5, fontWeight: 600, color: P.text(isDark),
        fontFamily: FONT, whiteSpace: "nowrap",
      }}>
        <span style={{ display: "flex", gap: 2 }}>
          {KATEGORI.slice(0, 3).map(k => (
            <span key={k.label} style={{ width: 8, height: 8, borderRadius: 2, background: k.color }} />
          ))}
        </span>
        Legenda
      </button>
    );
  }

  const swatchBorder = isDark ? "rgba(255,255,255,0.25)" : "rgba(0,0,0,0.18)";

  return (
    <div style={{
      background: P.bg(isDark), border: P.border(isDark),
      borderRadius: 12, boxShadow: P.shadow(isDark), backdropFilter: "blur(12px)",
      fontFamily: FONT, minWidth: 180, padding: "8px 12px 10px",
    }}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 7 }}>
        <span style={{
          flex: 1, fontSize: 10, fontWeight: 700, letterSpacing: "0.08em",
          textTransform: "uppercase", color: P.textDim(isDark),
        }}>
          Potensi Graduasi
        </span>
        <button onClick={() => setOpen(false)} title="Ciutkan legenda" style={{
          display: "flex", alignItems: "center", justifyContent: "center",
          width: 22, height: 22, borderRadius: 6,
          background: P.btnBg(isDark), border: P.btnBorder(isDark),
          cursor: "pointer", color: P.textDim(isDark),
        }}>
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <line x1="5" y1="12" x2="19" y2="12"/>
          </svg>
        </button>
      </div>

      {/* Kategori */}
      {KATEGORI.map(k => (
        <div key={k.label} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 5 }}>
          <span style={{
            width: 16, height: 12, borderRadius: 3, flexShrink: 0,
            background: k.color, border: `1px solid ${swatchBorder}`,
          }} />
          <span style={{ fontSize: 11.5, color: P.text(isDark) }}>{k.label}</span>
        </div>
      ))}

      <p style={{ margin: "2px 0 8px", fontSize: 10, lineHeight: 1.4, color: P.textDim(isDark) }}>
        Warna = kategori dengan jumlah<br />penerima terbanyak di wilayah.
      </p>

      {/* Batas wilayah */}
      <div style={{ borderTop: `1px solid ${P.divider(isDark)}`, paddingTop: 7 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 5 }}>
          <span style={{ width: 16, height: 0, borderTop: `3px solid ${STROKE_KEC}`, flexShrink: 0 }} />
          <span style={{ fontSize: 11, color: P.textDim(isDark) }}>Batas kecamatan</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ width: 16, height: 0, borderTop: `1.5px solid ${STROKE_DESA}`, flexShrink: 0 }} />
          <span style={{ fontSize: 11, color: P.textDim(isDark) }}>Batas desa/kelurahan</span>
        </div>
      </div>
    </div>
  );
}
