"use client";

/**
 * app/admin/page.tsx — Dashboard ringkasan PKH.
 *
 * Satu bagian = satu pertanyaan:
 *  1. Kartu statistik → total penerima, desa, kecamatan, tambah bulan ini (/api/stats)
 *  2. Komposisi        → se-kabupaten, berapa Rendah / Sedang / Tinggi?
 *  3. Per kecamatan    → kecamatan mana yang paling banyak potensi graduasinya? (grafik / tabel)
 *  4. Komponen PKH     → berapa jiwa per komponen (AUD … Lansia)?
 *  5. Akses cepat      → tautan ke halaman kerja yang sebenarnya.
 *
 * Semua angka dihitung dari /api/map-data dengan rumus yang sama dengan peta
 * (app/utils/rekapGraduasi.ts), jadi dashboard dan peta selalu cocok.
 */

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import "./dashboard.css";
import WILAYAH_MASTER from "@/app/data/wilayahMaster.json";
import { normalizeWilayahName } from "@/app/utils/mapUtils";
import {
  gabungRekap,
  gabungRekapKomponen,
  KOMPONEN_LABEL,
  KOMPONEN_LIST,
  REKAP_KOSONG,
  type KategoriGraduasi,
  type RekapGraduasi,
  type RekapKomponen,
} from "@/app/utils/rekapGraduasi";

// ─── Types ────────────────────────────────────────────────────────────────────

type Stat = RekapGraduasi & { jumlah: number; komponen: RekapKomponen };

interface MapData {
  kecamatanStats: Record<string, Stat>;
  desaStats: Record<string, Stat>;
}

interface KecRow {
  nama: string;
  rekap: RekapGraduasi;
}

interface TipState {
  x: number;
  y: number;
  title: string;
  rekap: RekapGraduasi;
}

// ─── Konstanta ────────────────────────────────────────────────────────────────

/** Urutan tetap kiri → kanan (tidak pernah diurutkan ulang). */
const KATEGORI: { key: KategoriGraduasi; field: "totalRendah" | "totalSedang" | "totalTinggi" }[] = [
  { key: "Rendah", field: "totalRendah" },
  { key: "Sedang", field: "totalSedang" },
  { key: "Tinggi", field: "totalTinggi" },
];
const FILL = (k: KategoriGraduasi) => `var(--grad-${k.toLowerCase()})`;
const INK  = (k: KategoriGraduasi) => `var(--grad-ink-${k.toLowerCase()})`;

const MASTER = WILAYAH_MASTER as { kecamatan: string; desa: string }[];
const KECAMATAN_RESMI = Array.from(new Set(MASTER.map(p => p.kecamatan)));

const fmt = (n: number) => n.toLocaleString("id-ID");
const pct = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

// ─── Komponen kecil ───────────────────────────────────────────────────────────

interface ReportStats {
  totalPenerima: number;
  totalDesa: number;
  totalKecamatan: number;
  bulanIni?: number;
}

function StatCard({ label, value, sub, color, icon }: {
  label: string; value: string; sub?: string; color: string; icon: React.ReactNode
}) {
  return (
    <div className="stat-card" style={{ "--accent": color } as React.CSSProperties}>
      <div className="stat-icon-wrap">{icon}</div>
      <div className="stat-body">
        <p className="stat-label">{label}</p>
        <p className="stat-value">{value}</p>
        {sub && <p className="stat-sub">{sub}</p>}
      </div>
      <div className="stat-bar" />
    </div>
  );
}

function Tooltip({ tip }: { tip: TipState | null }) {
  if (!tip) return null;
  const { rekap } = tip;
  // Tetap di dalam layar: geser ke kiri jika terlalu dekat tepi kanan
  const left = Math.min(tip.x + 14, window.innerWidth - 200);
  return (
    <div className="db-tip" style={{ left, top: tip.y + 14 }} role="tooltip">
      <div className="db-tip-title">{tip.title}</div>
      {KATEGORI.map(({ key, field }) => (
        <div key={key} className="db-tip-row">
          <span><i className="db-swatch" style={{ background: FILL(key) }} />{key}</span>
          <b>{fmt(rekap[field])} <span style={{ color: "var(--text-faint)", fontWeight: 400 }}>({pct(rekap[field], rekap.total)}%)</span></b>
        </div>
      ))}
      <div className="db-tip-row" style={{ marginTop: 4, paddingTop: 4, borderTop: "1px solid var(--border-2)" }}>
        <span>Total</span><b>{fmt(rekap.total)}</b>
      </div>
    </div>
  );
}

const IconUsers = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>;
const IconUpload = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>;
const IconFile = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>;
const IconMap = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/></svg>;
const IconArrow = () => <svg className="db-link-arrow" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="9 18 15 12 9 6"/></svg>;

// ─── Halaman ──────────────────────────────────────────────────────────────────

export default function AdminDashboard() {
  const [data, setData]       = useState<MapData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState("");
  const [view, setView]       = useState<"grafik" | "tabel">("grafik");
  const [tip, setTip]         = useState<TipState | null>(null);
  const [stats, setStats]     = useState<ReportStats>({ totalPenerima: 0, totalDesa: 0, totalKecamatan: 0, bulanIni: 0 });

  useEffect(() => {
    fetch("/api/stats")
      .then(res => (res.ok ? res.json() : null))
      .then((d: ReportStats | null) => { if (d) setStats(d); })
      .catch(() => {});

    fetch("/api/map-data")
      .then(res => {
        if (!res.ok) throw new Error("Gagal memuat data dashboard.");
        return res.json();
      })
      .then((d: MapData) => setData(d))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Gagal memuat data dashboard."))
      .finally(() => setLoading(false));
  }, []);

  // ── Turunan data ─────────────────────────────────────────────────────────
  const ringkasan = useMemo(() => {
    const kecStats  = data?.kecamatanStats ?? {};

    const statList = Object.values(kecStats);
    const rekap    = statList.length ? gabungRekap(statList) : REKAP_KOSONG;
    const komponen = gabungRekapKomponen(statList.map(s => s.komponen).filter(Boolean));

    // Semua 17 kecamatan resmi tampil (termasuk yang belum ada data), urut total terbanyak
    const kecRows: KecRow[] = KECAMATAN_RESMI
      .map(nama => ({ nama, rekap: kecStats[normalizeWilayahName(nama)] ?? REKAP_KOSONG }))
      .sort((a, b) => b.rekap.total - a.rekap.total || a.nama.localeCompare(b.nama, "id"));

    return { rekap, komponen, kecRows };
  }, [data]);

  const { rekap, komponen, kecRows } = ringkasan;
  const maxKec      = Math.max(1, ...kecRows.map(r => r.rekap.total));
  const kecTanpaData = kecRows.filter(r => r.rekap.total === 0);
  const maxKomponen = Math.max(1, ...KOMPONEN_LIST.map(k => komponen[k].jumlah));
  const kosong      = !loading && !error && rekap.total === 0;

  const showTip = (e: React.MouseEvent, title: string, r: RekapGraduasi) =>
    setTip({ x: e.clientX, y: e.clientY, title, rekap: r });

  return (
    <div className={`dash-root ${loading ? "db-loading" : ""}`}>
      {error && <div className="db-card db-empty" role="alert">{error}</div>}

      {/* ── 1. Kartu statistik ────────────────────────────────────────── */}
      <div className="stats-grid">
        <StatCard label="Total Penerima PKH" value={stats.totalPenerima.toLocaleString("id-ID")} sub="Aktif terdaftar" color="#1A6EA8"
          icon={<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>}
        />
        <StatCard label="Desa/Kelurahan" value={stats.totalDesa.toString()} sub="Wilayah terjangkau" color="#15803d"
          icon={<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>}
        />
        <StatCard label="Kecamatan" value={stats.totalKecamatan.toString()} sub="Seluruh kecamatan" color="#7c3aed"
          icon={<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/></svg>}
        />
        <StatCard label="Tambah Bulan Ini" value={`+${stats.bulanIni || 0}`} sub="Aktif terdaftar" color="#d97706"
          icon={<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>}
        />
      </div>

      {kosong ? (
        <div className="db-card db-empty">
          Belum ada data penerima. <Link href="/admin/penerima?tab=import" className="db-inline-link">Import data Excel</Link> untuk mulai.
        </div>
      ) : (
        <>
          {/* ── 2. Komposisi se-kabupaten ──────────────────────────────── */}
          <div className="db-card">
            <div className="db-card-head">
              <div>
                <h2 className="db-title">Komposisi Potensi Graduasi</h2>
                <p className="db-desc">Seluruh penerima PKH di Kabupaten Purwakarta</p>
              </div>
            </div>
            <div className="db-card-body">
              <div
                className="db-seg"
                role="img"
                aria-label={KATEGORI.map(({ key, field }) => `${key} ${fmt(rekap[field])} (${pct(rekap[field], rekap.total)}%)`).join(", ")}
                onMouseLeave={() => setTip(null)}
              >
                {KATEGORI.map(({ key, field }) => {
                  const n = rekap[field];
                  if (n === 0) return null;
                  const share = pct(n, rekap.total);
                  return (
                    <div
                      key={key}
                      className="db-seg-part"
                      style={{ flex: `${n} 1 0`, background: FILL(key), color: INK(key) }}
                      onMouseMove={e => showTip(e, "Kabupaten Purwakarta", rekap)}
                    >
                      {/* Label hanya jika blok cukup lebar; selebihnya lewat legenda & tooltip */}
                      {share >= 8 && `${share}%`}
                    </div>
                  );
                })}
              </div>
              <div className="db-legend">
                {KATEGORI.map(({ key, field }) => (
                  <span key={key} className="db-legend-item">
                    <i className="db-swatch" style={{ background: FILL(key) }} />
                    {key} <strong>{fmt(rekap[field])}</strong>
                  </span>
                ))}
                {rekap.total > rekap.totalRendah + rekap.totalSedang + rekap.totalTinggi && (
                  <span className="db-legend-item">
                    Tanpa kategori <strong>{fmt(rekap.total - rekap.totalRendah - rekap.totalSedang - rekap.totalTinggi)}</strong>
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="db-main">
            {/* ── 3. Per kecamatan ───────────────────────────────────────── */}
            <div className="db-card">
              <div className="db-card-head">
                <div>
                  <h2 className="db-title">Potensi Graduasi per Kecamatan</h2>
                  <p className="db-desc">Diurutkan dari jumlah penerima terbanyak</p>
                </div>
                <div className="db-toggle" role="group" aria-label="Tampilan">
                  <button aria-pressed={view === "grafik"} onClick={() => setView("grafik")}>Grafik</button>
                  <button aria-pressed={view === "tabel"} onClick={() => setView("tabel")}>Tabel</button>
                </div>
              </div>

              <div className="db-card-body">
                {view === "grafik" ? (
                  <>
                    <div className="db-legend" style={{ marginTop: 0, marginBottom: 10 }}>
                      {KATEGORI.map(({ key }) => (
                        <span key={key} className="db-legend-item">
                          <i className="db-swatch" style={{ background: FILL(key) }} />{key}
                        </span>
                      ))}
                    </div>
                    <div className="db-rows" onMouseLeave={() => setTip(null)}>
                      {kecRows.filter(r => r.rekap.total > 0).map(({ nama, rekap: r }) => (
                        <div
                          key={nama}
                          className={`db-row ${r.total === 0 ? "db-row-zero" : ""}`}
                          tabIndex={0}
                          aria-label={`${nama}: total ${r.total}, Rendah ${r.totalRendah}, Sedang ${r.totalSedang}, Tinggi ${r.totalTinggi}`}
                          onMouseMove={e => r.total > 0 && showTip(e, `Kec. ${nama}`, r)}
                          onFocus={e => {
                            const b = e.currentTarget.getBoundingClientRect();
                            if (r.total > 0) setTip({ x: b.left + 140, y: b.top + 10, title: `Kec. ${nama}`, rekap: r });
                          }}
                          onBlur={() => setTip(null)}
                        >
                          <span className="db-row-name" title={nama}>{nama}</span>
                          <span className="db-row-track">
                            {r.total === 0 ? (
                              <span className="db-row-empty">Belum ada data</span>
                            ) : (
                              <span className="db-stack" style={{ width: `${(r.total / maxKec) * 100}%` }}>
                                {KATEGORI.map(({ key, field }) =>
                                  r[field] > 0 ? <span key={key} style={{ flex: `${r[field]} 1 0`, background: FILL(key) }} /> : null,
                                )}
                              </span>
                            )}
                          </span>
                          <span className="db-row-total">{r.total > 0 ? fmt(r.total) : "–"}</span>
                        </div>
                      ))}
                    </div>
                    {kecTanpaData.length > 0 && (
                      <p className="db-note">
                        <strong>{kecTanpaData.length} kecamatan belum ada data:</strong>{" "}
                        {kecTanpaData.map(r => r.nama).join(", ")}.
                      </p>
                    )}
                  </>
                ) : (
                  <div className="db-table-wrap">
                    <table className="db-table">
                      <thead>
                        <tr>
                          <th>Kecamatan</th>
                          <th className="num">Total</th>
                          <th className="num">Rendah</th>
                          <th className="num">Sedang</th>
                          <th className="num">Tinggi</th>
                          <th>Dominan</th>
                        </tr>
                      </thead>
                      <tbody>
                        {kecRows.map(({ nama, rekap: r }) => (
                          <tr key={nama}>
                            <td>{nama}</td>
                            <td className="num"><strong>{fmt(r.total)}</strong></td>
                            <td className="num">{fmt(r.totalRendah)}</td>
                            <td className="num">{fmt(r.totalSedang)}</td>
                            <td className="num">{fmt(r.totalTinggi)}</td>
                            <td>
                              {r.kategoriDominan === "Tidak Ada Data" ? (
                                <span style={{ color: "var(--text-faint)" }}>–</span>
                              ) : (
                                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                                  <i className="db-swatch" style={{ background: FILL(r.kategoriDominan) }} />
                                  {r.kategoriDominan} ({r.persenDominan}%)
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            <div className="db-side">
              {/* ── 4. Komponen PKH ──────────────────────────────────────── */}
              <div className="db-card">
                <div className="db-card-head">
                  <div>
                    <h2 className="db-title">Komponen PKH</h2>
                    <p className="db-desc">Jumlah jiwa per komponen dan jumlah KPM yang memilikinya</p>
                  </div>
                </div>
                <div className="db-card-body">
                  <div className="db-hbar">
                    {KOMPONEN_LIST.map(k => (
                      <div key={k} className="db-hbar-item">
                        <div className="db-hbar-head">
                          <span className="db-hbar-name">{KOMPONEN_LABEL[k]}</span>
                          <span className="db-hbar-val">
                            {fmt(komponen[k].jumlah)} <small>jiwa · {fmt(komponen[k].kpm)} KPM</small>
                          </span>
                        </div>
                        <div className="db-hbar-track">
                          <span className="db-hbar-bar" style={{ width: `${(komponen[k].jumlah / maxKomponen) * 100}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* ── 5. Akses cepat ───────────────────────────────────────── */}
              <div className="db-card">
                <div className="db-card-head"><h2 className="db-title">Akses Cepat</h2></div>
                <div className="db-card-body" style={{ paddingTop: 6, paddingBottom: 8 }}>
                  <nav className="db-links">
                    <Link href="/admin/penerima" className="db-link"><IconUsers />Kelola data penerima<IconArrow /></Link>
                    <Link href="/admin/penerima?tab=import" className="db-link"><IconUpload />Import data Excel<IconArrow /></Link>
                    <Link href="/admin/laporan" className="db-link"><IconFile />Laporan &amp; unduh data<IconArrow /></Link>
                    <Link href="/map" target="_blank" rel="noopener noreferrer" className="db-link"><IconMap />Buka peta sebaran<IconArrow /></Link>
                  </nav>
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      <Tooltip tip={tip} />
    </div>
  );
}
