"use client";

/**
 * app/components/map/useGeoLayers.ts
 *
 * Custom hook untuk mengelola GeoJSON layer Leaflet:
 * - Fetch + cache (tidak re-fetch saat metric/theme berubah)
 * - Render kecamatan & desa layer dengan choropleth style
 * - Visibility per wilayah tanpa rebuild: setStyle(opacity 0) + pointer-events:none
 *   sehingga fitur yang dinonaktifkan TIDAK menampilkan tooltip / menerima klik
 * - Legend update otomatis saat isDark berubah
 */

import { useCallback, useEffect, useRef, useState } from "react";
import L from "leaflet";
import type { MetricType, Warga } from "@/app/types";
import type { LoadState, GeoCache } from "@/app/types";
import {
  valueFor,
  quantileBreaks,
  getColorFor,
  normalizeWilayahName,
  desaKey,
  STROKE_KEC,
  STROKE_DESA,
} from "@/app/utils/mapUtils";
import { tooltipHtml, type TooltipLine } from "./tooltipHelper";
import {
  buatRingkasanKecamatan,
  formatDominan,
  formatRincian,
  komponenKosong,
  REKAP_KOSONG,
  type RekapGraduasi,
  type RingkasanDesaAgregat,
  type RingkasanKecamatan,
} from "@/app/utils/rekapGraduasi";

import { GEOJSON_KEC, GEOJSON_DESA } from "./constants";

/**
 * Baris tooltip sesuai metrik aktif.
 * Graduasi: kategori dengan jumlah warga terbanyak + rincian per kategori
 * (dihitung di app/utils/rekapGraduasi.ts lewat /api/map-data).
 */
function metricTooltipLines(stat: (RekapGraduasi & { jumlah: number }) | undefined, metric: MetricType): TooltipLine[] {
  if (metric === "jumlah") return [{ normal: `Jumlah PKH: ${stat?.jumlah ?? 0} warga` }];
  const lines: TooltipLine[] = [{ normal: `Graduasi Dominan: ${formatDominan(stat)}` }];
  if (stat && stat.total > 0) lines.push({ normal: formatRincian(stat) });
  return lines;
}

// ─── Types ────────────────────────────────────────────────────────────────────

export interface UseGeoLayersOptions {
  mapRef:           React.RefObject<L.Map | null>;
  metric:           MetricType;
  isDark:           boolean;
  kecVisible:       Set<string>;
  desaVisible:      Set<string>;
  onSelectWilayah:  (wilayah: string | null) => void;
  onSelectWarga:    (warga: Warga[]) => void;
  /** Ringkasan kecamatan saat poligon kecamatan diklik; null saat desa diklik. */
  onSelectKecamatan: (ringkasan: RingkasanKecamatan | null) => void;
  /** Ringkasan agregat desa saat poligon desa diklik; null saat kecamatan diklik. */
  onSelectDesa:     (ringkasan: RingkasanDesaAgregat | null) => void;
  /** Apakah pengunjung sudah login (daftar nama warga hanya dikirim jika login). */
  onAuthState:      (isLoggedIn: boolean) => void;
  onLoadState:      (s: LoadState) => void;
  onErrorMessage:   (m: string) => void;
  /** Terima mapping kecamatan→desa saat GeoJSON berhasil dimuat */
  onKecToDesaReady: (map: Record<string, string[]>) => void;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Toggle pointer-events pada SVG path Leaflet.
 * Cara bersih untuk menonaktifkan SEMUA interaksi (tooltip, click, hover)
 * pada fitur yang tidak visible, tanpa menghapus layer dari DOM.
 *
 * Menggunakan internal `_path` — accepted practice untuk Leaflet SVG renderer.
 */
function setPathInteractive(layer: L.Layer, interactive: boolean): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const el = (layer as any)._path as SVGElement | undefined;
  if (el) el.style.pointerEvents = interactive ? "" : "none";
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

export function useGeoLayers({
  mapRef,
  metric,
  isDark,
  kecVisible,
  desaVisible,
  onSelectWilayah,
  onSelectWarga,
  onSelectKecamatan,
  onSelectDesa,
  onAuthState,
  onLoadState,
  onErrorMessage,
  onKecToDesaReady,
}: UseGeoLayersOptions) {
  // Stable refs — dipakai dalam Leaflet event callbacks agar tidak stale closure
  const isDarkRef      = useRef(isDark);
  const metricRef      = useRef(metric);
  const kecVisibleRef  = useRef(kecVisible);
  const desaVisibleRef = useRef(desaVisible);
  const masyarakatRef  = useRef<Record<string, any>>({});

  useEffect(() => { isDarkRef.current      = isDark;      }, [isDark]);
  useEffect(() => { metricRef.current      = metric;      }, [metric]);
  useEffect(() => { kecVisibleRef.current  = kecVisible;  }, [kecVisible]);
  useEffect(() => { desaVisibleRef.current = desaVisible; }, [desaVisible]);

  // Leaflet layer refs
  const kecLayerRef    = useRef<L.GeoJSON | null>(null);
  const desaLayerRef   = useRef<L.GeoJSON | null>(null);
  const geoCacheRef    = useRef<GeoCache | null>(null);
  const breaksKecRef   = useRef<number[]>([]);
  const breaksDesaRef  = useRef<number[]>([]);

  // ── States untuk data statistik MySQL dinamis
  const [kecStats, setKecStats] = useState<Record<string, any>>({});
  const [desaStats, setDesaStats] = useState<Record<string, any>>({});
  const [masyarakat, setMasyarakat] = useState<Record<string, any>>({});

  // ── Load live statistics from MySQL
  useEffect(() => {
    fetch("/api/map-data")
      .then((res) => {
        if (!res.ok) throw new Error("Gagal mengambil data peta dari database.");
        return res.json();
      })
      .then((data) => {
        if (data.kecamatanStats && data.desaStats && data.masyarakat) {
          setKecStats(data.kecamatanStats);
          setDesaStats(data.desaStats);
          setMasyarakat(data.masyarakat);
          masyarakatRef.current = data.masyarakat;
          onAuthState(Boolean(data.isLoggedIn));
        }
      })
      .catch((err) => {
        console.warn("Failed to load map data from database:", err);
      });
  }, []);

  // ── Style functions ───────────────────────────────────────────────────────

  const styleKec = useCallback((
    f: GeoJSON.Feature | undefined,
    breaks: number[],
    currentMetric: MetricType,
  ): L.PathOptions => {
    const code    = (f?.properties as Record<string, string>)?.WADMKC;
    const visible = kecVisibleRef.current.has(code);
    if (!visible) return { opacity: 0, fillOpacity: 0, weight: 0 };
    const v = valueFor(kecStats[normalizeWilayahName(code)], currentMetric);
    return { color: STROKE_KEC, weight: 2.5, fillColor: getColorFor(v, breaks, currentMetric), fillOpacity: 0.72, opacity: 1 };
  }, [kecStats]);

  const styleDesa = useCallback((
    f: GeoJSON.Feature | undefined,
    breaks: number[],
    currentMetric: MetricType,
  ): L.PathOptions => {
    const props = f?.properties as Record<string, string>;
    const kec   = props?.WADMKC;
    const name  = props?.WADMKD;
    // Composite key: identik dengan yang disimpan di desaVisibleRef
    const compositeKey = `${kec}:${name}`;
    const visible = desaVisibleRef.current.has(compositeKey);
    if (!visible) return { opacity: 0, fillOpacity: 0, weight: 0 };
    const v = valueFor(desaStats[desaKey(kec, name)], currentMetric);
    return { color: STROKE_DESA, weight: 1.5, fillColor: getColorFor(v, breaks, currentMetric), fillOpacity: 0.72, opacity: 1 };
  }, [desaStats]);

  // ── Apply visibility to a single sub-layer (style + pointer-events) ───────

  const applyKecVisibility = useCallback((
    l: L.Layer,
    breaks: number[],
    currentMetric: MetricType,
  ) => {
    const f       = (l as L.GeoJSON).feature as GeoJSON.Feature | undefined;
    const code    = (f?.properties as Record<string, string>)?.WADMKC;
    const visible = kecVisibleRef.current.has(code);
    (l as L.Path).setStyle(styleKec(f, breaks, currentMetric));
    setPathInteractive(l, visible);
  }, [styleKec]);

  const applyDesaVisibility = useCallback((
    l: L.Layer,
    breaks: number[],
    currentMetric: MetricType,
  ) => {
    const f    = (l as L.GeoJSON).feature as GeoJSON.Feature | undefined;
    const props = f?.properties as Record<string, string>;
    const kec   = props?.WADMKC;
    const name  = props?.WADMKD;
    const compositeKey = `${kec}:${name}`;
    const visible = desaVisibleRef.current.has(compositeKey);
    (l as L.Path).setStyle(styleDesa(f, breaks, currentMetric));
    setPathInteractive(l, visible);
  }, [styleDesa]);

  // ── Render GeoJSON layers ─────────────────────────────────────────────────

  const renderLayers = useCallback((
    geoData: GeoCache,
    currentMetric: MetricType,
  ) => {
    const map = mapRef.current;
    if (!map) return;

    // Bersihkan layer lama
    if (kecLayerRef.current)  map.removeLayer(kecLayerRef.current);
    if (desaLayerRef.current) map.removeLayer(desaLayerRef.current);

    const { kecGeo, desaGeo } = geoData;

    // ── Kecamatan ──────────────────────────────────────────────────────────
    const valsKec  = (kecGeo.features || [])
      .map(f => valueFor(kecStats[normalizeWilayahName((f.properties as Record<string, string>)?.WADMKC)], currentMetric))
      .filter(v => v !== 0 && !isNaN(v));
    const breaksKec = quantileBreaks(valsKec, 5);
    breaksKecRef.current = breaksKec;

    const kecLayer = L.geoJSON(kecGeo, {
      style: f => styleKec(f, breaksKec, currentMetric),
      onEachFeature: (f, layer) => {
        const props  = f.properties as Record<string, string>;
        const code   = props?.WADMKC;
        const name   = code ?? "Unknown";
        const statKey = normalizeWilayahName(code);
        const stat    = kecStats[statKey];
        layer.bindTooltip(tooltipHtml([
          { bold:   `Kecamatan: ${name}` },
          ...metricTooltipLines(stat, currentMetric),
        ]), { sticky: true, opacity: 1, className: "mw-tip" });

        layer.on("mouseover", () => {
          if (!kecVisibleRef.current.has(code)) return;
          (layer as L.Path).setStyle({
            weight: 3.5,
            color: isDarkRef.current ? "#fdfdfdff" : "#ffffffff",
            fillOpacity: 0.9,
          });
        });
        layer.on("mouseout", () => {
          if (!kecVisibleRef.current.has(code)) return;
          (layer as L.Path).setStyle(styleKec(f, breaksKec, metricRef.current));
        });
        layer.on("click", () => {
          if (!kecVisibleRef.current.has(code)) return;
          // Ringkasan kecamatan: semua desa di kecamatan ini (dari GeoJSON) + rekap graduasinya
          const namaDesa = Array.from(new Set(
            (desaGeo.features || [])
              .map(df => df.properties as Record<string, string>)
              .filter(dp => normalizeWilayahName(dp?.WADMKC) === statKey)
              .map(dp => String(dp?.WADMKD ?? "").trim())
              .filter(Boolean),
          ));
          onSelectKecamatan(buatRingkasanKecamatan(
            name,
            namaDesa,
            d => desaStats[desaKey(code, d)],
            // Total komponen dari agregat server (tanpa daftar warga — EVALUASI H2)
            d => desaStats[desaKey(code, d)]?.komponen,
          ));
          onSelectDesa(null);
          onSelectWarga([]);
          onSelectWilayah(`Kecamatan ${name}`);
        });

        // Set initial pointer-events (important: match initial visibility)
        // Dipanggil setelah layer ditambahkan ke map agar _path sudah ada
        layer.once("add", () => {
          setPathInteractive(layer, kecVisibleRef.current.has(code));
        });
      },
    });
    kecLayerRef.current = kecLayer;
    kecLayer.addTo(map);

    // ── Desa ───────────────────────────────────────────────────────────────
    const valsDesa  = (desaGeo.features || [])
      .map(f => {
        const p = f.properties as Record<string, string>;
        return valueFor(desaStats[desaKey(p?.WADMKC, p?.WADMKD)], currentMetric);
      })
      .filter(v => v !== 0 && !isNaN(v));
    const breaksDesa = quantileBreaks(valsDesa, 5);
    breaksDesaRef.current = breaksDesa;

    const desaLayer = L.geoJSON(desaGeo, {
      style: f => styleDesa(f, breaksDesa, currentMetric),
      onEachFeature: (f, layer) => {
        const props   = f.properties as Record<string, string>;
        const name    = props?.WADMKD ?? "Unknown";
        const kecName = props?.WADMKC ?? "";
        // Key statistik = pasangan kecamatan::desa (PRD F4)
        const statKey = desaKey(kecName, name);
        const stat    = desaStats[statKey];
        // Composite key — HARUS sama persis dengan yang ada di desaVisibleRef
        const compositeKey = `${kecName}:${name}`;
        layer.bindTooltip(tooltipHtml([
          { bold:   `Desa: ${name}` },
          { normal: `Kec. ${kecName}` },
          ...metricTooltipLines(stat, currentMetric),
        ]), { sticky: true, opacity: 1, className: "mw-tip" });

        layer.on("mouseover", () => {
          if (!desaVisibleRef.current.has(compositeKey)) return;
          (layer as L.Path).setStyle({
            weight: 2.5,
            color: isDarkRef.current ? "#62badf" : "#0369a1",
            fillOpacity: 0.92,
          });
        });
        layer.on("mouseout", () => {
          if (!desaVisibleRef.current.has(compositeKey)) return;
          (layer as L.Path).setStyle(styleDesa(f, breaksDesa, metricRef.current));
        });
        layer.on("click", () => {
          if (!desaVisibleRef.current.has(compositeKey)) return;
          const currentMasyarakat = masyarakatRef.current;
          const wargaList = currentMasyarakat[statKey] ?? [];
          onSelectKecamatan(null);
          onSelectDesa({ rekap: stat ?? REKAP_KOSONG, komponen: stat?.komponen ?? komponenKosong() });
          onSelectWarga(wargaList);
          onSelectWilayah(`Desa/Kel. ${name}`);
        });

        layer.once("add", () => {
          setPathInteractive(layer, desaVisibleRef.current.has(compositeKey));
        });
      },
    });
    desaLayerRef.current = desaLayer;
    desaLayer.addTo(map);
  }, [mapRef, styleKec, styleDesa, onSelectWarga, onSelectWilayah, onSelectKecamatan, onSelectDesa, kecStats, desaStats, masyarakat]);

  // ── Re-style + fix pointer-events saat visibility berubah ────────────────

  useEffect(() => {
    const layer = kecLayerRef.current;
    if (!layer) return;
    layer.eachLayer(l => applyKecVisibility(l, breaksKecRef.current, metricRef.current));
  }, [kecVisible, applyKecVisibility]);

  useEffect(() => {
    const layer = desaLayerRef.current;
    if (!layer) return;
    layer.eachLayer(l => applyDesaVisibility(l, breaksDesaRef.current, metricRef.current));
  }, [desaVisible, applyDesaVisibility]);

  // ── Initial load (fetch + cache) ─────────────────────────────────────────
  useEffect(() => {
    if (geoCacheRef.current) {
      renderLayers(geoCacheRef.current, metric);
      return;
    }
    onLoadState("loading");
    Promise.all([
      fetch(GEOJSON_KEC).then(r => {
        if (!r.ok) throw new Error(`HTTP ${r.status} — kecamatan.geojson`);
        return r.json() as Promise<GeoJSON.FeatureCollection>;
      }),
      fetch(GEOJSON_DESA).then(r => {
        if (!r.ok) throw new Error(`HTTP ${r.status} — desa.geojson`);
        return r.json() as Promise<GeoJSON.FeatureCollection>;
      }),
    ])
      .then(([kecGeo, desaGeo]) => {
        geoCacheRef.current = { kecGeo, desaGeo };
        onLoadState("success");

        // Bangun mapping kecamatan → desa dari GeoJSON aktual
        const mapping: Record<string, string[]> = {};
        desaGeo.features.forEach(f => {
          const kec  = (f.properties as Record<string, string>)?.WADMKC;
          const desa = (f.properties as Record<string, string>)?.WADMKD;
          if (kec && desa) {
            if (!mapping[kec]) mapping[kec] = [];
            if (!mapping[kec].includes(desa)) mapping[kec].push(desa);
          }
        });
        onKecToDesaReady(mapping);
        renderLayers({ kecGeo, desaGeo }, metric);
      })
      .catch((err: Error) => {
        onLoadState("error");
        onErrorMessage(err.message || "GeoJSON tidak dapat dimuat.");
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kecStats, desaStats, masyarakat]);

  // ── Re-render saat metric berubah ────────────────────────────────────────
  useEffect(() => {
    if (geoCacheRef.current) renderLayers(geoCacheRef.current, metric);
  }, [metric, renderLayers]);
}
