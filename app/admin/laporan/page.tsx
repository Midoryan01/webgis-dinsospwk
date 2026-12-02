"use client";

import { useEffect, useMemo, useState } from "react";
import { zip as createShapefileZip } from "@mapbox/shp-write";
import * as XLSX from "xlsx";
import { rekapDariWarga } from "@/app/utils/rekapGraduasi";

type RegionProperties = Record<string, unknown>;
type RegionFeature = GeoJSON.Feature<GeoJSON.Geometry, RegionProperties>;
type RegionCollection = GeoJSON.FeatureCollection<GeoJSON.Geometry, RegionProperties>;
type ExportFormat = "excel" | "shp" | "geojson";

interface ReportStats {
  totalPenerima: number;
  totalDesa: number;
  totalKecamatan: number;
  lastUpdated: string;
}

interface WargaExportItem {
  nama: string;
  alamat: string;
  aud: number;
  sd: number;
  smp: number;
  sma: number;
  disabilitas: number;
  lansia: number;
  kategoriGraduasi: string;
  desa: string;
  kecamatan: string;
}

const normalizeRegionName = (value: unknown) =>
  String(value ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase("id-ID");

const slugify = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("id-ID")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function fetchWargaList(): Promise<WargaExportItem[]> {
  const response = await fetch("/api/warga");
  const data: unknown = await response.json();
  if (!response.ok) {
    const message =
      typeof data === "object" && data !== null && "error" in data
        ? String(data.error)
        : "Gagal mengambil data warga.";
    throw new Error(message);
  }
  if (!Array.isArray(data)) throw new Error("Format data warga dari server tidak valid.");
  return data as WargaExportItem[];
}

/** Key wilayah: kecamatan saja, atau pasangan kecamatan::desa (agar desa bernama sama tidak tercampur). */
const regionKey = (kecamatan: unknown, desa?: unknown) =>
  desa === undefined
    ? normalizeRegionName(kecamatan)
    : `${normalizeRegionName(kecamatan)}::${normalizeRegionName(desa)}`;

function ensureFeatureIds(feature: RegionFeature, index: number): RegionFeature {
  const properties = feature.properties ?? {};
  const fid = Number(properties.FID);
  const objectId = Number(properties.OBJECTID);

  return {
    ...feature,
    properties: {
      ...properties,
      FID: Number.isFinite(fid) ? fid : index,
      OBJECTID: Number.isFinite(objectId) ? objectId : index + 1,
    },
  };
}

export default function LaporanPage() {
  const [stats, setStats] = useState<ReportStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [kecamatanGeoJSON, setKecamatanGeoJSON] = useState<RegionCollection | null>(null);
  const [desaGeoJSON, setDesaGeoJSON] = useState<RegionCollection | null>(null);
  const [regionsLoading, setRegionsLoading] = useState(true);
  const [regionsError, setRegionsError] = useState("");
  const [kecamatan, setKecamatan] = useState("");
  const [desa, setDesa] = useState("");
  const [format, setFormat] = useState<ExportFormat>("excel");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");

  useEffect(() => {
    fetch("/api/stats")
      .then((response) => {
        if (!response.ok) throw new Error("Gagal memuat ringkasan laporan.");
        return response.json();
      })
      .then((data: ReportStats) => setStats(data))
      .catch(() => setStats(null))
      .finally(() => setLoading(false));

    Promise.all([fetch("/kecamatan.geojson"), fetch("/desa.geojson")])
      .then(async ([kecamatanResponse, desaResponse]) => {
        if (!kecamatanResponse.ok || !desaResponse.ok) {
          throw new Error("Gagal memuat data batas wilayah untuk ekspor.");
        }
        const [kecamatanData, desaData] = await Promise.all([
          kecamatanResponse.json() as Promise<RegionCollection>,
          desaResponse.json() as Promise<RegionCollection>,
        ]);
        if (!Array.isArray(kecamatanData.features) || !Array.isArray(desaData.features)) {
          throw new Error("Format data batas wilayah tidak valid.");
        }
        setKecamatanGeoJSON(kecamatanData);
        setDesaGeoJSON(desaData);
      })
      .catch((error: unknown) => {
        setRegionsError(error instanceof Error ? error.message : "Gagal memuat data batas wilayah.");
      })
      .finally(() => setRegionsLoading(false));
  }, []);

  const kecamatanOptions = useMemo(() => {
    if (!kecamatanGeoJSON) return [];
    return Array.from(
      new Set(
        kecamatanGeoJSON.features
          .map((feature) => String(feature.properties?.WADMKC ?? "").trim())
          .filter(Boolean),
      ),
    ).sort((a, b) => a.localeCompare(b, "id"));
  }, [kecamatanGeoJSON]);

  const desaOptions = useMemo(() => {
    if (!desaGeoJSON || !kecamatan) return [];
    return Array.from(
      new Set(
        desaGeoJSON.features
          .filter(
            (feature) =>
              normalizeRegionName(feature.properties?.WADMKC) === normalizeRegionName(kecamatan),
          )
          .map((feature) => String(feature.properties?.WADMKD ?? "").trim())
          .filter(Boolean),
      ),
    ).sort((a, b) => a.localeCompare(b, "id"));
  }, [desaGeoJSON, kecamatan]);

  const handleExport = async () => {
    setExporting(true);
    setExportError("");

    try {
      const regionName = desa || kecamatan || "Purwakarta";
      const filename = `export-pkh-${slugify(regionName)}-${new Date().toISOString().slice(0, 10)}`;

      if (format === "excel") {
        const data = await fetchWargaList();

        const rows = data.filter(
          (warga) =>
            (!kecamatan ||
              normalizeRegionName(warga.kecamatan) === normalizeRegionName(kecamatan)) &&
            (!desa || normalizeRegionName(warga.desa) === normalizeRegionName(desa)),
        );
        if (rows.length === 0) throw new Error("Tidak ada data warga pada wilayah yang dipilih.");

        const worksheet = XLSX.utils.json_to_sheet(
          rows.map(
            ({
              nama,
              alamat,
              aud,
              sd,
              smp,
              sma,
              disabilitas,
              lansia,
              kategoriGraduasi,
              desa: namaDesa,
              kecamatan: namaKecamatan,
            }) => ({
              Nama: nama,
              Alamat: alamat,
              AUD: aud,
              SD: sd,
              SMP: smp,
              SMA: sma,
              Disabilitas: disabilitas,
              Lansia: lansia,
              "Kategori Graduasi": kategoriGraduasi,
              Desa: namaDesa,
              Kecamatan: namaKecamatan,
            }),
          ),
        );
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, "Data Warga");
        XLSX.writeFile(workbook, `${filename}.xlsx`);
        return;
      }

      const source = desa ? desaGeoJSON : kecamatanGeoJSON;
      if (!source) throw new Error("Data batas wilayah belum tersedia.");
      const filteredFeatures = source.features
        .map((feature, index) => ensureFeatureIds(feature, index))
        .filter((feature) => {
          const matchesKecamatan =
            !kecamatan ||
            normalizeRegionName(feature.properties?.WADMKC) === normalizeRegionName(kecamatan);
          const matchesDesa =
            !desa ||
            normalizeRegionName(feature.properties?.WADMKD) === normalizeRegionName(desa);
          return matchesKecamatan && matchesDesa;
        });
      if (filteredFeatures.length === 0) {
        throw new Error("Batas wilayah untuk pilihan tersebut tidak ditemukan.");
      }

      // Atribut tambahan per poligon (untuk SHP & GeoJSON):
      //  - TPKH   = jumlah warga penerima PKH (PRD F2).
      //  - KPGRAD = kategori Potensi Graduasi dominan (kategori dengan warga terbanyak;
      //             seri → Tinggi > Sedang > Rendah). Aturan sama dengan peta, lihat
      //             app/utils/rekapGraduasi.ts. "Tidak Ada Data" jika tidak ada warga berkategori.
      // Level desa dicocokkan dengan pasangan kecamatan + desa, level kecamatan dengan nama kecamatan.
      const isDesaLevel = Boolean(desa);
      const wargaPerWilayah = new Map<string, WargaExportItem[]>();
      for (const w of await fetchWargaList()) {
        const key = isDesaLevel ? regionKey(w.kecamatan, w.desa) : regionKey(w.kecamatan);
        const list = wargaPerWilayah.get(key);
        if (list) list.push(w);
        else wargaPerWilayah.set(key, [w]);
      }
      const collection: RegionCollection = {
        ...source,
        features: filteredFeatures.map((feature) => {
          const props = feature.properties ?? {};
          const key = isDesaLevel ? regionKey(props.WADMKC, props.WADMKD) : regionKey(props.WADMKC);
          const warga = wargaPerWilayah.get(key) ?? [];
          return {
            ...feature,
            properties: {
              ...props,
              TPKH: warga.length,
              KPGRAD: rekapDariWarga(warga).kategoriDominan,
            },
          };
        }),
      };
      const shapefileName = desa
        ? `desa-${slugify(desa)}`
        : kecamatan
          ? `kecamatan-${slugify(kecamatan)}`
          : "semua-kecamatan-purwakarta";

      if (format === "geojson") {
        downloadBlob(
          new Blob([JSON.stringify(collection, null, 2)], { type: "application/geo+json" }),
          `${filename}.geojson`,
        );
        return;
      }

      const zipBlob = await createShapefileZip(collection, {
        types: { polygon: shapefileName },
        compression: "STORE",
        outputType: "blob",
      });
      if (!(zipBlob instanceof Blob)) throw new Error("Gagal membuat berkas Shapefile.");
      downloadBlob(zipBlob, `${shapefileName}.zip`);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "Terjadi kesalahan saat mengekspor data.");
    } finally {
      setExporting(false);
    }
  };

  const fieldStyle = {
    width: "100%",
    padding: "9px 12px",
    borderRadius: 8,
    border: "1px solid #cbd5e1",
    background: "#fff",
    fontSize: 13,
    color: "#334155",
  };

  return (
    <div style={{ fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
      <div style={{ background: "#fff", borderRadius: 14, border: "1px solid #e8eef4", padding: "24px", color: "#334155" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24, flexWrap: "wrap", gap: 16 }}>
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 700, color: "#0f172a", marginBottom: 4 }}>Laporan Agregasi PKH</h2>
            <p style={{ fontSize: 13, color: "#64748b" }}>Ringkasan laporan graduasi dan jumlah penerima bantuan sosial PKH Kabupaten Purwakarta</p>
          </div>
          <button
            onClick={() => window.print()}
            style={{
              padding: "8px 16px",
              borderRadius: 8,
              background: "#0284c7",
              color: "#fff",
              border: "none",
              cursor: "pointer",
              fontWeight: 600,
              fontSize: 13,
            }}
          >
            Cetak Laporan
          </button>
        </div>

        {loading ? (
          <div style={{ padding: "40px", textAlign: "center", color: "#94a3b8" }}>Memuat data laporan...</div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 16 }}>
            <div style={{ background: "#f8fafc", padding: "20px", borderRadius: 12, border: "1px solid #f1f5f9" }}>
              <div style={{ fontSize: 13, color: "#64748b", marginBottom: 6 }}>Total Penerima PKH</div>
              <div style={{ fontSize: 24, fontWeight: 700, color: "#0284c7" }}>{stats?.totalPenerima ?? 0} Orang</div>
            </div>
            <div style={{ background: "#f8fafc", padding: "20px", borderRadius: 12, border: "1px solid #f1f5f9" }}>
              <div style={{ fontSize: 13, color: "#64748b", marginBottom: 6 }}>Jumlah Desa/Kelurahan</div>
              <div style={{ fontSize: 24, fontWeight: 700, color: "#16a34a" }}>{stats?.totalDesa ?? 0} Desa</div>
            </div>
            <div style={{ background: "#f8fafc", padding: "20px", borderRadius: 12, border: "1px solid #f1f5f9" }}>
              <div style={{ fontSize: 13, color: "#64748b", marginBottom: 6 }}>Jumlah Kecamatan</div>
              <div style={{ fontSize: 24, fontWeight: 700, color: "#9333ea" }}>{stats?.totalKecamatan ?? 0} Kecamatan</div>
            </div>
          </div>
        )}
      </div>

      <section style={{ marginTop: 20, background: "#fff", borderRadius: 14, border: "1px solid #e8eef4", padding: 24, color: "#334155" }}>
        <div style={{ marginBottom: 20 }}>
          <h2 style={{ fontSize: 18, fontWeight: 700, color: "#0f172a", marginBottom: 4 }}>Ekspor Data WebGIS</h2>
          <p style={{ fontSize: 13, color: "#64748b" }}>
            Filter data warga atau batas wilayah, lalu unduh dalam format Excel, Shapefile, atau GeoJSON.
          </p>
        </div>

        {regionsError && (
          <div role="alert" style={{ background: "#fef2f2", color: "#991b1b", padding: "12px 16px", borderRadius: 8, fontSize: 13, marginBottom: 16 }}>
            {regionsError}
          </div>
        )}
        {exportError && (
          <div role="alert" style={{ background: "#fef2f2", color: "#991b1b", padding: "12px 16px", borderRadius: 8, fontSize: 13, marginBottom: 16 }}>
            {exportError}
          </div>
        )}

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 16, alignItems: "end" }}>
          <label style={{ display: "block", fontSize: 13, fontWeight: 600 }}>
            Kecamatan
            <select
              value={kecamatan}
              onChange={(event) => {
                setKecamatan(event.target.value);
                setDesa("");
                setExportError("");
              }}
              disabled={regionsLoading || Boolean(regionsError)}
              style={{ ...fieldStyle, display: "block", marginTop: 6 }}
            >
              <option value="">Semua Kecamatan</option>
              {kecamatanOptions.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          </label>

          <label style={{ display: "block", fontSize: 13, fontWeight: 600 }}>
            Desa/Kelurahan
            <select
              value={desa}
              onChange={(event) => {
                setDesa(event.target.value);
                setExportError("");
              }}
              disabled={!kecamatan || regionsLoading || Boolean(regionsError)}
              style={{ ...fieldStyle, display: "block", marginTop: 6 }}
            >
              <option value="">Semua Desa/Kelurahan</option>
              {desaOptions.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          </label>

          <label style={{ display: "block", fontSize: 13, fontWeight: 600 }}>
            Format Ekspor
            <select
              value={format}
              onChange={(event) => setFormat(event.target.value as ExportFormat)}
              style={{ ...fieldStyle, display: "block", marginTop: 6 }}
            >
              <option value="excel">Excel (.xlsx) - Data warga</option>
              <option value="shp">Shapefile (.zip) - Batas wilayah</option>
              <option value="geojson">GeoJSON - Batas wilayah</option>
            </select>
          </label>

          <button
            type="button"
            onClick={handleExport}
            disabled={exporting || regionsLoading || Boolean(regionsError)}
            style={{
              padding: "10px 16px",
              minHeight: 38,
              borderRadius: 8,
              background: exporting || regionsLoading || regionsError ? "#94a3b8" : "#0284c7",
              color: "#fff",
              border: "none",
              cursor: exporting || regionsLoading || regionsError ? "not-allowed" : "pointer",
              fontWeight: 600,
              fontSize: 13,
            }}
          >
            {exporting ? "Menyiapkan ekspor..." : "Unduh Data"}
          </button>
        </div>
        <p style={{ margin: "14px 0 0", fontSize: 12, color: "#64748b" }}>
          {format === "excel"
            ? "Excel berisi atribut warga sesuai filter wilayah."
            : "Batas wilayah diambil dari data GeoJSON resmi yang tersedia pada aplikasi."}
        </p>
      </section>
    </div>
  );
}
