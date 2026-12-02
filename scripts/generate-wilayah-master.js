/**
 * scripts/generate-wilayah-master.js
 *
 * Membuat app/data/wilayahMaster.json (daftar pasangan Kecamatan–Desa yang sah)
 * dari public/desa.geojson (properti WADMKC + WADMKD).
 *
 * File GeoJSON berukuran ~18 MB, jadi daftar ringkas ini dipakai oleh API & halaman
 * admin untuk validasi (PRD F4). Jalankan ulang jika desa.geojson berubah:
 *
 *   node scripts/generate-wilayah-master.js
 */

const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const src = path.join(root, "public", "desa.geojson");
const out = path.join(root, "app", "data", "wilayahMaster.json");

const geo = JSON.parse(fs.readFileSync(src, "utf8"));
const seen = new Set();
const pairs = [];

for (const f of geo.features) {
  const kecamatan = String(f.properties?.WADMKC ?? "").trim().replace(/\s+/g, " ");
  const desa = String(f.properties?.WADMKD ?? "").trim().replace(/\s+/g, " ");
  if (!kecamatan || !desa) continue;
  const key = `${kecamatan.toLowerCase()}::${desa.toLowerCase()}`;
  if (seen.has(key)) continue;
  seen.add(key);
  pairs.push({ kecamatan, desa });
}

pairs.sort((a, b) => a.kecamatan.localeCompare(b.kecamatan, "id") || a.desa.localeCompare(b.desa, "id"));
fs.writeFileSync(out, JSON.stringify(pairs, null, 2) + "\n");
console.log(`✅ ${pairs.length} pasangan kecamatan–desa ditulis ke ${path.relative(root, out)}`);
