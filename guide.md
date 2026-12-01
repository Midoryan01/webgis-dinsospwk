Spesifikasi Fitur Export Data WebGIS (Dinsos PWK)Dokumen ini berisi rancangan arsitektur, spesifikasi kebutuhan, dan alur kerja (workflow) untuk fitur Export Data pada aplikasi WebGIS Dinsos Purwakarta. Fitur ini memungkinkan pengguna untuk memfilter data berdasarkan wilayah administratif (Kecamatan dan Desa/Kelurahan) serta memilih berbagai opsi format output data (Excel, Shapefile/SHP, dan GeoJSON).
1. Ringkasan FiturSistem menyediakan antarmuka (UI) ekspor data spasial dan atribut warganya/wilayahnya. Pengguna dapat mempersempit cakupan data berdasarkan hierarki wilayah serta mengunduh hasilnya dalam format tabular maupun geospatial vector.
2. Fitur Utama & Kebutuhan SpesifikA. Filter Wilayah (Spatial Filtering)Dropdown Kecamatan:Pengguna dapat memilih satu atau seluruh Kecamatan yang ada di Purwakarta.Dropdown Desa/Kelurahan:Berfungsi secara cascading (opsi Desa/Kelurahan otomatis menyesuaikan berdasarkan Kecamatan yang dipilih).Pengguna dapat memilih satu Desa/Kelurahan tertentu atau "Semua Desa".B. Opsi Format Ekspor (Export Format Option)Pengguna dapat memilih salah satu dari 3 format berkas berikut:FormatJenis DataDeskripsi / Lokasi PenyimpananExcel (.xlsx)TabularBerisi data atribut (data warga/fasilitas) lengkap hasil filter wilayah.Shapefile (.shp)Spasial VectorKompresi bundel berkas .zip (terdiri dari file .shp, .dbf, .shx, .prj).GeoJSON (.geojson)Spasial JSONTersimpan / diakses dari direktori public/ (misal: /public/geojson/...) agar ringan dan cepat diakses secara publik.3. Rancangan Komponen UI (User Interface)Komponen UI ekspor direkomendasikan ditempatkan dalam bentuk modal/card panel pada dashboard map.Contoh Struktur Komponen React / Next.js:app/components/ExportModal.tsxapp/components/filters/RegionFilter.tsx// Alur State Sederhana (Pseudo-code)
interface ExportFilterState {
  kecamatanId: string;
  desaId: string;
  format: 'excel' | 'shp' | 'geojson';
}
4. Arsitektur Data & Folder (GeoJSON Public)Sesuai kebutuhan, berkas GeoJSON diletakkan di direktori publik agar dapat diakses langsung oleh client-side map renderer maupun diunduh langsung tanpa beban berat di server side parsing runtime.Struktur folder yang direkomendasikan pada project:public/
└── geojson/
    ├── kecamatan/
    │   ├── kec-purwakarta.geojson
    │   ├── kec-jatiluhur.geojson
    │   └── ...
    └── desa/
        ├── desa-ciseureuh.geojson
        ├── desa-nagrikaler.geojson
        └── ...
5. Flowchart Alur Ekspor[Pengguna]
   │
   ▼
[Pilih Kecamatan]
   │
   ▼
[Pilih Desa/Kelurahan]
   │
   ▼
[Pilih Format Output]
   ├───> (Excel) ────> Fetch Data API ───> Generate .xlsx (ExcelJS/XLSX) ───> Download
   ├───> (SHP) ──────> Fetch Data API ───> Convert & Zip (shpwrite/shpjs) ──> Download
   └───> (GeoJSON) ──> Ambil dari /public/geojson/ [File Static] ───────────> Download
6. Rencana Implementasi & Library yang DibutuhkanExcel Generation: xlsx atau exceljsSHP Generation: shpwrite (untuk mengonversi GeoJSON/JSON ke format Shapefile .zip di client/server)GeoJSON Helper: Fetch langsung dari path public/geojson/{level}/{id}.geojson7. Catatan Pengembangan Ke Depan (To-Do)[ ] Menyiapkan seluruh master file GeoJSON per Desa dan Kecamatan di folder public/geojson/.[ ] Membikin API endpoint untuk query data tabular berdasarkan kecamatan_id dan desa_id.[ ] Integrasi tombol ekspor pada WargaTable.tsx atau panel navigasi utama WebGIS.