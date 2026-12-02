"use client";

import { useState, useEffect, useTransition, useMemo, useRef } from "react";
import * as XLSX from "xlsx";
import { z } from "zod";
import Pagination from "@/app/components/Pagination";
import { KATEGORI_TEXT_COLOR } from "@/app/utils/komponenColors";
import { resolveWilayah } from "@/app/utils/wilayah";
import { KATEGORI_VALID, isSemuaKomponenKosong, masalahWarga } from "@/app/utils/masalahWarga";
import { hitungKategoriGraduasi, type KomponenPKH } from "@/app/utils/graduasi";

// ─── 1. Skema Validasi Zod untuk Import Warga ───────────────────────────────
const wargaSchema = z.object({
  nama: z.string()
    .min(1, "Nama tidak boleh kosong.")
    .max(100, "Nama terlalu panjang.")
    .transform(val => val.trim().toUpperCase()),
  // Alamat kosong = PERINGATAN (boleh di-push), dicek di validateImportRow
  alamat: z.string()
    .max(255, "Alamat terlalu panjang.")
    .transform(val => val.trim().toUpperCase()),
  kecamatan: z.string()
    .min(1, "Kecamatan tidak boleh kosong.")
    .transform(val => val.trim()),
  desa: z.string()
    .min(1, "Desa/Kelurahan tidak boleh kosong.")
    .transform(val => val.trim()),
  aud: z.coerce.number().int().nonnegative("AUD harus berupa angka >= 0."),
  sd: z.coerce.number().int().nonnegative("SD harus berupa angka >= 0."),
  smp: z.coerce.number().int().nonnegative("SMP harus berupa angka >= 0."),
  sma: z.coerce.number().int().nonnegative("SMA harus berupa angka >= 0."),
  disabilitas: z.coerce.number().int().nonnegative("Disabilitas harus berupa angka >= 0."),
  lansia: z.coerce.number().int().nonnegative("Lansia harus berupa angka >= 0."),
  // Kosong/tidak dikenali = PERINGATAN (boleh di-push, disimpan kosong), dicek di validateImportRow
  kategoriGraduasi: z.union([z.enum(["Rendah", "Sedang", "Tinggi"]), z.literal("")]),
});

type WargaInput = z.infer<typeof wargaSchema>;

// ─── Validasi import ────────────────────────────────────────────────────────
// ERROR      → status INVALID, TIDAK bisa di-push (nama kosong, wilayah tidak cocok, angka salah).
// PERINGATAN → status PERINGATAN, boleh di-push (dicentang manual); setelah tersimpan diberi
//              highlight kuning di tab Daftar (komponen kosong, alamat kosong).
// KOREKSI    → info saja (status tetap VALID): Kategori Graduasi SELALU dihitung dengan rumus
//              (app/utils/graduasi.ts). Jika kolom Excel kosong/berbeda, nilainya diisi/dibetulkan
//              dan baris diberi highlight biru.
const KOMPONEN_KOSONG_ERROR = "Semua komponen PKH kosong (AUD, SD, SMP, SMA, Disabilitas, Lansia).";
const ALAMAT_KOSONG_WARNING = "alamat: Alamat kosong.";
const WILAYAH_ERROR_PREFIX = "wilayah: ";
const KOREKSI_DIISI = "Diisi otomatis";
const KOREKSI_DIGANTI = "Dikoreksi";

/**
 * Validasi satu baris import.
 * @param kategoriExcel isi asli kolom "Kategori GRADUASI" di Excel (untuk keterangan koreksi).
 */
function validateImportRow(
  raw: Record<string, unknown>,
  kategoriExcel: string,
): Pick<ParsedRow, "data" | "status" | "errors" | "warnings" | "notes"> {
  // Kategori graduasi selalu mengikuti rumus, apa pun isi Excel.
  const kategoriRumus = hitungKategoriGraduasi(raw as unknown as KomponenPKH);
  const input: Record<string, unknown> = { ...raw, kategoriGraduasi: kategoriRumus };

  const result = wargaSchema.safeParse(input);
  const errors = result.success
    ? []
    : result.error.issues.map(err => `${err.path.join(".")}: ${err.message}`);

  const warnings: string[] = [];
  if (isSemuaKomponenKosong(input)) warnings.push(KOMPONEN_KOSONG_ERROR);
  if (!String(input.alamat ?? "").trim()) warnings.push(ALAMAT_KOSONG_WARNING);

  // Keterangan koreksi graduasi (highlight biru)
  const notes: string[] = [];
  const excel = kategoriExcel.trim();
  const excelNorm = KATEGORI_VALID.find(k => k.toLowerCase() === excel.toLowerCase()) ?? excel;
  if (!excel) {
    if (kategoriRumus) notes.push(`${KOREKSI_DIISI}: Graduasi kosong di Excel → ${kategoriRumus}`);
  } else if (excelNorm !== kategoriRumus) {
    notes.push(`${KOREKSI_DIGANTI}: Graduasi "${excel}" → ${kategoriRumus || "(kosong)"}`);
  }

  // PRD F4: pasangan kecamatan + desa harus ada di data master wilayah
  const desaRaw = String(raw.desa ?? "").trim();
  let data = result.success ? result.data : (input as WargaInput);
  if (desaRaw) {
    const wilayah = resolveWilayah(String(raw.kecamatan ?? ""), desaRaw);
    if (wilayah.ok) {
      data = { ...data, kecamatan: wilayah.kecamatan, desa: wilayah.desa }; // ejaan resmi
    } else {
      // Pesan wilayah lebih spesifik → buang error generik "kecamatan kosong"
      const i = errors.findIndex(e => e.startsWith("kecamatan:"));
      if (i >= 0) errors.splice(i, 1);
      errors.push(`${WILAYAH_ERROR_PREFIX}${wilayah.error}`);
    }
  }

  return {
    data,
    status: errors.length > 0 ? "INVALID" : warnings.length > 0 ? "PERINGATAN" : "VALID",
    errors,
    warnings,
    notes,
  };
}

interface ParsedRow {
  index: number;
  data: WargaInput;
  /** VALID & PERINGATAN boleh di-push; INVALID tidak. */
  status: "VALID" | "PERINGATAN" | "INVALID";
  errors: string[];   // level ERROR (blokir)
  warnings: string[]; // level PERINGATAN (boleh push, dicentang manual)
  notes: string[];    // info koreksi graduasi otomatis (highlight biru)
  kategoriExcel: string; // isi asli kolom Kategori GRADUASI di Excel
  acc: boolean;
}

/** Baris boleh di-ACC & di-push jika tidak punya ERROR. */
const isPushable = (r: ParsedRow) => r.status !== "INVALID";

/** Field read-only di form Tambah/Edit: kategori graduasi dihitung otomatis dari komponen. */
function KategoriOtomatisField({ komponen }: { komponen: KomponenPKH }) {
  const kategori = hitungKategoriGraduasi(komponen);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", border: "1px dashed var(--border)", borderRadius: 8, background: "var(--surface-2)" }}>
      <GraduasiBadge kategori={kategori} />
      <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
        {kategori
          ? "Dihitung dari komponen: AUD/SD → Rendah, SMP/Disabilitas → Sedang, SMA/Lansia → Tinggi"
          : "Isi minimal satu komponen untuk menentukan kategori"}
      </span>
    </div>
  );
}

/** Badge kategori graduasi (Rendah hijau · Sedang kuning/oranye · Tinggi merah · kosong "-"). */
function GraduasiBadge({ kategori, otomatis = false }: { kategori: string; otomatis?: boolean }) {
  const c = GRAD_COLOR[kategori as keyof typeof GRAD_COLOR] ?? { bg: "rgba(245, 158, 11, 0.18)", text: "#b45309" };
  return (
    <span
      title={otomatis ? "Dihitung otomatis dari komponen" : undefined}
      style={{ padding: "3px 6px", borderRadius: 4, fontSize: 11, fontWeight: 700, background: c.bg, color: c.text, whiteSpace: "nowrap" }}
    >
      {kategori || "-"}{otomatis ? " (otomatis)" : ""}
    </span>
  );
}

// Interface untuk data Warga dari database
interface WargaDb {
  id: number;
  desaId: number;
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

type SortField = "id" | "nama" | "alamat" | "kecamatan" | "desa" | "aud" | "sd" | "smp" | "sma" | "disabilitas" | "lansia" | "kategoriGraduasi";

// Warna indikator per kategori graduasi (konsisten di tabel & map) — sumber: app/utils/komponenColors.ts
// Rendah = hijau (AUD, SD) · Sedang = kuning/oranye (SMP, Disabilitas) · Tinggi = merah (SMA, Lansia)
const GRAD_COLOR = {
  Rendah:  { text: KATEGORI_TEXT_COLOR.Rendah, bg: "rgba(34, 197, 94, 0.15)" },  // hijau
  Sedang:  { text: KATEGORI_TEXT_COLOR.Sedang, bg: "rgba(234, 179, 8, 0.15)" },  // kuning/oranye
  Tinggi:  { text: KATEGORI_TEXT_COLOR.Tinggi, bg: "rgba(239, 68, 68, 0.12)" },  // merah
  default: { text: "var(--text-muted, #64748b)", bg: "transparent" },
} as const;

/** Kembalikan style warna angka kolom sesuai kategori JIKA kolom itu relevan */
function getNumCellStyle(
  val: number,
  colCategoryOrRelevant: string | boolean,
  kategori?: string
): React.CSSProperties {
  if (val === 0) return { textAlign: "center" as const, padding: "12px 16px" };
  
  if (typeof colCategoryOrRelevant === "string") {
    const c = GRAD_COLOR[colCategoryOrRelevant as keyof typeof GRAD_COLOR] ?? GRAD_COLOR.default;
    return {
      textAlign: "center" as const,
      padding: "12px 16px",
      fontWeight: 700,
      color: c.text,
    };
  }

  if (!colCategoryOrRelevant) return { textAlign: "center" as const, padding: "12px 16px" };
  const c = GRAD_COLOR[(kategori ?? "") as keyof typeof GRAD_COLOR] ?? GRAD_COLOR.default;
  return {
    textAlign: "center" as const,
    padding: "12px 16px",
    fontWeight: 700,
    color: c.text,
  };
}

export default function PenerimaPage() {
  const [activeTab, setActiveTab] = useState<"daftar" | "import">("daftar");
  // Buka langsung tab Import dari tautan /admin/penerima?tab=import (Akses Cepat di dashboard)
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") === "import") setActiveTab("import");
  }, []);
  const [wargaList, setWargaList] = useState<WargaDb[]>([]);
  const [selectedWargaIds, setSelectedWargaIds] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(true);
  const [isPending, startTransition] = useTransition();

  // Filter & Search states (Daftar)
  const [searchNama, setSearchNama] = useState("");
  const [searchAlamat, setSearchAlamat] = useState("");
  const [filterKec, setFilterKec] = useState("");
  const [filterDesa, setFilterDesa] = useState("");
  const [filterGraduasi, setFilterGraduasi] = useState("");
  const [filterKomponen, setFilterKomponen] = useState(""); // "" | "aud" | "sd" | "smp" | "sma" | "disabilitas" | "lansia" | "ada"
  const [filterStatusData, setFilterStatusData] = useState(""); // "" | "bermasalah" | "lengkap"

  // Sorting states
  const [sortField, setSortField] = useState<SortField | null>("nama");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");

  // Pagination states (Tab 1: Daftar)
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Pagination states (Tab 2: Import Preview)
  const [importPage, setImportPage] = useState(1);
  const [importPageSize, setImportPageSize] = useState(10);

  // Import states
  const [importRows, setImportRows] = useState<ParsedRow[]>([]);
  const [dragging, setDragging] = useState(false);
  const [editingRowIndex, setEditingRowIndex] = useState<number | null>(null);
  const [editingData, setEditingData] = useState<WargaInput | null>(null);
  const [pushStatus, setPushStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState("");

  // Toast / Notifikasi
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null);

  // Manual Add Modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [form, setForm] = useState({
    nama: "", alamat: "", kecamatan: "", desa: "",
    aud: 0, sd: 0, smp: 0, sma: 0, disabilitas: 0, lansia: 0,
    kategoriGraduasi: "Sedang"
  });
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  // Edit Warga Modal State
  const [editingWarga, setEditingWarga] = useState<WargaDb | null>(null);
  const [editForm, setEditForm] = useState({
    nama: "", alamat: "", kecamatan: "", desa: "",
    aud: 0, sd: 0, smp: 0, sma: 0, disabilitas: 0, lansia: 0,
    kategoriGraduasi: "Sedang"
  });
  const [editFormErrors, setEditFormErrors] = useState<Record<string, string>>({});

  // Delete Warga Modal State
  const [deletingWarga, setDeletingWarga] = useState<WargaDb | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [bulkDeleteTarget, setBulkDeleteTarget] = useState<
    | { kind: "selected"; ids: number[] }
    | { kind: "desa"; desaId: number; desaName: string; count: number }
    | null
  >(null);
  const [bulkDeleteLoading, setBulkDeleteLoading] = useState(false);
  const selectPageRef = useRef<HTMLInputElement>(null);

  const openEditModal = (w: WargaDb) => {
    setEditingWarga(w);
    setEditForm({
      nama: w.nama,
      alamat: w.alamat,
      kecamatan: w.kecamatan,
      desa: w.desa,
      aud: w.aud,
      sd: w.sd,
      smp: w.smp,
      sma: w.sma,
      disabilitas: w.disabilitas,
      lansia: w.lansia,
      kategoriGraduasi: w.kategoriGraduasi || "Sedang",
    });
    setEditFormErrors({});
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingWarga) return;
    const errs: Record<string, string> = {};
    if (!editForm.nama.trim()) errs.nama = "Nama lengkap wajib diisi.";
    if (!editForm.alamat.trim()) errs.alamat = "Alamat lengkap wajib diisi.";
    if (!editForm.kecamatan) errs.kecamatan = "Kecamatan wajib diisi.";
    if (!editForm.desa.trim()) errs.desa = "Desa/Kelurahan wajib diisi.";
    if (Object.keys(errs).length > 0) {
      setEditFormErrors(errs);
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`/api/warga/${editingWarga.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        // Kategori graduasi selalu hasil rumus (server juga menghitung ulang)
        body: JSON.stringify({ ...editForm, kategoriGraduasi: hitungKategoriGraduasi(editForm) })
      });
      const result = await res.json();
      if (res.ok) {
        showToast("success", `Data warga ${editForm.nama} berhasil diperbarui.`);
        setEditingWarga(null);
        loadWarga();
      } else {
        showToast("error", result.error || "Gagal memperbarui data.");
      }
    } catch (err) {
      showToast("error", "Gagal menghubungi database.");
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deletingWarga) return;
    setDeleteLoading(true);
    try {
      const res = await fetch(`/api/warga/${deletingWarga.id}`, {
        method: "DELETE"
      });
      const result = await res.json();
      if (res.ok) {
        showToast("success", `Data warga ${deletingWarga.nama} berhasil dihapus.`);
        setSelectedWargaIds(prev => new Set([...prev].filter(id => id !== deletingWarga.id)));
        setDeletingWarga(null);
        loadWarga();
      } else {
        showToast("error", result.error || "Gagal menghapus data.");
      }
    } catch (err) {
      showToast("error", "Gagal menghubungi database.");
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleBulkDeleteConfirm = async () => {
    if (!bulkDeleteTarget) return;
    setBulkDeleteLoading(true);
    try {
      const body = bulkDeleteTarget.kind === "selected"
        ? { scope: "selected", ids: bulkDeleteTarget.ids }
        : { scope: "desa", desaId: bulkDeleteTarget.desaId };
      const res = await fetch("/api/warga/bulk-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await res.json();
      if (!res.ok) {
        showToast("error", result.error || "Gagal menghapus data warga.");
        return;
      }

      const location = bulkDeleteTarget.kind === "desa" ? ` dari Desa ${bulkDeleteTarget.desaName}` : "";
      showToast("success", `${result.deletedCount} data warga berhasil dihapus${location}.`);
      setSelectedWargaIds(new Set());
      setBulkDeleteTarget(null);
      await loadWarga();
    } catch (err) {
      showToast("error", "Gagal menghubungi database.");
    } finally {
      setBulkDeleteLoading(false);
    }
  };

  // ── Fetch data warga dari database
  const loadWarga = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/warga");
      if (res.ok) {
        const data = await res.json();
        setWargaList(data);
      } else {
        showToast("error", "Gagal memuat data warga dari server.");
      }
    } catch (err) {
      showToast("error", "Koneksi ke server terputus.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadWarga();
    // Pencocokan desa → kecamatan kini memakai data master wilayah (resolveWilayah, PRD F4).
  }, []);

  const showToast = (type: "success" | "error" | "info", message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  // ── Sorting Toggle Helper
  const handleSort = (field: SortField) => {
    if (sortField === field) {
      if (sortDirection === "asc") setSortDirection("desc");
      else {
        setSortField(null);
        setSortDirection("asc");
      }
    } else {
      setSortField(field);
      setSortDirection("asc");
    }
  };

  // ── Reset Filters Helper
  const resetFilters = () => {
    setSearchNama("");
    setSearchAlamat("");
    setFilterKec("");
    setFilterDesa("");
    setFilterGraduasi("");
    setFilterKomponen("");
    setFilterStatusData("");
    setSortField("nama");
    setSortDirection("asc");
    setCurrentPage(1);
  };

  const isAnyFilterActive = !!(
    searchNama ||
    searchAlamat ||
    filterKec ||
    filterDesa ||
    filterGraduasi ||
    filterKomponen ||
    filterStatusData ||
    (sortField && sortField !== "nama") ||
    sortDirection !== "asc"
  );

  // Jumlah data tersimpan yang bermasalah (level PERINGATAN) → label filter "Status Data"
  const jumlahBermasalah = useMemo(() => wargaList.filter(w => masalahWarga(w).length > 0).length, [wargaList]);

  // ── Helper List filter
  const uniqueKecamatans = useMemo(() => {
    return Array.from(new Set(wargaList.map(w => w.kecamatan))).sort();
  }, [wargaList]);

  // Opsi filter desa: value = "kecamatan::desa" agar desa bernama sama di kecamatan
  // berbeda (mis. Citalang) tetap terpisah (PRD F4). Nama kecamatan ditampilkan bila nama desa ganda.
  const uniqueDesas = useMemo(() => {
    const filtered = filterKec ? wargaList.filter(w => w.kecamatan === filterKec) : wargaList;
    const pairs = new Map<string, { value: string; desa: string; kecamatan: string }>();
    filtered.forEach(w => {
      const value = `${w.kecamatan}::${w.desa}`;
      if (!pairs.has(value)) pairs.set(value, { value, desa: w.desa, kecamatan: w.kecamatan });
    });
    const list = [...pairs.values()];
    const nameCount = new Map<string, number>();
    list.forEach(p => nameCount.set(p.desa, (nameCount.get(p.desa) ?? 0) + 1));
    return list
      .map(p => ({ value: p.value, label: (nameCount.get(p.desa) ?? 0) > 1 ? `${p.desa} (Kec. ${p.kecamatan})` : p.desa }))
      .sort((a, b) => a.label.localeCompare(b.label, "id"));
  }, [wargaList, filterKec]);

  // ── Filter & Sorting Calculation
  const filteredAndSortedWarga = useMemo(() => {
    let result = wargaList.filter(w => {
      const matchNama = !searchNama || w.nama.toLowerCase().includes(searchNama.toLowerCase().trim());
      const matchAlamat = !searchAlamat || w.alamat.toLowerCase().includes(searchAlamat.toLowerCase().trim());
      const matchKec = !filterKec || w.kecamatan === filterKec;
      const matchDesa = !filterDesa || `${w.kecamatan}::${w.desa}` === filterDesa;
      const matchGraduasi = !filterGraduasi || w.kategoriGraduasi === filterGraduasi;

      let matchKomponen = true;
      if (filterKomponen === "aud") matchKomponen = w.aud > 0;
      else if (filterKomponen === "sd") matchKomponen = w.sd > 0;
      else if (filterKomponen === "smp") matchKomponen = w.smp > 0;
      else if (filterKomponen === "sma") matchKomponen = w.sma > 0;
      else if (filterKomponen === "disabilitas") matchKomponen = w.disabilitas > 0;
      else if (filterKomponen === "lansia") matchKomponen = w.lansia > 0;
      else if (filterKomponen === "ada") matchKomponen = (w.aud + w.sd + w.smp + w.sma + w.disabilitas + w.lansia) > 0;

      const bermasalah = masalahWarga(w).length > 0;
      const matchStatusData =
        !filterStatusData || (filterStatusData === "bermasalah" ? bermasalah : !bermasalah);

      return matchNama && matchAlamat && matchKec && matchDesa && matchGraduasi && matchKomponen && matchStatusData;
    });

    if (sortField) {
      result.sort((a, b) => {
        let valA: any = a[sortField];
        let valB: any = b[sortField];

        if (typeof valA === "string") valA = valA.toLowerCase();
        if (typeof valB === "string") valB = valB.toLowerCase();

        if (valA < valB) return sortDirection === "asc" ? -1 : 1;
        if (valA > valB) return sortDirection === "asc" ? 1 : -1;
        return 0;
      });
    }

    return result;
  }, [wargaList, searchNama, searchAlamat, filterKec, filterDesa, filterGraduasi, filterKomponen, filterStatusData, sortField, sortDirection]);

  // Reset current page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchNama, searchAlamat, filterKec, filterDesa, filterGraduasi, filterKomponen, filterStatusData, sortField, sortDirection]);

  // ── Paginated Warga Slicing
  const paginatedWarga = useMemo(() => {
    if (pageSize === -1) return filteredAndSortedWarga;
    const start = (currentPage - 1) * pageSize;
    return filteredAndSortedWarga.slice(start, start + pageSize);
  }, [filteredAndSortedWarga, currentPage, pageSize]);

  const totalPages = pageSize === -1 ? 1 : Math.ceil(filteredAndSortedWarga.length / pageSize);

  const selectedOnPage = paginatedWarga.filter(w => selectedWargaIds.has(w.id)).length;
  const allPageSelected = paginatedWarga.length > 0 && selectedOnPage === paginatedWarga.length;
  const somePageSelected = selectedOnPage > 0 && !allPageSelected;
  const selectedDesa = filterDesa
    ? wargaList.find(w => `${w.kecamatan}::${w.desa}` === filterDesa)
    : undefined;
  const selectedDesaCount = selectedDesa
    ? wargaList.filter(w => w.desaId === selectedDesa.desaId).length
    : 0;

  useEffect(() => {
    if (selectPageRef.current) selectPageRef.current.indeterminate = somePageSelected;
  }, [somePageSelected]);

  const handleSelectPage = (checked: boolean) => {
    setSelectedWargaIds(prev => {
      const next = new Set(prev);
      paginatedWarga.forEach(w => checked ? next.add(w.id) : next.delete(w.id));
      return next;
    });
  };

  const handleSelectDesa = () => {
    if (!selectedDesa) return;
    const desaIds = wargaList.filter(w => w.desaId === selectedDesa.desaId).map(w => w.id);
    setSelectedWargaIds(prev => new Set([...prev, ...desaIds]));
    showToast("info", `${desaIds.length} warga Desa ${selectedDesa.desa} ditambahkan ke pilihan.`);
  };

  // ── Paginated Import Rows
  const paginatedImportRows = useMemo(() => {
    if (importPageSize === -1) return importRows;
    const start = (importPage - 1) * importPageSize;
    return importRows.slice(start, start + importPageSize);
  }, [importRows, importPage, importPageSize]);

  const totalImportPages = importPageSize === -1 ? 1 : Math.ceil(importRows.length / importPageSize);

  // Rincian alasan INVALID: jumlah baris per alasan (satu baris bisa punya >1 alasan).
  // Rincian alasan INVALID (errors) & PERINGATAN (warnings): jumlah baris per alasan.
  const [invalidBreakdown, warningBreakdown, koreksiBreakdown] = useMemo(() => {
    const LABEL: Record<string, string> = {
      nama: "Nama", alamat: "Alamat kosong", kecamatan: "Kecamatan", desa: "Desa",
      aud: "AUD", sd: "SD", smp: "SMP", sma: "SMA", disabilitas: "Disabilitas", lansia: "Lansia",
      kategoriGraduasi: "Graduasi kosong",
      wilayah: "Kecamatan/Desa tidak cocok",
    };
    const label = (m: string) =>
      m === KOMPONEN_KOSONG_ERROR ? "Komponen kosong" : LABEL[m.split(":")[0]] ?? m.split(":")[0];
    const tally = (pick: (r: ParsedRow) => string[]) => {
      const counts = new Map<string, number>();
      for (const row of importRows) {
        new Set(pick(row).map(label)).forEach(r => counts.set(r, (counts.get(r) ?? 0) + 1));
      }
      return [...counts.entries()].sort((a, b) => b[1] - a[1]);
    };
    return [
      tally(r => (r.status === "INVALID" ? r.errors : [])),
      tally(r => (r.status === "PERINGATAN" ? r.warnings : [])),
      tally(r => r.notes), // "Diisi otomatis" / "Dikoreksi"
    ];
  }, [importRows]);
  const jumlahDikoreksi = useMemo(() => importRows.filter(r => r.notes.length > 0).length, [importRows]);

  useEffect(() => {
    setImportPage(1);
  }, [importRows.length]);

  // ── Parse Excel ke JSON
  const handleFileUpload = (file: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: "array" });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        const rawJson = XLSX.utils.sheet_to_json(worksheet);

        if (rawJson.length === 0) {
          showToast("error", "File excel kosong.");
          return;
        }

        // ── Validasi header wajib
        const firstRow = rawJson[0] as any;
        const requiredHeaders = [
          { key: ["aud", "anakusiadini"], label: "AUD" },
          { key: ["sd", "sekolahdasar"], label: "SD" },
          { key: ["smp", "sekolahmenengahpertama"], label: "SMP" },
          { key: ["sma", "sekolahmenengahatas"], label: "SMA" },
          { key: ["disabilitas", "cacat"], label: "DISABILITAS" },
          { key: ["lansia", "tua"], label: "LANSIA" },
          // "Kategori GRADUASI" opsional — kategori selalu dihitung otomatis dengan rumus (app/utils/graduasi.ts)
        ];
        const normalize = (s: string) => s.toLowerCase().replace(/[\s_\-\.]/g, "");
        const rowKeys = Object.keys(firstRow).map(normalize);
        const missing = requiredHeaders.filter(h =>
          !h.key.some(k => rowKeys.includes(normalize(k)))
        );
        if (missing.length > 0) {
          const missingLabels = missing.map(h => `"${h.label}"`).join(", ");
          showToast("error", `Kolom tidak ditemukan: ${missingLabels}. Periksa format Excel.`);
          return;
        }

        // Map dan Validasi tiap baris
        const validated: ParsedRow[] = rawJson.map((row: any, idx) => {
          const mapped = mapExcelRowToWarga(row);
          const kategoriExcel = mapped.kategoriGraduasi;
          const { data, status, errors, warnings, notes } = validateImportRow(mapped, kategoriExcel);
          return {
            index: idx,
            data,
            status,
            errors,
            warnings,
            notes,
            kategoriExcel,
            // Auto ACC hanya untuk VALID. PERINGATAN harus dicentang manual oleh operator
            // (tetap boleh di-push); INVALID tidak bisa dicentang sama sekali.
            acc: status === "VALID",
          };
        });

        // Urutan: INVALID → PERINGATAN → VALID dikoreksi → VALID (urutan asli dipertahankan
        // di tiap kelompok). Index disusun ulang karena index dipakai sebagai posisi array.
        const rank = (r: ParsedRow) =>
          r.status === "INVALID" ? 0 : r.status === "PERINGATAN" ? 1 : r.notes.length > 0 ? 2 : 3;
        const parsed = [...validated]
          .sort((a, b) => rank(a) - rank(b))
          .map((r, i) => ({ ...r, index: i }));
        const jumlahInvalid = parsed.filter(r => r.status === "INVALID").length;
        const jumlahPeringatan = parsed.filter(r => r.status === "PERINGATAN").length;
        const jumlahKoreksi = parsed.filter(r => r.notes.length > 0).length;
        const infoKoreksi = jumlahKoreksi > 0 ? ` Graduasi ${jumlahKoreksi} baris diisi/dikoreksi otomatis (biru).` : "";

        setImportRows(parsed);
        if (jumlahInvalid > 0 || jumlahPeringatan > 0) {
          showToast(
            "error",
            `Memuat ${parsed.length} baris: ${jumlahInvalid} INVALID (tidak bisa di-push), ${jumlahPeringatan} PERINGATAN (dicentang manual).${infoKoreksi}`,
          );
        } else if (jumlahKoreksi > 0) {
          showToast("info", `Berhasil memuat ${parsed.length} baris.${infoKoreksi}`);
        } else {
          showToast("info", `Berhasil memuat ${parsed.length} baris dari Excel.`);
        }
      } catch (err) {
        showToast("error", "Gagal memproses file excel. Pastikan format benar.");
      }
    };
    reader.readAsArrayBuffer(file);
  };

  // Mapper kolom Excel berdasarkan NAMA HEADER (case-insensitive & space-insensitive)
  const mapExcelRowToWarga = (row: any) => {
    const normalize = (s: string) => s.toLowerCase().replace(/[\s_\-\.]/g, "");
    const getVal = (keys: string[], fallback: any = "") => {
      for (const k of Object.keys(row)) {
        const normKey = normalize(k);
        if (keys.some(key => normalize(key) === normKey)) {
          return row[k];
        }
      }
      return fallback;
    };

    const desaVal = String(getVal(["desa", "kelurahan", "village"])).trim();
    let kecVal = String(getVal(["kecamatan", "subdistrict"])).trim();
    if (!kecVal && desaVal) {
      // Isi otomatis hanya jika nama desa unik di data master (PRD F4).
      // Desa bernama ganda (mis. Citalang) dibiarkan kosong → ditandai INVALID.
      const wilayah = resolveWilayah("", desaVal);
      kecVal = wilayah.ok ? wilayah.kecamatan : "";
    }

    // Ambil Kategori GRADUASI langsung dari Excel — JANGAN kalkulasi ulang
    // Header Excel: "Kategori GRADUASI" → normalize → "kategorigraduasi"
    const rawKatGrad = String(getVal(["Kategori GRADUASI", "kategoriGraduasi", "graduasi", "statusgraduasi"], "")).trim();
    // Disimpan apa adanya hanya untuk keterangan koreksi; nilai akhir dihitung dengan rumus.
    const katGrad = rawKatGrad;

    return {
      nama: String(getVal(["nama", "namalengkap", "pengurus", "warga"])).trim(),
      alamat: String(getVal(["alamat", "alamatlengkap", "jalan"])).trim(),
      kecamatan: kecVal,
      desa: desaVal,
      aud: Number(getVal(["aud", "anakusiadini"], 0)) || 0,
      sd: Number(getVal(["sd", "sekolahdasar"], 0)) || 0,
      smp: Number(getVal(["smp", "sekolahmenengahpertama"], 0)) || 0,
      sma: Number(getVal(["sma", "sekolahmenengahatas"], 0)) || 0,
      disabilitas: Number(getVal(["disabilitas", "cacat"], 0)) || 0,
      lansia: Number(getVal(["lansia", "tua"], 0)) || 0,
      kategoriGraduasi: katGrad,
    };
  };

  // ── Download Template Excel
  const downloadTemplate = () => {
    const wsData = [
      // KECAMATAN wajib untuk desa bernama ganda (mis. Citalang di Purwakarta & Tegalwaru) — PRD F4
      [ "NO", "PENGURUS", "ALAMAT", "AUD", "SD", "SMP", "SMA", "DISABILITAS", "LANSIA", "KECAMATAN", "KELURAHAN", "Kategori GRADUASI"],
      [ 1, "ACEM", "KP PANGUPUKAN RT 001 RW 001", 0, 0, 0, 0, 0, 1, "PURWAKARTA", "MUNJULJAYA", "Sedang"]
    ];
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    XLSX.utils.book_append_sheet(wb, ws, "Template");
    XLSX.writeFile(wb, "template_import_pkh.xlsx");
  };

  // ── Drag and Drop handlers
  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.type === "dragenter" || e.type === "dragover") setDragging(true);
    else if (e.type === "dragleave") setDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.name.match(/\.(xlsx|xls)$/i)) {
      handleFileUpload(file);
    } else {
      showToast("error", "Format file harus .xlsx atau .xls");
    }
  };

  // ── Edit Row Inline
  const startEditRow = (row: ParsedRow) => {
    setEditingRowIndex(row.index);
    setEditingData({ ...row.data });
  };

  const saveEditRow = (idx: number) => {
    if (!editingData) return;

    const { data, status, errors, warnings, notes } = validateImportRow(editingData, importRows[idx].kategoriExcel);
    const updated = [...importRows];

    updated[idx] = {
      ...updated[idx],
      data,
      status,
      errors,
      warnings,
      notes,
      acc: status !== "INVALID" ? updated[idx].acc : false, // Reset ACC jika menjadi invalid
    };

    setImportRows(updated);
    setEditingRowIndex(null);
    setEditingData(null);
    showToast("success", "Baris berhasil diperbarui.");
  };

  const handleEditFieldChange = (field: keyof WargaInput, value: any) => {
    if (!editingData) return;
    setEditingData({
      ...editingData,
      [field]: value
    });
  };

  const deleteRow = (idx: number) => {
    setImportRows(importRows.filter(r => r.index !== idx).map((r, i) => ({ ...r, index: i })));
    showToast("info", "Baris dihapus dari daftar import.");
  };

  const toggleAcc = (idx: number) => {
    const updated = [...importRows];
    if (updated[idx].status === "INVALID") {
      showToast("error", "Data tidak valid tidak dapat dicentang ACC.");
      return;
    }
    updated[idx].acc = !updated[idx].acc;
    setImportRows(updated);
  };

  const toggleSelectAllValid = (checked: boolean) => {
    const updated = importRows.map(row => {
      if (isPushable(row)) {
        return { ...row, acc: checked };
      }
      return row;
    });
    setImportRows(updated);
  };

  // ── Push data valid ke Database via API
  const pushToDatabase = async () => {
    const approvedRows = importRows.filter(r => r.acc && isPushable(r)).map(r => r.data);
    if (approvedRows.length === 0) {
      showToast("error", "Tidak ada baris VALID/PERINGATAN yang dicentang ACC.");
      return;
    }

    setPushStatus("loading");
    setErrorMessage("");
    try {
      const res = await fetch("/api/warga/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wargaList: approvedRows })
      });

      const result = await res.json();
      if (res.ok) {
        setPushStatus("success");
        const detail = result.created !== undefined
          ? ` (${result.created} baru, ${result.updated} diperbarui)`
          : "";
        showToast("success", `${result.count} data berhasil disimpan ke Database.${detail}`);
        setImportRows([]);
        loadWarga();
        setActiveTab("daftar");
      } else {
        setPushStatus("error");
        const msg = result.error || "Gagal memasukkan data ke database.";
        setErrorMessage(msg);
        showToast("error", msg);
      }
    } catch (err) {
      setPushStatus("error");
      const msg = "Koneksi gagal. Pastikan server berjalan dan coba lagi.";
      setErrorMessage(msg);
      showToast("error", msg);
    }
  };

  // ── Manual Add Handlers
  const validateForm = () => {
    const errs: Record<string, string> = {};
    if (!form.nama.trim()) errs.nama = "Nama lengkap wajib diisi.";
    if (!form.alamat.trim()) errs.alamat = "Alamat lengkap wajib diisi.";
    if (!form.kecamatan) errs.kecamatan = "Kecamatan wajib diisi.";
    if (!form.desa.trim()) errs.desa = "Desa/Kelurahan wajib diisi.";
    return errs;
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs = validateForm();
    if (Object.keys(errs).length > 0) {
      setFormErrors(errs);
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/warga", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Kategori graduasi selalu hasil rumus (server juga menghitung ulang)
        body: JSON.stringify({ ...form, kategoriGraduasi: hitungKategoriGraduasi(form) })
      });
      const result = await res.json();
      if (res.ok) {
        showToast("success", `Data warga ${form.nama} berhasil disimpan.`);
        setShowAddModal(false);
        setForm({
           nama: "", alamat: "", kecamatan: "", desa: "",
          aud: 0, sd: 0, smp: 0, sma: 0, disabilitas: 0, lansia: 0,
          kategoriGraduasi: "Sedang"
        });
        setFormErrors({});
        loadWarga();
      } else {
        showToast("error", result.error || "Gagal menyimpan data.");
      }
    } catch (err) {
      showToast("error", "Gagal menghubungi database.");
    } finally {
      setLoading(false);
    }
  };

  const allValidAccSelected = importRows.length > 0 && importRows.filter(isPushable).every(r => r.acc);

  return (
    <div style={{ padding: "0 8px", fontFamily: "'Inter', sans-serif" }}>
      {/* Toast Notification */}
      {toast && (
        <div style={{
          position: "fixed", bottom: 24, right: 24, zIndex: 9999,
          background: toast.type === "success" ? "var(--success, #15803d)" : toast.type === "error" ? "var(--error, #b91c1c)" : "var(--primary, #1d4ed8)",
          color: "#fff", padding: "12px 20px", borderRadius: 8,
          boxShadow: "0 4px 12px rgba(0,0,0,0.15)", display: "flex", alignItems: "center", gap: 10,
          fontSize: 14, fontWeight: 500, animation: "slideUp 0.3s ease-out"
        }}>
          <span>{toast.message}</span>
        </div>
      )}

      {/* Tabs Menu Navigation */}
      <div className="admin-tabs-nav" role="tablist" aria-label="Navigasi Menu Penerima">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "daftar"}
          onClick={() => setActiveTab("daftar")}
          className={`admin-tab-btn ${activeTab === "daftar" ? "active" : "inactive"}`}
          title="Lihat dan kelola data daftar penerima PKH"
        >
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <line x1="3" y1="9" x2="21" y2="9" />
            <line x1="9" y1="21" x2="9" y2="9" />
          </svg>
          <span>Daftar Penerima PKH</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "import"}
          onClick={() => setActiveTab("import")}
          className={`admin-tab-btn ${activeTab === "import" ? "active" : "inactive"}`}
          title="Import dan validasi data warga dari file Excel (.xlsx, .xls)"
        >
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
            <path d="M14 2v4a2 2 0 0 0 2 2h4" />
            <path d="M8 13h2" />
            <path d="M14 13h2" />
            <path d="M8 17h2" />
            <path d="M14 17h2" />
          </svg>
          <span>Import File Excel</span>
        </button>
      </div>

      {/* ────────────────── TAB 1: DAFTAR PENERIMA ────────────────── */}
      {activeTab === "daftar" && (
        <div className="card" style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 24 }}>
          {/* Card Head & Actions */}
          <div className="card-head" style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 16, marginBottom: 16 }}>
            <div>
              <h2 className="card-title" style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>Data Penerima PKH</h2>
              <p className="card-desc" style={{ fontSize: 12.5, color: "var(--text-muted)", margin: "4px 0 0" }}>
                Total terdaftar: <strong style={{ color: "var(--text)" }}>{wargaList.length}</strong> data warga di database
              </p>
            </div>
            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              <button
                className="btn-primary"
                onClick={() => setShowAddModal(true)}
                style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 16px", borderRadius: 8, border: "none", background: "var(--primary, #1A6EA8)", color: "#fff", fontWeight: 600, fontSize: 13, cursor: "pointer" }}
              >
                + Tambah Manual
              </button>
            </div>
          </div>

          {/* ── Comprehensive Filter Toolbar ── */}
          <div style={{
            background: "var(--surface-2, #f8fafc)",
            border: "1px solid var(--border, #e2e8f0)",
            borderRadius: 10,
            padding: 16,
            marginBottom: 20,
            display: "flex",
            flexDirection: "column",
            gap: 12,
          }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: "var(--text)" }}>🔍 Filter & Pencarian Data</span>
              {isAnyFilterActive && (
                <button
                  onClick={resetFilters}
                  style={{
                    background: "rgba(239, 68, 68, 0.1)",
                    color: "#ef4444",
                    border: "1px solid rgba(239, 68, 68, 0.3)",
                    borderRadius: 6,
                    padding: "4px 10px",
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: 4
                  }}
                >
                  <span>✕ Reset Semua Filter</span>
                </button>
              )}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10 }}>
              {/* Filter Nama */}
              <div>
                <label style={{ display: "block", fontSize: 11.5, fontWeight: 600, color: "var(--text-muted)", marginBottom: 4 }}>Pencarian Nama</label>
                <input
                  type="text"
                  placeholder="Cari nama warga..."
                  value={searchNama}
                  onChange={e => setSearchNama(e.target.value)}
                  style={{ width: "100%", border: "1px solid var(--border)", borderRadius: 6, padding: "6px 10px", background: "var(--surface)", fontSize: 12.5, color: "var(--text)", outline: "none" }}
                />
              </div>

              {/* Filter Alamat */}
              <div>
                <label style={{ display: "block", fontSize: 11.5, fontWeight: 600, color: "var(--text-muted)", marginBottom: 4 }}>Pencarian Alamat</label>
                <input
                  type="text"
                  placeholder="Cari jalan / Kp..."
                  value={searchAlamat}
                  onChange={e => setSearchAlamat(e.target.value)}
                  style={{ width: "100%", border: "1px solid var(--border)", borderRadius: 6, padding: "6px 10px", background: "var(--surface)", fontSize: 12.5, color: "var(--text)", outline: "none" }}
                />
              </div>

              {/* Filter Kecamatan */}
              <div>
                <label style={{ display: "block", fontSize: 11.5, fontWeight: 600, color: "var(--text-muted)", marginBottom: 4 }}>Kecamatan</label>
                <select
                  value={filterKec}
                  onChange={e => { setFilterKec(e.target.value); setFilterDesa(""); }}
                  style={{ width: "100%", border: "1px solid var(--border)", borderRadius: 6, padding: "6px 10px", background: "var(--surface)", fontSize: 12.5, color: "var(--text)", outline: "none" }}
                >
                  <option value="">Semua Kecamatan</option>
                  {uniqueKecamatans.map(k => <option key={k} value={k}>{k}</option>)}
                </select>
              </div>

              {/* Filter Desa */}
              <div>
                <label style={{ display: "block", fontSize: 11.5, fontWeight: 600, color: "var(--text-muted)", marginBottom: 4 }}>Desa / Kelurahan</label>
                <select
                  value={filterDesa}
                  onChange={e => setFilterDesa(e.target.value)}
                  style={{ width: "100%", border: "1px solid var(--border)", borderRadius: 6, padding: "6px 10px", background: "var(--surface)", fontSize: 12.5, color: "var(--text)", outline: "none" }}
                >
                  <option value="">Semua Desa/Kel.</option>
                  {uniqueDesas.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}
                </select>
              </div>

              {/* Filter Graduasi */}
              <div>
                <label style={{ display: "block", fontSize: 11.5, fontWeight: 600, color: "var(--text-muted)", marginBottom: 4 }}>Kategori Graduasi</label>
                <select
                  value={filterGraduasi}
                  onChange={e => setFilterGraduasi(e.target.value)}
                  style={{ width: "100%", border: "1px solid var(--border)", borderRadius: 6, padding: "6px 10px", background: "var(--surface)", fontSize: 12.5, color: "var(--text)", outline: "none" }}
                >
                  <option value="">Semua Graduasi</option>
                  <option value="Rendah">Rendah</option>
                  <option value="Sedang">Sedang</option>
                  <option value="Tinggi">Tinggi</option>
                </select>
              </div>

              {/* Filter Komponen PKH */}
              <div>
                <label style={{ display: "block", fontSize: 11.5, fontWeight: 600, color: "var(--text-muted)", marginBottom: 4 }}>Komponen PKH</label>
                <select
                  value={filterKomponen}
                  onChange={e => setFilterKomponen(e.target.value)}
                  style={{ width: "100%", border: "1px solid var(--border)", borderRadius: 6, padding: "6px 10px", background: "var(--surface)", fontSize: 12.5, color: "var(--text)", outline: "none" }}
                >
                  <option value="">Semua Komponen</option>
                  <option value="aud">Memiliki AUD</option>
                  <option value="sd">Memiliki SD</option>
                  <option value="smp">Memiliki SMP</option>
                  <option value="sma">Memiliki SMA</option>
                  <option value="disabilitas">Memiliki Disabilitas</option>
                  <option value="lansia">Memiliki Lansia</option>
                </select>
              </div>

              {/* Filter Status Data — data PERINGATAN yang di-push dari import */}
              <div>
                <label style={{ display: "block", fontSize: 11.5, fontWeight: 600, color: jumlahBermasalah > 0 ? "#b45309" : "var(--text-muted)", marginBottom: 4 }}>
                  Status Data{jumlahBermasalah > 0 ? ` (${jumlahBermasalah} bermasalah)` : ""}
                </label>
                <select
                  value={filterStatusData}
                  onChange={e => setFilterStatusData(e.target.value)}
                  style={{ width: "100%", border: "1px solid var(--border)", borderRadius: 6, padding: "6px 10px", background: "var(--surface)", fontSize: 12.5, color: "var(--text)", outline: "none" }}
                >
                  <option value="">Semua Data</option>
                  <option value="bermasalah">Data bermasalah (highlight kuning)</option>
                  <option value="lengkap">Data lengkap</option>
                </select>
              </div>
            </div>
          </div>

          {(selectedWargaIds.size > 0 || (selectedDesa && selectedDesaCount > 0)) && (
            <div style={{
              display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10,
              padding: "10px 12px", marginBottom: 12, border: "1px solid var(--primary-border)",
              borderRadius: 8, background: "var(--primary-light)",
            }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: "var(--text)" }}>
                {selectedWargaIds.size} warga dipilih
              </span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {selectedDesa && selectedDesaCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setBulkDeleteTarget({
                      kind: "desa", desaId: selectedDesa.desaId, desaName: selectedDesa.desa, count: selectedDesaCount,
                    })}
                    style={{ background: "transparent", border: "1px solid var(--error, #dc2626)", color: "var(--error, #dc2626)", borderRadius: 6, padding: "6px 10px", cursor: "pointer", fontSize: 12, fontWeight: 600 }}
                  >
                    Hapus seluruh Desa {selectedDesa.desa} ({selectedDesaCount})
                  </button>
                )}
                {selectedDesa && selectedDesaCount > 0 && (
                  <button
                    type="button"
                    onClick={handleSelectDesa}
                    style={{ background: "var(--surface)", border: "1px solid var(--border)", color: "var(--text)", borderRadius: 6, padding: "6px 10px", cursor: "pointer", fontSize: 12, fontWeight: 600 }}
                  >
                    Pilih semua warga desa
                  </button>
                )}
                {selectedWargaIds.size > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setSelectedWargaIds(new Set())}
                      style={{ background: "var(--surface)", border: "1px solid var(--border)", color: "var(--text-muted)", borderRadius: 6, padding: "6px 10px", cursor: "pointer", fontSize: 12, fontWeight: 600 }}
                    >
                      Batal pilih
                    </button>
                    <button
                      type="button"
                      onClick={() => setBulkDeleteTarget({ kind: "selected", ids: [...selectedWargaIds] })}
                      style={{ background: "var(--error, #dc2626)", border: "none", color: "#fff", borderRadius: 6, padding: "6px 10px", cursor: "pointer", fontSize: 12, fontWeight: 600 }}
                    >
                      Hapus {selectedWargaIds.size} dipilih
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          <div className="table-wrap" style={{ overflowX: "auto", border: "1px solid var(--border)", borderRadius: "8px 8px 0 0" }}>
            <table className="data-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ background: "var(--surface-2)", borderBottom: "1px solid var(--border)", userSelect: "none" }}>
                  <th style={{ padding: "12px 10px", textAlign: "center", width: 40 }}>
                    <input
                      ref={selectPageRef}
                      type="checkbox"
                      checked={allPageSelected}
                      // Jika sebagian/semua sudah terpilih ("−" atau ✓) → klik = hapus pilihan halaman ini.
                      // Browser menganggap klik pada "−" sebagai centang, jadi status dihitung sendiri.
                      onChange={() => handleSelectPage(!(allPageSelected || somePageSelected))}
                      aria-label="Pilih semua warga di halaman ini"
                      title="Pilih semua warga di halaman ini"
                      style={{ width: 15, height: 15, accentColor: "var(--primary)", cursor: "pointer" }}
                    />
                  </th>
                  <th onClick={() => handleSort("id")} style={{ padding: "12px 16px", textAlign: "left", cursor: "pointer" }} title="Klik untuk mengurutkan">
                    No {sortField === "id" ? (sortDirection === "asc" ? "▲" : "▼") : "↕"}
                  </th>
                  <th onClick={() => handleSort("nama")} style={{ padding: "12px 16px", textAlign: "left", cursor: "pointer" }} title="Klik untuk mengurutkan Nama">
                    Nama {sortField === "nama" ? (sortDirection === "asc" ? "▲" : "▼") : "↕"}
                  </th>
                  <th onClick={() => handleSort("alamat")} style={{ padding: "12px 16px", textAlign: "left", cursor: "pointer" }} title="Klik untuk mengurutkan Alamat">
                    Alamat {sortField === "alamat" ? (sortDirection === "asc" ? "▲" : "▼") : "↕"}
                  </th>
                  <th onClick={() => handleSort("desa")} style={{ padding: "12px 16px", textAlign: "left", cursor: "pointer" }} title="Klik untuk mengurutkan Wilayah">
                    Wilayah {sortField === "desa" || sortField === "kecamatan" ? (sortDirection === "asc" ? "▲" : "▼") : "↕"}
                  </th>
                  <th onClick={() => handleSort("aud")} style={{ padding: "12px 16px", textAlign: "center", cursor: "pointer" }} title="Klik untuk mengurutkan AUD">
                    AUD {sortField === "aud" ? (sortDirection === "asc" ? "▲" : "▼") : "↕"}
                  </th>
                  <th onClick={() => handleSort("sd")} style={{ padding: "12px 16px", textAlign: "center", cursor: "pointer" }} title="Klik untuk mengurutkan SD">
                    SD {sortField === "sd" ? (sortDirection === "asc" ? "▲" : "▼") : "↕"}
                  </th>
                  <th onClick={() => handleSort("smp")} style={{ padding: "12px 16px", textAlign: "center", cursor: "pointer" }} title="Klik untuk mengurutkan SMP">
                    SMP {sortField === "smp" ? (sortDirection === "asc" ? "▲" : "▼") : "↕"}
                  </th>
                  <th onClick={() => handleSort("sma")} style={{ padding: "12px 16px", textAlign: "center", cursor: "pointer" }} title="Klik untuk mengurutkan SMA">
                    SMA {sortField === "sma" ? (sortDirection === "asc" ? "▲" : "▼") : "↕"}
                  </th>
                  <th onClick={() => handleSort("disabilitas")} style={{ padding: "12px 16px", textAlign: "center", cursor: "pointer" }} title="Klik untuk mengurutkan Disabilitas">
                    Disabilitas {sortField === "disabilitas" ? (sortDirection === "asc" ? "▲" : "▼") : "↕"}
                  </th>
                  <th onClick={() => handleSort("lansia")} style={{ padding: "12px 16px", textAlign: "center", cursor: "pointer" }} title="Klik untuk mengurutkan Lansia">
                    Lansia {sortField === "lansia" ? (sortDirection === "asc" ? "▲" : "▼") : "↕"}
                  </th>
                  <th onClick={() => handleSort("kategoriGraduasi")} style={{ padding: "12px 16px", textAlign: "center", cursor: "pointer" }} title="Klik untuk mengurutkan Graduasi">
                    Graduasi {sortField === "kategoriGraduasi" ? (sortDirection === "asc" ? "▲" : "▼") : "↕"}
                  </th>
                  <th style={{ padding: "12px 16px", textAlign: "center" }}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={13} style={{ textAlign: "center", padding: "48px", color: "var(--text-muted)" }}>
                      <span className="spinner" style={{ display: "inline-block", width: 24, height: 24, border: "2px solid var(--border)", borderTopColor: "var(--primary)", borderRadius: "50%", animation: "spin 0.8s linear infinite", marginRight: 8, verticalAlign: "middle" }} />
                      Sedang memuat data warga dari MySQL...
                    </td>
                  </tr>
                ) : paginatedWarga.length === 0 ? (
                  <tr>
                    <td colSpan={13} style={{ textAlign: "center", padding: "32px", color: "var(--text-muted)" }}>
                      Tidak ada data warga yang cocok dengan filter.
                    </td>
                  </tr>
                ) : (
                  paginatedWarga.map((w, i) => {
                    const globalIdx = pageSize === -1 ? i + 1 : (currentPage - 1) * pageSize + i + 1;
                    const kat = w.kategoriGraduasi;
                    const masalah = masalahWarga(w); // highlight kuning jika ada
                    return (
                      <tr
                        key={w.id}
                        title={masalah.length > 0 ? `Data bermasalah: ${masalah.join(", ")}` : undefined}
                        style={{
                          borderBottom: "1px solid var(--border)",
                          boxShadow: masalah.length > 0 ? "inset 3px 0 0 #f59e0b" : undefined,
                          background: selectedWargaIds.has(w.id)
                            ? "var(--primary-light)"
                            : masalah.length > 0
                            ? "rgba(245, 158, 11, 0.10)"
                            : i % 2 === 0 ? "transparent" : "var(--surface-2)",
                        }}
                      >
                        <td style={{ padding: "12px 10px", textAlign: "center" }}>
                          <input
                            type="checkbox"
                            checked={selectedWargaIds.has(w.id)}
                            onChange={e => setSelectedWargaIds(prev => {
                              const next = new Set(prev);
                              e.target.checked ? next.add(w.id) : next.delete(w.id);
                              return next;
                            })}
                            aria-label={`Pilih ${w.nama}`}
                            style={{ width: 15, height: 15, accentColor: "var(--primary)", cursor: "pointer" }}
                          />
                        </td>
                        <td style={{ padding: "12px 16px" }}>
                          {globalIdx}
                        </td>

                        <td style={{ padding: "12px 16px", fontWeight: 600 }}>
                          {w.nama}
                          {masalah.length > 0 && (
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 4 }}>
                              {masalah.map(m => (
                                <span key={m} style={{
                                  fontSize: 10, fontWeight: 700, padding: "2px 6px", borderRadius: 4,
                                  background: "rgba(245, 158, 11, 0.18)", color: "#b45309",
                                }}>
                                  ⚠ {m}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>

                        <td style={{ padding: "12px 16px" }}>
                          {w.alamat}
                        </td>

                        <td style={{ padding: "12px 16px" }}>
                          <div style={{ fontWeight: 600 }}>
                            Desa {w.desa}
                          </div>
                          <div
                            style={{
                              fontSize: 11,
                              color: "var(--text-muted)",
                            }}
                          >
                            Kec. {w.kecamatan}
                          </div>
                        </td>

                        {/* AUD - Rendah */}
                        <td style={getNumCellStyle(w.aud, "Rendah")}>
                          {w.aud}
                        </td>

                        {/* SD - Rendah */}
                        <td style={getNumCellStyle(w.sd, "Rendah")}>
                          {w.sd}
                        </td>

                        {/* SMP - Sedang */}
                        <td style={getNumCellStyle(w.smp, "Sedang")}>
                          {w.smp}
                        </td>

                        {/* SMA - Tinggi */}
                        <td style={getNumCellStyle(w.sma, "Tinggi")}>
                          {w.sma}
                        </td>

                        {/* DISABILITAS - Sedang */}
                        <td style={getNumCellStyle(w.disabilitas, "Sedang")}>
                          {w.disabilitas}
                        </td>

                        {/* LANSIA - Tinggi */}
                        <td style={getNumCellStyle(w.lansia, "Tinggi")}>
                          {w.lansia}
                        </td>

                        {/* Kategori Graduasi */}
                        <td style={{ padding: "12px 16px", textAlign: "center" }}>
                          <span
                            style={{
                              padding: "4px 8px",
                              borderRadius: 6,
                              fontSize: 11,
                              fontWeight: 700,

                              background:
                                kat === "Rendah"
                                  ? "rgba(34, 197, 94, 0.15)"
                                  : kat === "Sedang"
                                  ? "rgba(234, 179, 8, 0.15)"
                                  : kat === "Tinggi"
                                  ? "rgba(239, 68, 68, 0.15)"
                                  : "transparent",

                              color:
                                kat === "Rendah"
                                  ? "#16a34a"
                                  : kat === "Sedang"
                                  ? "#d97706"
                                  : kat === "Tinggi"
                                  ? "#dc2626"
                                  : "var(--text-muted)",
                            }}
                          >
                            {kat || "-"}
                          </span>
                        </td>
                        <td style={{ padding: "12px 16px", textAlign: "center" }}>
                          <div style={{ display: "flex", justifyContent: "center", gap: 6 }}>
                            <button
                              onClick={() => openEditModal(w)}
                              title="Edit Data Warga"
                              style={{
                                background: "rgba(59, 130, 246, 0.12)", color: "#2563eb", border: "none",
                                borderRadius: 6, padding: "5px 9px", cursor: "pointer", fontSize: 12, fontWeight: 600
                              }}
                            >
                              Edit
                            </button>
                            <button
                              onClick={() => setDeletingWarga(w)}
                              title="Hapus Data Warga"
                              style={{
                                background: "rgba(239, 68, 68, 0.12)", color: "#dc2626", border: "none",
                                borderRadius: 6, padding: "5px 9px", cursor: "pointer", fontSize: 12, fontWeight: 600
                              }}
                            >
                              Hapus
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Reusable Pagination Component */}
          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            totalItems={filteredAndSortedWarga.length}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
            onPageSizeChange={setPageSize}
            itemLabel="warga"
          />
        </div>
      )}

      {/* ────────────────── TAB 2: IMPORT EXCEL PIPELINE ────────────────── */}
      {activeTab === "import" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          {/* Uploader Card */}
          <div className="card" style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 24 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <div>
                <h3 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>Upload File Penerima (Excel)</h3>
                <p style={{ fontSize: 12.5, color: "var(--text-muted)", margin: "4px 0 0" }}>
                  Unggah file berformat .xlsx atau .xls sesuai template untuk divalidasi
                </p>
              </div>
              <button
                onClick={downloadTemplate}
                style={{
                  display: "flex", alignItems: "center", gap: 6, background: "transparent",
                  border: "1px solid var(--primary, #1A6EA8)", color: "var(--primary, #1A6EA8)",
                  borderRadius: 8, padding: "8px 14px", fontSize: 12.5, fontWeight: 600, cursor: "pointer"
                }}
              >
                Unduh Template Excel
              </button>
            </div>

            <label
              onDragEnter={handleDrag}
              onDragOver={handleDrag}
              onDragLeave={handleDrag}
              onDrop={handleDrop}
              style={{
                display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
                border: dragging ? "2px dashed var(--primary)" : "2px dashed var(--border)",
                background: dragging ? "var(--surface-2)" : "transparent",
                borderRadius: 10, padding: "40px 20px", cursor: "pointer", transition: "all 0.2s"
              }}
            >
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="var(--primary)" strokeWidth="1.5" style={{ marginBottom: 12 }}>
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>
              </svg>
              <span style={{ fontSize: 14, fontWeight: 600, color: "var(--text)" }}>Tarik & lepas file Excel di sini</span>
              <span style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>atau klik untuk menelusuri file (xlsx, xls)</span>
              <input
                type="file"
                accept=".xlsx, .xls"
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (file) handleFileUpload(file);
                }}
                style={{ display: "none" }}
              />
            </label>
          </div>

          {/* Preview Table */}
          {importRows.length > 0 && (
            <div className="card" style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 24 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16, marginBottom: 16 }}>
                <div>
                  <h3 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>Preview & Validasi Data</h3>
                  <p style={{ fontSize: 12.5, color: "var(--text-muted)", margin: "4px 0 0" }}>
                    Total data: <strong style={{color:"var(--text)"}}>{importRows.length}</strong> | Valid: <strong style={{color:"var(--success, #15803d)"}}>{importRows.filter(r => r.status === "VALID").length}</strong> | Peringatan: <strong style={{color:"#b45309"}}>{importRows.filter(r => r.status === "PERINGATAN").length}</strong>
                    {warningBreakdown.length > 0 && (
                      <span style={{ color: "#b45309" }}>
                        {" "}({warningBreakdown.map(([alasan, n]) => `${alasan}: ${n}`).join(" · ")})
                      </span>
                    )}
                    {" "}| Invalid: <strong style={{color:"var(--error, #b91c1c)"}}>{importRows.filter(r => r.status === "INVALID").length}</strong>
                    {invalidBreakdown.length > 0 && (
                      <span style={{ color: "var(--error, #b91c1c)" }}>
                        {" "}({invalidBreakdown.map(([alasan, n]) => `${alasan}: ${n}`).join(" · ")})
                      </span>
                    )}
                  </p>
                  {jumlahDikoreksi > 0 && (
                    <p style={{ fontSize: 12.5, color: "#1d4ed8", margin: "2px 0 0" }}>
                      Graduasi dikoreksi otomatis: <strong>{jumlahDikoreksi}</strong>
                      {" "}({koreksiBreakdown.map(([alasan, n]) => `${alasan}: ${n}`).join(" · ")})
                    </p>
                  )}
                  <p style={{ fontSize: 11.5, color: "var(--text-muted)", margin: "2px 0 0" }}>
                    Kategori Graduasi dihitung otomatis dari komponen (AUD/SD → Rendah, SMP/Disabilitas → Sedang, SMA/Lansia → Tinggi).
                    PERINGATAN bisa di-push jika dicentang manual. INVALID tidak bisa di-push.
                  </p>
                </div>
                <div>
                  <button
                    onClick={pushToDatabase}
                    disabled={pushStatus === "loading" || importRows.filter(r => r.acc && isPushable(r)).length === 0}
                    style={{
                      background: "var(--success, #15803d)", color: "#fff", border: "none", borderRadius: 8,
                      padding: "10px 20px", fontWeight: 700, fontSize: 13.5, cursor: pushStatus === "loading" ? "not-allowed" : "pointer",
                      opacity: (pushStatus === "loading" || importRows.filter(r => r.acc && isPushable(r)).length === 0) ? 0.65 : 1,
                      display: "flex", alignItems: "center", gap: 8, transition: "opacity 0.2s"
                    }}
                  >
                    {pushStatus === "loading" && (
                      <span style={{
                        display: "inline-block", width: 14, height: 14,
                        border: "2px solid rgba(255,255,255,0.35)",
                        borderTopColor: "#fff",
                        borderRadius: "50%",
                        animation: "spin 0.7s linear infinite",
                        flexShrink: 0
                      }} />
                    )}
                    {pushStatus === "loading"
                      ? `Menyimpan ${importRows.filter(r => r.acc && isPushable(r)).length} data...`
                      : `Push ke Database (${importRows.filter(r => r.acc && isPushable(r)).length} Baris)`}
                  </button>
                </div>
              </div>

              {/* Error banner — tampil saat import gagal */}
              {pushStatus === "error" && errorMessage && (
                <div style={{
                  background: "rgba(185, 28, 28, 0.08)", border: "1px solid rgba(185,28,28,0.3)",
                  borderRadius: 8, padding: "10px 16px", marginBottom: 16,
                  display: "flex", alignItems: "flex-start", gap: 10, fontSize: 13
                }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#b91c1c" strokeWidth="2" style={{ flexShrink: 0, marginTop: 1 }}>
                    <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
                  </svg>
                  <div>
                    <strong style={{ color: "#b91c1c", display: "block", marginBottom: 2 }}>Import Gagal</strong>
                    <span style={{ color: "var(--text-muted)" }}>{errorMessage}</span>
                  </div>
                  <button
                    onClick={() => { setPushStatus("idle"); setErrorMessage(""); }}
                    style={{ marginLeft: "auto", background: "none", border: "none", cursor: "pointer", color: "#b91c1c", padding: 0, flexShrink: 0 }}
                    aria-label="Tutup pesan error"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                    </svg>
                  </button>
                </div>
              )}

              <div style={{ overflowX: "auto", border: "1px solid var(--border)", borderRadius: 8 }}>
                <table className="data-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: "var(--surface-2)", borderBottom: "1px solid var(--border)" }}>
                      <th style={{ padding: "10px 14px", width: 40, textAlign: "center" }}>
                        <input
                          type="checkbox"
                          checked={allValidAccSelected}
                          onChange={e => toggleSelectAllValid(e.target.checked)}
                          style={{ cursor: "pointer" }}
                        />
                      </th>
                      <th style={{ padding: "10px 14px", textAlign: "left", width: 110 }}>Status</th>
                      <th style={{ padding: "10px 14px", textAlign: "left", width: 150 }}>Nama</th>
                      <th style={{ padding: "10px 14px", textAlign: "left", width: 140 }}>Kecamatan</th>
                      <th style={{ padding: "10px 14px", textAlign: "left", width: 140 }}>Desa</th>
                      <th style={{ padding: "10px 14px", textAlign: "left", width: 160 }}>Alamat</th>
                      <th style={{ padding: "10px 14px", textAlign: "center", width: 50 }}>AUD</th>
                      <th style={{ padding: "10px 14px", textAlign: "center", width: 50 }}>SD</th>
                      <th style={{ padding: "10px 14px", textAlign: "center", width: 50 }}>SMP</th>
                      <th style={{ padding: "10px 14px", textAlign: "center", width: 50 }}>SMA</th>
                      <th style={{ padding: "10px 14px", textAlign: "center", width: 75 }}>Disabilitas</th>
                      <th style={{ padding: "10px 14px", textAlign: "center", width: 60 }}>Lansia</th>
                      <th style={{ padding: "10px 14px", textAlign: "center", width: 90 }}>Graduasi</th>
                      <th style={{ padding: "10px 14px", textAlign: "center", width: 100 }}>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedImportRows.map((row) => {
                      const isEditing = editingRowIndex === row.index;
                      let statusText: string = row.status;
                      let statusColor = "var(--error, #ef4444)";
                      let statusBg = "rgba(239, 68, 68, 0.12)";

                      if (row.status === "VALID") {
                        if (row.acc) {
                          statusText = "APPROVED";
                          statusColor = "var(--success, #22c55e)";
                          statusBg = "rgba(34, 197, 94, 0.15)";
                        } else {
                          statusColor = "#3b82f6";
                          statusBg = "rgba(59, 130, 246, 0.12)";
                        }
                      } else if (row.status === "PERINGATAN") {
                        // Boleh di-push, tapi ditandai kuning
                        statusColor = "#b45309";
                        statusBg = "rgba(245, 158, 11, 0.18)";
                      }

                      return (
                        <tr key={row.index} style={{
                          borderBottom: "1px solid var(--border)",
                          background: row.status === "INVALID"
                            ? "rgba(239, 68, 68, 0.03)"
                            : row.status === "PERINGATAN" ? "rgba(245, 158, 11, 0.07)"
                            : row.notes.length > 0 ? "rgba(59, 130, 246, 0.07)" : "transparent",
                        }}>
                          {/* ACC Checkbox */}
                          <td style={{ padding: "10px 14px", textAlign: "center" }}>
                            <input
                              type="checkbox"
                              disabled={row.status === "INVALID"}
                              checked={row.acc}
                              onChange={() => toggleAcc(row.index)}
                              style={{ cursor: row.status === "INVALID" ? "not-allowed" : "pointer" }}
                            />
                          </td>

                          {/* Status Badge */}
                          <td style={{ padding: "10px 14px" }}>
                            <div style={{ display: "inline-block", position: "relative" }}>
                              <span style={{
                                display: "inline-block", padding: "4px 8px", borderRadius: 6, fontSize: 10.5, fontWeight: 700,
                                background: statusBg, color: statusColor
                              }}>
                                {statusText}
                              </span>
                              {row.status === "INVALID" && row.errors.length > 0 && (
                                <div style={{
                                  fontSize: 10.5, color: "var(--error, #ef4444)", marginTop: 4, maxWidth: 160,
                                  lineHeight: 1.3, wordBreak: "break-word"
                                }}>
                                  {row.errors.map((e, idx) => <div key={idx}>• {e}</div>)}
                                </div>
                              )}
                              {row.notes.length > 0 && (
                                <div style={{
                                  fontSize: 10.5, color: "#1d4ed8", marginTop: 4, maxWidth: 160,
                                  lineHeight: 1.3, wordBreak: "break-word"
                                }}>
                                  {row.notes.map((e, idx) => <div key={idx}>ℹ {e}</div>)}
                                </div>
                              )}
                              {row.warnings.length > 0 && (
                                <div style={{
                                  fontSize: 10.5, color: "#b45309", marginTop: 4, maxWidth: 160,
                                  lineHeight: 1.3, wordBreak: "break-word"
                                }}>
                                  {row.warnings.map((e, idx) => <div key={idx}>• {e}</div>)}
                                </div>
                              )}
                            </div>
                          </td>

                          {/* Nama */}
                          <td style={{ padding: "10px 14px" }}>
                            {isEditing ? (
                              <input
                                type="text"
                                value={editingData?.nama || ""}
                                onChange={e => handleEditFieldChange("nama", e.target.value)}
                                style={{ width: "100%", padding: "4px 6px", borderRadius: 4, border: "1px solid var(--border)", fontSize: 12.5 }}
                              />
                            ) : (
                              <span style={{ fontWeight: 600 }}>{row.data.nama}</span>
                            )}
                          </td>

                          {/* Kecamatan */}
                          <td style={{ padding: "10px 14px" }}>
                            {isEditing ? (
                              <input
                                type="text"
                                value={editingData?.kecamatan || ""}
                                onChange={e => handleEditFieldChange("kecamatan", e.target.value)}
                                style={{ width: "100%", padding: "4px 6px", borderRadius: 4, border: "1px solid var(--border)", fontSize: 12.5 }}
                              />
                            ) : (
                              row.data.kecamatan
                            )}
                          </td>

                          {/* Desa */}
                          <td style={{ padding: "10px 14px" }}>
                            {isEditing ? (
                              <input
                                type="text"
                                value={editingData?.desa || ""}
                                onChange={e => handleEditFieldChange("desa", e.target.value)}
                                style={{ width: "100%", padding: "4px 6px", borderRadius: 4, border: "1px solid var(--border)", fontSize: 12.5 }}
                              />
                            ) : (
                              row.data.desa
                            )}
                          </td>

                          {/* Alamat */}
                          <td style={{ padding: "10px 14px" }}>
                            {isEditing ? (
                              <input
                                type="text"
                                value={editingData?.alamat || ""}
                                onChange={e => handleEditFieldChange("alamat", e.target.value)}
                                style={{ width: "100%", padding: "4px 6px", borderRadius: 4, border: "1px solid var(--border)", fontSize: 12.5 }}
                              />
                            ) : (
                              <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{row.data.alamat}</span>
                            )}
                          </td>

                          {/* AUD */}
                          <td style={{ padding: "10px 14px", textAlign: "center" }}>
                            {isEditing ? (
                              <input
                                type="number" min={0}
                                value={editingData?.aud ?? 0}
                                onChange={e => handleEditFieldChange("aud", parseInt(e.target.value) || 0)}
                                style={{ width: 45, padding: "4px 4px", borderRadius: 4, border: "1px solid var(--border)", textAlign: "center", fontSize: 12.5 }}
                              />
                            ) : (
                              row.data.aud
                            )}
                          </td>

                          {/* SD */}
                          <td style={{ padding: "10px 14px", textAlign: "center" }}>
                            {isEditing ? (
                              <input
                                type="number" min={0}
                                value={editingData?.sd ?? 0}
                                onChange={e => handleEditFieldChange("sd", parseInt(e.target.value) || 0)}
                                style={{ width: 45, padding: "4px 4px", borderRadius: 4, border: "1px solid var(--border)", textAlign: "center", fontSize: 12.5 }}
                              />
                            ) : (
                              row.data.sd
                            )}
                          </td>

                          {/* SMP */}
                          <td style={{ padding: "10px 14px", textAlign: "center" }}>
                            {isEditing ? (
                              <input
                                type="number" min={0}
                                value={editingData?.smp ?? 0}
                                onChange={e => handleEditFieldChange("smp", parseInt(e.target.value) || 0)}
                                style={{ width: 45, padding: "4px 4px", borderRadius: 4, border: "1px solid var(--border)", textAlign: "center", fontSize: 12.5 }}
                              />
                            ) : (
                              row.data.smp
                            )}
                          </td>

                          {/* SMA */}
                          <td style={{ padding: "10px 14px", textAlign: "center" }}>
                            {isEditing ? (
                              <input
                                type="number" min={0}
                                value={editingData?.sma ?? 0}
                                onChange={e => handleEditFieldChange("sma", parseInt(e.target.value) || 0)}
                                style={{ width: 45, padding: "4px 4px", borderRadius: 4, border: "1px solid var(--border)", textAlign: "center", fontSize: 12.5 }}
                              />
                            ) : (
                              row.data.sma
                            )}
                          </td>

                          {/* Disabilitas */}
                          <td style={{ padding: "10px 14px", textAlign: "center" }}>
                            {isEditing ? (
                              <input
                                type="number" min={0}
                                value={editingData?.disabilitas ?? 0}
                                onChange={e => handleEditFieldChange("disabilitas", parseInt(e.target.value) || 0)}
                                style={{ width: 45, padding: "4px 4px", borderRadius: 4, border: "1px solid var(--border)", textAlign: "center", fontSize: 12.5 }}
                              />
                            ) : (
                              row.data.disabilitas
                            )}
                          </td>

                          {/* Lansia */}
                          <td style={{ padding: "10px 14px", textAlign: "center" }}>
                            {isEditing ? (
                              <input
                                type="number" min={0}
                                value={editingData?.lansia ?? 0}
                                onChange={e => handleEditFieldChange("lansia", parseInt(e.target.value) || 0)}
                                style={{ width: 45, padding: "4px 4px", borderRadius: 4, border: "1px solid var(--border)", textAlign: "center", fontSize: 12.5 }}
                              />
                            ) : (
                              row.data.lansia
                            )}
                          </td>

                          {/* Graduasi — selalu hasil rumus; saat edit ikut berubah mengikuti komponen */}
                          <td style={{ padding: "10px 14px", textAlign: "center" }}>
                            <GraduasiBadge
                              kategori={isEditing && editingData ? hitungKategoriGraduasi(editingData) : row.data.kategoriGraduasi}
                              otomatis={isEditing}
                            />
                          </td>

                          {/* Actions */}
                          <td style={{ padding: "10px 14px", textAlign: "center" }}>
                            <div style={{ display: "flex", gap: 6, justifyContent: "center" }}>
                              {isEditing ? (
                                <button
                                  onClick={() => saveEditRow(row.index)}
                                  style={{ border: "none", background: "var(--success, #15803d)", color: "#fff", padding: "4px 8px", borderRadius: 4, cursor: "pointer", fontSize: 11.5, fontWeight: 600 }}
                                >
                                  Simpan
                                </button>
                              ) : (
                                <button
                                  onClick={() => startEditRow(row)}
                                  style={{ border: "none", background: "var(--primary, #1A6EA8)", color: "#fff", padding: "4px 8px", borderRadius: 4, cursor: "pointer", fontSize: 11.5, fontWeight: 600 }}
                                >
                                  Edit
                                </button>
                              )}
                              <button
                                onClick={() => deleteRow(row.index)}
                                style={{ border: "none", background: "var(--error, #b91c1c)", color: "#fff", padding: "4px 8px", borderRadius: 4, cursor: "pointer", fontSize: 11.5, fontWeight: 600 }}
                              >
                                Hapus
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Reusable Pagination for Import Preview */}
              <Pagination
                currentPage={importPage}
                totalPages={totalImportPages}
                totalItems={importRows.length}
                pageSize={importPageSize}
                onPageChange={setImportPage}
                onPageSizeChange={setImportPageSize}
                itemLabel="baris"
              />
            </div>
          )}
        </div>
      )}

      {/* ────────────────── MANUAL ADD MODAL ────────────────── */}
      {showAddModal && (
        <div className="modal-overlay" onClick={() => setShowAddModal(false)} role="dialog" aria-modal="true" style={{ position: "fixed", top: 0, left: 0, width: "100%", height: "100%", background: "rgba(0,0,0,0.5)", zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <div className="modal modal-wide" onClick={e => e.stopPropagation()} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, width: "90%", maxWidth: 640, overflow: "hidden", display: "flex", flexDirection: "column" }}>
            <div className="modal-head" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "16px 24px", borderBottom: "1px solid var(--border)" }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Tambah Penerima PKH</h3>
              <button onClick={() => setShowAddModal(false)} style={{ background: "none", border: "none", cursor: "pointer", color: "var(--text-muted)" }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
            <form onSubmit={handleFormSubmit}>
              <div className="modal-body" style={{ padding: 24, display: "flex", flexDirection: "column", gap: 16 }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                  
                  <div className="form-field">
                    <label className="form-label" style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 6 }}>Nama Lengkap</label>
                    <input
                      type="text"
                      value={form.nama}
                      onChange={e => setForm({ ...form, nama: e.target.value })}
                      style={{ width: "100%", padding: "8px 12px", border: "1px solid var(--border)", borderRadius: 8, background: "var(--surface-2)", color: "var(--text)", fontSize: 13 }}
                    />
                    {formErrors.nama && <span style={{ color: "var(--error)", fontSize: 11, marginTop: 4, display: "block" }}>{formErrors.nama}</span>}
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                  <div className="form-field">
                    <label className="form-label" style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 6 }}>Kecamatan</label>
                    <input
                      type="text"
                      value={form.kecamatan}
                      onChange={e => setForm({ ...form, kecamatan: e.target.value })}
                      style={{ width: "100%", padding: "8px 12px", border: "1px solid var(--border)", borderRadius: 8, background: "var(--surface-2)", color: "var(--text)", fontSize: 13 }}
                    />
                    {formErrors.kecamatan && <span style={{ color: "var(--error)", fontSize: 11, marginTop: 4, display: "block" }}>{formErrors.kecamatan}</span>}
                  </div>
                  <div className="form-field">
                    <label className="form-label" style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 6 }}>Desa / Kelurahan</label>
                    <input
                      type="text"
                      value={form.desa}
                      onChange={e => setForm({ ...form, desa: e.target.value })}
                      style={{ width: "100%", padding: "8px 12px", border: "1px solid var(--border)", borderRadius: 8, background: "var(--surface-2)", color: "var(--text)", fontSize: 13 }}
                    />
                    {formErrors.desa && <span style={{ color: "var(--error)", fontSize: 11, marginTop: 4, display: "block" }}>{formErrors.desa}</span>}
                  </div>
                </div>

                <div className="form-field">
                  <label className="form-label" style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 6 }}>Alamat Lengkap</label>
                  <textarea
                    value={form.alamat}
                    onChange={e => setForm({ ...form, alamat: e.target.value })}
                    style={{ width: "100%", height: 60, padding: "8px 12px", border: "1px solid var(--border)", borderRadius: 8, background: "var(--surface-2)", color: "var(--text)", fontSize: 13, fontFamily: "inherit" }}
                  />
                  {formErrors.alamat && <span style={{ color: "var(--error)", fontSize: 11, marginTop: 4, display: "block" }}>{formErrors.alamat}</span>}
                </div>

                {/* Demografi */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
                  <div className="form-field">
                    <label className="form-label" style={{ fontSize: 11.5, fontWeight: 600, display: "block", marginBottom: 4 }}>Jumlah AUD</label>
                    <input
                      type="number" min={0}
                      value={form.aud}
                      onChange={e => setForm({ ...form, aud: parseInt(e.target.value) || 0 })}
                      style={{ width: "100%", padding: "6px 10px", border: "1px solid var(--border)", borderRadius: 6, background: "var(--surface-2)", color: "var(--text)", fontSize: 13, textAlign: "center" }}
                    />
                  </div>
                  <div className="form-field">
                    <label className="form-label" style={{ fontSize: 11.5, fontWeight: 600, display: "block", marginBottom: 4 }}>Jumlah SD</label>
                    <input
                      type="number" min={0}
                      value={form.sd}
                      onChange={e => setForm({ ...form, sd: parseInt(e.target.value) || 0 })}
                      style={{ width: "100%", padding: "6px 10px", border: "1px solid var(--border)", borderRadius: 6, background: "var(--surface-2)", color: "var(--text)", fontSize: 13, textAlign: "center" }}
                    />
                  </div>
                  <div className="form-field">
                    <label className="form-label" style={{ fontSize: 11.5, fontWeight: 600, display: "block", marginBottom: 4 }}>Jumlah SMP</label>
                    <input
                      type="number" min={0}
                      value={form.smp}
                      onChange={e => setForm({ ...form, smp: parseInt(e.target.value) || 0 })}
                      style={{ width: "100%", padding: "6px 10px", border: "1px solid var(--border)", borderRadius: 6, background: "var(--surface-2)", color: "var(--text)", fontSize: 13, textAlign: "center" }}
                    />
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
                  <div className="form-field">
                    <label className="form-label" style={{ fontSize: 11.5, fontWeight: 600, display: "block", marginBottom: 4 }}>Jumlah SMA</label>
                    <input
                      type="number" min={0}
                      value={form.sma}
                      onChange={e => setForm({ ...form, sma: parseInt(e.target.value) || 0 })}
                      style={{ width: "100%", padding: "6px 10px", border: "1px solid var(--border)", borderRadius: 6, background: "var(--surface-2)", color: "var(--text)", fontSize: 13, textAlign: "center" }}
                    />
                  </div>
                  <div className="form-field">
                    <label className="form-label" style={{ fontSize: 11.5, fontWeight: 600, display: "block", marginBottom: 4 }}>Disabilitas</label>
                    <input
                      type="number" min={0}
                      value={form.disabilitas}
                      onChange={e => setForm({ ...form, disabilitas: parseInt(e.target.value) || 0 })}
                      style={{ width: "100%", padding: "6px 10px", border: "1px solid var(--border)", borderRadius: 6, background: "var(--surface-2)", color: "var(--text)", fontSize: 13, textAlign: "center" }}
                    />
                  </div>
                  <div className="form-field">
                    <label className="form-label" style={{ fontSize: 11.5, fontWeight: 600, display: "block", marginBottom: 4 }}>Lansia</label>
                    <input
                      type="number" min={0}
                      value={form.lansia}
                      onChange={e => setForm({ ...form, lansia: parseInt(e.target.value) || 0 })}
                      style={{ width: "100%", padding: "6px 10px", border: "1px solid var(--border)", borderRadius: 6, background: "var(--surface-2)", color: "var(--text)", fontSize: 13, textAlign: "center" }}
                    />
                  </div>
                </div>

                <div className="form-field">
                  <label className="form-label" style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 6 }}>Kategori Graduasi (otomatis)</label>
                  <KategoriOtomatisField komponen={form} />
                </div>
              </div>
              <div className="modal-foot" style={{ display: "flex", justifyContent: "flex-end", gap: 10, padding: "16px 24px", borderTop: "1px solid var(--border)" }}>
                <button type="button" className="btn-ghost" onClick={() => setShowAddModal(false)} style={{ background: "transparent", border: "1px solid var(--border)", color: "var(--text-muted)", borderRadius: 8, padding: "8px 16px", cursor: "pointer", fontSize: 13, fontWeight: 600 }}>Batal</button>
                <button type="submit" className="btn-primary" style={{ background: "var(--primary, #1A6EA8)", border: "none", color: "#fff", borderRadius: 8, padding: "8px 16px", cursor: "pointer", fontSize: 13, fontWeight: 600 }}>Simpan</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Edit Warga Modal ─────────────────────────────────────────── */}
      {editingWarga && (
        <div className="modal-overlay" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999, padding: 16 }}>
          <div className="modal" style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, width: "100%", maxWidth: 560, overflow: "hidden", maxHeight: "90vh", display: "flex", flexDirection: "column" }}>
            <div className="modal-head" style={{ padding: "16px 24px", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Edit Data Penerima PKH</h3>
              <button className="modal-close" onClick={() => setEditingWarga(null)} style={{ background: "transparent", border: "none", color: "var(--text-muted)", cursor: "pointer", fontSize: 18 }}>✕</button>
            </div>
            <form onSubmit={handleEditSubmit} style={{ overflowY: "auto", flex: 1 }}>
              <div className="modal-body" style={{ padding: 24, display: "flex", flexDirection: "column", gap: 16 }}>
                <div className="form-field">
                  <label className="form-label" style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 6 }}>Nama Lengkap *</label>
                  <input
                    type="text"
                    value={editForm.nama}
                    onChange={e => setEditForm({ ...editForm, nama: e.target.value })}
                    style={{ width: "100%", padding: "8px 12px", border: "1px solid var(--border)", borderRadius: 8, background: "var(--surface-2)", color: "var(--text)", fontSize: 13 }}
                  />
                  {editFormErrors.nama && <span style={{ color: "var(--error, #ef4444)", fontSize: 11, marginTop: 4, display: "block" }}>{editFormErrors.nama}</span>}
                </div>

                <div className="form-field">
                  <label className="form-label" style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 6 }}>Alamat Lengkap *</label>
                  <input
                    type="text"
                    value={editForm.alamat}
                    onChange={e => setEditForm({ ...editForm, alamat: e.target.value })}
                    style={{ width: "100%", padding: "8px 12px", border: "1px solid var(--border)", borderRadius: 8, background: "var(--surface-2)", color: "var(--text)", fontSize: 13 }}
                  />
                  {editFormErrors.alamat && <span style={{ color: "var(--error, #ef4444)", fontSize: 11, marginTop: 4, display: "block" }}>{editFormErrors.alamat}</span>}
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                  <div className="form-field">
                    <label className="form-label" style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 6 }}>Kecamatan *</label>
                    <select
                      value={editForm.kecamatan}
                      onChange={e => setEditForm({ ...editForm, kecamatan: e.target.value })}
                      style={{ width: "100%", padding: "8px 12px", border: "1px solid var(--border)", borderRadius: 8, background: "var(--surface-2)", color: "var(--text)", fontSize: 13 }}
                    >
                      <option value="">-- Pilih Kecamatan --</option>
                      {uniqueKecamatans.map(k => <option key={k} value={k}>{k}</option>)}
                    </select>
                    {editFormErrors.kecamatan && <span style={{ color: "var(--error, #ef4444)", fontSize: 11, marginTop: 4, display: "block" }}>{editFormErrors.kecamatan}</span>}
                  </div>

                  <div className="form-field">
                    <label className="form-label" style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 6 }}>Desa / Kelurahan *</label>
                    <input
                      type="text"
                      value={editForm.desa}
                      onChange={e => setEditForm({ ...editForm, desa: e.target.value })}
                      style={{ width: "100%", padding: "8px 12px", border: "1px solid var(--border)", borderRadius: 8, background: "var(--surface-2)", color: "var(--text)", fontSize: 13 }}
                    />
                    {editFormErrors.desa && <span style={{ color: "var(--error, #ef4444)", fontSize: 11, marginTop: 4, display: "block" }}>{editFormErrors.desa}</span>}
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12 }}>
                  <div className="form-field">
                    <label className="form-label" style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 6 }}>AUD</label>
                    <input type="number" min={0} value={editForm.aud} onChange={e => setEditForm({ ...editForm, aud: parseInt(e.target.value) || 0 })} style={{ width: "100%", padding: "8px 12px", border: "1px solid var(--border)", borderRadius: 8, background: "var(--surface-2)", color: "var(--text)", fontSize: 13 }} />
                  </div>
                  <div className="form-field">
                    <label className="form-label" style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 6 }}>SD</label>
                    <input type="number" min={0} value={editForm.sd} onChange={e => setEditForm({ ...editForm, sd: parseInt(e.target.value) || 0 })} style={{ width: "100%", padding: "8px 12px", border: "1px solid var(--border)", borderRadius: 8, background: "var(--surface-2)", color: "var(--text)", fontSize: 13 }} />
                  </div>
                  <div className="form-field">
                    <label className="form-label" style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 6 }}>SMP</label>
                    <input type="number" min={0} value={editForm.smp} onChange={e => setEditForm({ ...editForm, smp: parseInt(e.target.value) || 0 })} style={{ width: "100%", padding: "8px 12px", border: "1px solid var(--border)", borderRadius: 8, background: "var(--surface-2)", color: "var(--text)", fontSize: 13 }} />
                  </div>
                  <div className="form-field">
                    <label className="form-label" style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 6 }}>SMA</label>
                    <input type="number" min={0} value={editForm.sma} onChange={e => setEditForm({ ...editForm, sma: parseInt(e.target.value) || 0 })} style={{ width: "100%", padding: "8px 12px", border: "1px solid var(--border)", borderRadius: 8, background: "var(--surface-2)", color: "var(--text)", fontSize: 13 }} />
                  </div>
                  <div className="form-field">
                    <label className="form-label" style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 6 }}>Disabilitas</label>
                    <input type="number" min={0} value={editForm.disabilitas} onChange={e => setEditForm({ ...editForm, disabilitas: parseInt(e.target.value) || 0 })} style={{ width: "100%", padding: "8px 12px", border: "1px solid var(--border)", borderRadius: 8, background: "var(--surface-2)", color: "var(--text)", fontSize: 13 }} />
                  </div>
                  <div className="form-field">
                    <label className="form-label" style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 6 }}>Lansia</label>
                    <input type="number" min={0} value={editForm.lansia} onChange={e => setEditForm({ ...editForm, lansia: parseInt(e.target.value) || 0 })} style={{ width: "100%", padding: "8px 12px", border: "1px solid var(--border)", borderRadius: 8, background: "var(--surface-2)", color: "var(--text)", fontSize: 13 }} />
                  </div>
                </div>

                <div className="form-field">
                  <label className="form-label" style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 6 }}>Kategori Graduasi (otomatis)</label>
                  <KategoriOtomatisField komponen={editForm} />
                </div>
              </div>
              <div className="modal-foot" style={{ display: "flex", justifyContent: "flex-end", gap: 10, padding: "16px 24px", borderTop: "1px solid var(--border)" }}>
                <button type="button" className="btn-ghost" onClick={() => setEditingWarga(null)} style={{ background: "transparent", border: "1px solid var(--border)", color: "var(--text-muted)", borderRadius: 8, padding: "8px 16px", cursor: "pointer", fontSize: 13, fontWeight: 600 }}>Batal</button>
                <button type="submit" className="btn-primary" style={{ background: "var(--primary, #1A6EA8)", border: "none", color: "#fff", borderRadius: 8, padding: "8px 16px", cursor: "pointer", fontSize: 13, fontWeight: 600 }}>Simpan Perubahan</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Delete Warga Confirmation Modal ───────────────────────────────── */}
      {deletingWarga && (
        <div className="modal-overlay" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999, padding: 16 }}>
          <div className="modal" style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, width: "100%", maxWidth: 440, padding: 24, display: "flex", flexDirection: "column", gap: 16 }}>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "var(--error, #ef4444)" }}>Konfirmasi Hapus Warga</h3>
            <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)", lineHeight: 1.5 }}>
              Apakah Anda yakin ingin menghapus data warga <strong>{deletingWarga.nama}</strong> ({deletingWarga.alamat}, Desa {deletingWarga.desa})?
              Tindakan ini tidak dapat dibatalkan.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 8 }}>
              <button
                type="button"
                onClick={() => setDeletingWarga(null)}
                disabled={deleteLoading}
                style={{ background: "transparent", border: "1px solid var(--border)", color: "var(--text-muted)", borderRadius: 8, padding: "8px 16px", cursor: "pointer", fontSize: 13, fontWeight: 600 }}
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleDeleteConfirm}
                disabled={deleteLoading}
                style={{ background: "var(--error, #ef4444)", border: "none", color: "#fff", borderRadius: 8, padding: "8px 16px", cursor: "pointer", fontSize: 13, fontWeight: 600 }}
              >
                {deleteLoading ? "Menghapus..." : "Ya, Hapus"}
              </button>
            </div>
          </div>
        </div>
      )}

      {bulkDeleteTarget && (
        <div className="modal-overlay" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999, padding: 16 }}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="bulk-delete-title" style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, width: "100%", maxWidth: 440, padding: 24, display: "flex", flexDirection: "column", gap: 16 }}>
            <h3 id="bulk-delete-title" style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "var(--error, #ef4444)" }}>
              {bulkDeleteTarget.kind === "desa" ? `Hapus seluruh data Desa ${bulkDeleteTarget.desaName}?` : "Hapus warga yang dipilih?"}
            </h3>
            <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)", lineHeight: 1.5 }}>
              {bulkDeleteTarget.kind === "desa"
                ? `Semua ${bulkDeleteTarget.count} data warga dari Desa ${bulkDeleteTarget.desaName} akan dihapus.`
                : `${bulkDeleteTarget.ids.length} data warga yang dipilih akan dihapus.`} Tindakan ini tidak dapat dibatalkan.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 8 }}>
              <button
                type="button"
                onClick={() => setBulkDeleteTarget(null)}
                disabled={bulkDeleteLoading}
                style={{ background: "transparent", border: "1px solid var(--border)", color: "var(--text-muted)", borderRadius: 8, padding: "8px 16px", cursor: "pointer", fontSize: 13, fontWeight: 600 }}
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleBulkDeleteConfirm}
                disabled={bulkDeleteLoading}
                style={{ background: "var(--error, #ef4444)", border: "none", color: "#fff", borderRadius: 8, padding: "8px 16px", cursor: "pointer", fontSize: 13, fontWeight: 600 }}
              >
                {bulkDeleteLoading ? "Menghapus..." : "Ya, Hapus"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full-screen loading overlay — muncul saat import sedang diproses */}
      {pushStatus === "loading" && (
        <div style={{
          position: "fixed", inset: 0, zIndex: 9990,
          background: "rgba(0,0,0,0.45)",
          display: "flex", alignItems: "center", justifyContent: "center",
          backdropFilter: "blur(3px)",
        }}>
          <div style={{
            background: "var(--surface, #fff)",
            border: "1px solid var(--border, #e2e8f0)",
            borderRadius: 16, padding: "36px 48px",
            display: "flex", flexDirection: "column", alignItems: "center", gap: 16,
            boxShadow: "0 20px 60px rgba(0,0,0,0.25)",
            minWidth: 300,
          }}>
            {/* Animated ring */}
            <div style={{
              width: 52, height: 52,
              border: "4px solid var(--border, #e2e8f0)",
              borderTopColor: "var(--success, #15803d)",
              borderRadius: "50%",
              animation: "spin 0.75s linear infinite",
            }} />
            <div style={{ textAlign: "center" }}>
              <p style={{ fontWeight: 700, fontSize: 15, margin: "0 0 6px", color: "var(--text, #0f172a)" }}>
                Sedang Menyimpan Data...
              </p>
              <p style={{ fontSize: 12.5, color: "var(--text-muted, #64748b)", margin: 0 }}>
                Memproses {importRows.filter(r => r.acc && isPushable(r)).length} baris data ke MySQL.
                <br />Mohon jangan tutup halaman ini.
              </p>
            </div>
            <div style={{
              width: "100%", height: 4, background: "var(--border, #e2e8f0)",
              borderRadius: 4, overflow: "hidden"
            }}>
              <div style={{
                height: "100%", width: "100%",
                background: "var(--success, #15803d)",
                animation: "progressIndeterminate 1.4s ease-in-out infinite",
                transformOrigin: "left",
              }} />
            </div>
          </div>
        </div>
      )}

      {/* Spinner animation keyframe */}
      <style>{`
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
        @keyframes slideUp {
          from { opacity: 0; transform: translateY(12px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes progressIndeterminate {
          0%   { transform: translateX(-100%) scaleX(0.5); }
          50%  { transform: translateX(0%) scaleX(0.5); }
          100% { transform: translateX(100%) scaleX(0.5); }
        }
      `}</style>
    </div>
  );
}
