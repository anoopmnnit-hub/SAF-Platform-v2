import { useEffect, useState, useRef } from "react";
import {
  Certificate, getCertificates, createCertificate, updateCertificate,
  deleteCertificate, CertificateFilters, uploadCertificates, uploadCertificatesBatch,
  getCertificateUploadStatus, getCertificateUploadLogs, UploadLog,
  deleteCertificateUploadLog, UploadLogFilters, API_BASE_URL,
  getSuppliers, Supplier, getCertificatePdfUrl, getUploadLogPdfUrl
} from "../api";
import SmartDateInput from "../components/SmartDateInput";

// ─── Helpers ────────────────────────────────────────────────────────────────

function formatDate(iso: string): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${d}-${months[parseInt(m, 10) - 1]}-${y}`;
}

const str = (v: string | number | null | undefined) => String(v ?? "");

// ─── Empty form (all 55 fields) ──────────────────────────────────────────────

const EMPTY_FORM: Record<string, string> = {
  // Core
  CertificateID: "", BatchNo: "", CertifiedVolume: "", Feedstock: "",
  Pathway: "", GHGIntensity: "", CountryOfOrigin: "", IssuingBody: "",
  IssueDate: "", FileLink: "",
  // Extended
  DateOfIssuance: "", ContractNumber: "",
  SupplierName: "", SupplierAddress: "", SupplierCertSystem: "",
  CertNumber: "", RecipientName: "", RecipientAddress: "",
  DispatchPointAddress: "", ReceivingPointAddress: "", DateOfDispatch: "",
  ProductType: "", RawMaterialType: "", AdditionalInformation: "",
  CountryOfRawMaterialOrigin: "", CountryOfBiofuelProduction: "",
  StartDateOfBiofuelUse: "",
  CertifiedQuantityMT: "", CertifiedQuantityM3: "", EnergyContentMJ: "",
  TotalGHGEmissions: "",
  EUREDCompliant: "", ISCCCompliant: "", ChainOfCustody: "",
  ComplyWithArt29RED3: "", CultivatedAsIntermediateCrop: "",
  LowILUCRisk: "", MeetsDefinitionOfWaste: "", PermitNumberWaste: "",
  SupportForProduction: "", SupportScheme: "", DefaultRED3Applied: "",
  Eec: "", El: "", Ep: "", Etd: "", Eu: "", Esca: "", Eccs: "", Eccr: "",
  EUnit: "", ESCASavings: "", NUTS2Area: "",
  AllocatedToHeat: "", AllocatedToElectricity: "",
  Transport: "", ElectricityProduction: "", ElectricityOutermost: "",
  HeatingAndCooling: "", CoalSubstitution: "",
  FSS: "", EUDR: "", NonGMOFood: "", NonGMOTechnical: "",
  QuantitySource: "",
};

function certToForm(c: Certificate): Record<string, string> {
  return Object.fromEntries(
    Object.keys(EMPTY_FORM).map((k) => [k, str((c as any)[k])])
  );
}

// ─── Field sections for the form ──────────────────────────────────────────────

const FORM_SECTIONS = [
  {
    title: "Core Identity",
    fields: [
      { key: "CertificateID", label: "Certificate ID (PoS Number)", required: true },
      { key: "BatchNo", label: "Batch No. (Certificate No.)", required: true },
      { key: "IssueDate", label: "Issue Date", required: true, type: "date" },
      { key: "DateOfIssuance", label: "Date of Issuance (as printed)" },
      { key: "ContractNumber", label: "Contract Number" },
      { key: "FileLink", label: "File Link" },
    ],
  },
  {
    title: "Supplier",
    fields: [
      { key: "SupplierName", label: "Supplier Name" },
      { key: "SupplierAddress", label: "Supplier Address", multiline: true },
      { key: "IssuingBody", label: "Issuing Body / Cert. System", required: true },
      { key: "SupplierCertSystem", label: "Supplier Certification System" },
    ],
  },
  {
    title: "Recipient & Logistics",
    fields: [
      { key: "CertNumber", label: "Certificate Number" },
      { key: "RecipientName", label: "Recipient Name" },
      { key: "RecipientAddress", label: "Recipient Address", multiline: true },
      { key: "DispatchPointAddress", label: "Dispatch Point Address", multiline: true },
      { key: "ReceivingPointAddress", label: "Receiving Point Address", multiline: true },
      { key: "DateOfDispatch", label: "Date of Dispatch" },
    ],
  },
  {
    title: "Product & Origin",
    fields: [
      { key: "ProductType", label: "Product Type" },
      { key: "Feedstock", label: "Feedstock (Raw Material Type)", required: true },
      { key: "RawMaterialType", label: "Raw Material Type (detail)" },
      { key: "Pathway", label: "Pathway", required: true },
      { key: "CountryOfOrigin", label: "Country of Origin", required: true },
      { key: "CountryOfRawMaterialOrigin", label: "Country of Raw Material Origin" },
      { key: "CountryOfBiofuelProduction", label: "Country of Biofuel Production" },
      { key: "StartDateOfBiofuelUse", label: "Start Date of Biofuel Use" },
      { key: "AdditionalInformation", label: "Additional Information", multiline: true },
    ],
  },
  {
    title: "Quantity & Energy",
    fields: [
      { key: "CertifiedVolume", label: "Certified Quantity (mt) *", required: true },
      { key: "CertifiedQuantityM3", label: "Certified Volume (m³)" },
      { key: "EnergyContentMJ", label: "Energy Content (MJ)" },
      { key: "GHGIntensity", label: "GHG Intensity (gCO₂eq/MJ)", required: true },
      { key: "TotalGHGEmissions", label: "Total GHG Emissions (gCO₂eq/MJ)" },
    ],
  },
  {
    title: "Compliance Flags",
    fields: [
      { key: "EUREDCompliant", label: "EU RED Compliant", yesno: true },
      { key: "ISCCCompliant", label: "ISCC Compliant", yesno: true },
      { key: "ChainOfCustody", label: "Chain of Custody" },
      { key: "ComplyWithArt29RED3", label: "Comply with Art 29/RED3", yesno: true },
      { key: "CultivatedAsIntermediateCrop", label: "Cultivated as Intermediate Crop", yesno: true },
      { key: "LowILUCRisk", label: "Low ILUC Risk", yesno: true },
      { key: "MeetsDefinitionOfWaste", label: "Meets Definition of Waste", yesno: true },
      { key: "PermitNumberWaste", label: "Permit Number (Waste)" },
      { key: "SupportForProduction", label: "Support for Production", yesno: true },
      { key: "SupportScheme", label: "Support Scheme" },
      { key: "DefaultRED3Applied", label: "Default RED3 Applied", yesno: true },
    ],
  },
  {
    title: "GHG Components",
    fields: [
      { key: "Eec", label: "Eec" }, { key: "El", label: "El" },
      { key: "Ep", label: "Ep" }, { key: "Etd", label: "Etd" },
      { key: "Eu", label: "Eu" }, { key: "Esca", label: "Esca" },
      { key: "Eccs", label: "Eccs" }, { key: "Eccr", label: "Eccr" },
      { key: "EUnit", label: "E Unit" },
      { key: "ESCASavings", label: "ESCA Savings" },
      { key: "NUTS2Area", label: "NUTS2 Area" },
      { key: "AllocatedToHeat", label: "Allocated to Heat (gCO₂eq/MJ heat)" },
      { key: "AllocatedToElectricity", label: "Allocated to Electricity (gCO₂eq/MJ elec.)" },
    ],
  },
  {
    title: "Sector & Certification",
    fields: [
      { key: "Transport", label: "Transport", yesno: true },
      { key: "ElectricityProduction", label: "Electricity Production", yesno: true },
      { key: "ElectricityOutermost", label: "Electricity Outermost", yesno: true },
      { key: "HeatingAndCooling", label: "Heating and Cooling", yesno: true },
      { key: "CoalSubstitution", label: "Coal Substitution", yesno: true },
      { key: "FSS", label: "FSS" },
      { key: "EUDR", label: "EUDR" },
      { key: "NonGMOFood", label: "Non-GMO Food" },
      { key: "NonGMOTechnical", label: "Non-GMO Technical" },
    ],
  },
];

// ─── Field input helper ───────────────────────────────────────────────────────

function FieldInput({
  fieldDef, value, onChange, disabled,
}: {
  fieldDef: { key: string; label: string; required?: boolean; type?: string; multiline?: boolean; yesno?: boolean };
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  if (fieldDef.key === "IssueDate") {
    return (
      <SmartDateInput value={value} onChange={onChange} />
    );
  }
  if (fieldDef.yesno) {
    return (
      <select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}
        style={{ color: value === "" ? "#9ca3af" : "inherit" }}>
        <option value="">—</option>
        <option value="Yes">Yes</option>
        <option value="No">No</option>
        <option value="N/A">N/A</option>
      </select>
    );
  }
  if (fieldDef.multiline) {
    return (
      <textarea value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}
        rows={2} style={{ resize: "vertical", fontFamily: "inherit", fontSize: 13, width: "100%", padding: "6px 8px", borderRadius: 4, border: "1px solid #d1d5db" }} />
    );
  }
  return (
    <input
      type={fieldDef.type ?? "text"}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      placeholder={fieldDef.label}
    />
  );
}

// ─── Certificate Detail Modal (View all 55 fields) ────────────────────────────

function CertificateDetailModal({ cert, onClose }: { cert: Certificate; onClose: () => void }) {
  const [showPreview, setShowPreview] = useState(false);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const hasPdf = !!cert.FileLink;

  useEffect(() => {
    if (hasPdf) {
      getCertificatePdfUrl(cert.CertificateID)
        .then(res => setPdfUrl(res.url))
        .catch(err => console.error("Failed to load PDF URL", err));
    }
  }, [hasPdf, cert.CertificateID]);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: showPreview ? 1000 : 780, width: "100%", maxHeight: "90vh", display: "flex", flexDirection: "column", transition: "max-width 0.3s ease" }}>
        <div className="modal-header" style={{ flexShrink: 0 }}>
          <h2 className="modal-title">Certificate Details: {cert.CertificateID}</h2>
          <div style={{ display: "flex", gap: "8px" }}>
            {hasPdf && (
              <>
                <button className="btn btn-secondary" style={{ padding: "4px 10px", fontSize: 12, background: showPreview ? "#e5e7eb" : undefined }}
                  onClick={() => setShowPreview(!showPreview)}>
                  {showPreview ? "👁 Hide PDF" : "👁 View PDF"}
                </button>
                <a href={pdfUrl || "#"} 
                   download={`${cert.CertificateID}.pdf`}
                   className="btn btn-primary"
                   style={{ padding: "6px 12px", fontSize: 12, textDecoration: "none", display: "inline-flex", alignItems: "center" }}>
                   ⬇ Download PDF
                </a>
              </>
            )}
            <button className="btn btn-secondary" style={{ padding: "4px 10px", fontSize: 12 }} onClick={onClose}>✕ Close</button>
          </div>
        </div>
        <div className="modal-body" style={{ display: "flex", gap: "20px", overflow: "hidden", padding: 0, flex: 1 }}>
          {/* Left panel: Data */}
          <div style={{ flex: showPreview ? "0 0 450px" : "1", overflowY: "auto", padding: "24px" }}>
            {FORM_SECTIONS.map((section) => {
              const sectionRows = section.fields.map(f => ({ label: f.label, value: str((cert as any)[f.key]) }))
                .filter(r => r.value && r.value !== "0" && r.value !== "0.00");
              if (!sectionRows.length) return null;
              return (
                <div key={section.title} style={{ marginBottom: 16 }}>
                  <div style={{ fontWeight: 700, fontSize: 13, color: "#374151", marginBottom: 6, borderBottom: "1px solid #e5e7eb", paddingBottom: 4 }}>
                    {section.title}
                  </div>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                    <tbody>
                      {sectionRows.map((r, i) => (
                        <tr key={i} style={{ background: i % 2 === 0 ? "#f9fafb" : "#fff" }}>
                          <td style={{ padding: "5px 10px", fontWeight: 600, color: "#4b5563", width: "40%", whiteSpace: "nowrap" }}>{r.label.replace(/ \*$/, "")}</td>
                          <td style={{ padding: "5px 10px", wordBreak: "break-word" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                              <span>{r.value}</span>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })}
          </div>
          {/* Right panel: PDF Preview */}
          {showPreview && hasPdf && (
            <div style={{ flex: 1, borderLeft: "1px solid #e5e7eb", background: "#1f2937" }}>
              <iframe
                src={pdfUrl || ""}
                style={{ width: "100%", height: "100%", border: "none" }}
                title="PDF Preview"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function Certificates() {
  const [rows, setRows] = useState<Certificate[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<Record<string, string>>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  // UI mode: "summary" (grid) or "view" (single certificate overview)
  const [viewMode, setViewMode] = useState<"summary" | "view">("summary");
  const [viewCert, setViewCert] = useState<Certificate | null>(null);

  const [supplierMap, setSupplierMap] = useState<Record<string, Supplier>>({});

  // ─── Document Upload State ───
  const [activeUploadLog, setActiveUploadLog] = useState<UploadLog | null>(null);
  const [uploadHistory, setUploadHistory] = useState<UploadLog[]>([]);
  const [historyOpen, setHistoryOpen] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [polling, setPolling] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const tableScrollRef = useRef<HTMLDivElement>(null);

  // Trap wheel events inside the table box so the outer page never scrolls
  useEffect(() => {
    const el = tableScrollRef.current;
    if (!el) return;
    const handler = (e: WheelEvent) => {
      const { scrollTop, scrollLeft, scrollHeight, scrollWidth, clientHeight, clientWidth } = el;
      const scrollingDown = e.deltaY > 0;
      const scrollingRight = e.deltaX > 0;
      const atBottom = scrollTop + clientHeight >= scrollHeight - 1;
      const atTop = scrollTop <= 0;
      const atRight = scrollLeft + clientWidth >= scrollWidth - 1;
      const atLeft = scrollLeft <= 0;
      // Only block if the box can absorb the scroll in the given direction
      const blocksY = (scrollingDown && !atBottom) || (!scrollingDown && !atTop);
      const blocksX = (scrollingRight && !atRight) || (!scrollingRight && !atLeft);
      if (blocksY || blocksX) {
        e.preventDefault();
      }
    };
    el.addEventListener("wheel", handler, { passive: false });
    return () => el.removeEventListener("wheel", handler);
  }, []);

  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [filters, setFilters] = useState<CertificateFilters>({
    feedstock: "", pathway: "", origin: "", issuing_body: "", issue_date_start: "", issue_date_end: "",
  });

  const [historyPage, setHistoryPage] = useState(1);
  const [historySize, setHistorySize] = useState(10);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyFilters, setHistoryFilters] = useState<UploadLogFilters>({
    date_start: "", date_end: "", status: "", has_errors: false, has_skipped: false, has_successful: false,
  });
  const [deleteTarget, setDeleteTarget] = useState<UploadLog | null>(null);
  const [deleteRecord, setDeleteRecord] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [unsuccessfulRows, setUnsuccessfulRows] = useState<any[]>([]);
  const [unsuccessfulTypeFilter, setUnsuccessfulTypeFilter] = useState("all");

  async function loadData(silent = false) {
    if (!silent) setLoading(true);
    try {
      const res = await getCertificates({ ...filters, page, size });
      setRows(res.items);
      setTotalRows(res.total);
    } catch (err: any) {
      setError(err.message ?? "Failed to load certificates");
    } finally {
      if (!silent) setLoading(false);
    }
  }

  async function loadHistoryData() {
    try {
      const logs = await getCertificateUploadLogs({ ...historyFilters, page: historyPage, size: historySize });
      setUploadHistory(logs.items);
      setHistoryTotal(logs.total);
      
      // Aggregate unsuccessful rows from all logs on current page
      const aggRows: any[] = [];
      logs.items.forEach((log: UploadLog) => {
        if (log.details?.skipped) {
          log.details.skipped.forEach((s: any) => {
            aggRows.push({ ...s, type: 'skipped', fileName: log.filename, timestamp: log.timestamp });
          });
        }
        if (log.details?.errors) {
          log.details.errors.forEach((e: any) => {
            aggRows.push({ ...e, type: 'error', fileName: log.filename, timestamp: log.timestamp });
          });
        }
      });
      setUnsuccessfulRows(aggRows);
    } catch (err: any) { console.error(err); }
  }

  async function handleDeleteUploadLog(log: UploadLog, deleteRec: boolean) {
    setDeleting(true);
    try {
      await deleteCertificateUploadLog(log.id, deleteRec);
      setDeleteTarget(null); setDeleteRecord(false);
      if (activeUploadLog?.id === log.id) setActiveUploadLog(null);
      await loadHistoryData();
      if (deleteRec) await loadData();
    } catch (err: any) { alert("Delete failed: " + err.message); }
    finally { setDeleting(false); }
  }

  useEffect(() => { loadData(); }, [page, size]);
  useEffect(() => { loadHistoryData(); }, [historyPage, historySize]);

  useEffect(() => {
    async function loadSuppliers() {
      try {
        const res = await getSuppliers();
        // create map based on lowercased name
        const items = Array.isArray(res) ? res : (res as any).items || [];
        const smap: Record<string, Supplier> = {};
        for (const s of items) {
          smap[s.SupplierName.toLowerCase().trim()] = s;
        }
        setSupplierMap(smap);
      } catch (err) {
        console.error("Failed to fetch suppliers for lookup", err);
      }
    }
    loadSuppliers();
  }, []);

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    try {
      setUploading(true); setError(null); setActiveUploadLog(null);
      
      if (files.length === 1) {
        // Single file: keep original behavior (polling + auto-feedback)
        const res = await uploadCertificates(files[0]);
        setPolling(true);
        pollStatus(res.log_id);
      } else {
        // Batch upload
        await uploadCertificatesBatch(files);
        // For batch, we just refresh the history and let user see status there
        setUploading(false);
        await loadHistoryData();
        alert(`Successfully queued ${files.length} certificates for processing. Check the 'Recent Uploads' section below for status updates.`);
      }
    } catch (err: any) {
      setError(err.message ?? "Failed to upload file");
      setUploading(false);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function pollStatus(logId: number) {
    if (!logId) return;
    const interval = setInterval(async () => {
      try {
        const log = await getCertificateUploadStatus(logId);
        setActiveUploadLog(log);
        if (log.status === "COMPLETED" || log.status === "FAILED") {
          clearInterval(interval);
          setPolling(false); setUploading(false);
          await loadData(true); await loadHistoryData();
        }
      } catch {
        clearInterval(interval); setPolling(false); setLoading(false);
        setError("Error polling upload status");
      }
    }, 1500);
  }

  function resetForm() { setForm(EMPTY_FORM); setEditingId(null); setFormError(null); }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!form.CertificateID.trim() || !form.BatchNo.trim()) {
      setFormError("Certificate ID and Batch No. are required."); return;
    }
    const vol = Number(form.CertifiedVolume);
    const ghg = Number(form.GHGIntensity);
    if (!Number.isFinite(vol) || vol <= 0) { setFormError("Certified volume must be a positive number."); return; }
    if (!Number.isFinite(ghg) || ghg <= 0) { setFormError("GHG intensity must be a positive number."); return; }
    if (!form.IssueDate) { setFormError("Issue date is required."); return; }

    const payload = {
      ...Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v || null])),
      CertificateID: form.CertificateID.trim(),
      BatchNo: form.BatchNo.trim(),
      CertifiedVolume: vol,
      GHGIntensity: ghg,
      CertifiedQuantityMT: vol,
      CertifiedQuantityM3: form.CertifiedQuantityM3 ? Number(form.CertifiedQuantityM3) : null,
      EnergyContentMJ: form.EnergyContentMJ ? Number(form.EnergyContentMJ) : null,
      TotalGHGEmissions: form.TotalGHGEmissions ? Number(form.TotalGHGEmissions) : null,
      QuantitySource: form.QuantitySource || null,
      IssueDate: form.IssueDate,
      Feedstock: form.Feedstock.trim() || "Unknown",
      Pathway: form.Pathway.trim() || "Unknown",
      CountryOfOrigin: form.CountryOfOrigin.trim() || "Unknown",
      IssuingBody: form.IssuingBody.trim() || "Unknown",
    } as Certificate;

    try {
      setLoading(true);
      if (editingId) {
        const saved = await updateCertificate(editingId, payload);
        setRows((prev) => prev.map((c) => c.CertificateID === editingId ? saved : c));
      } else {
        const saved = await createCertificate(payload);
        setRows((prev) => [saved, ...prev]);
      }
      resetForm(); setFormOpen(false);
    } catch (err: any) {
      setFormError(err.message ?? "Failed to save certificate");
    } finally { setLoading(false); }
  }

  function startEdit(row: Certificate) {
    setFormError(null);
    setEditingId(row.CertificateID);
    setForm(certToForm(row));
    setFormOpen(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleDelete(id: string) {
    if (!window.confirm(`Delete certificate "${id}"? This cannot be undone.`)) return;
    try {
      await deleteCertificate(id);
      setRows((prev) => prev.filter((c) => c.CertificateID !== id));
    } catch (err: any) { alert(err.message ?? "Failed to delete certificate"); }
  }

  const setF = (k: string) => (v: string) => {
    setForm((f) => {
      const next = { ...f, [k]: v };
      const supplier = Object.values(supplierMap).find(s => s.SupplierName === f.SupplierName);
      const factor = supplier?.ConversionFactor ? Number(supplier.ConversionFactor) : 1.5;

      if (k === "CertifiedVolume") {
        const val = Number(v);
        next.QuantitySource = "man_mt";
        if (!isNaN(val) && v !== "") {
          next.CertifiedQuantityM3 = (val * factor).toFixed(4);
        }
      } else if (k === "CertifiedQuantityM3") {
        const val = Number(v);
        next.QuantitySource = "man_m3";
        if (!isNaN(val) && v !== "") {
          next.CertifiedVolume = (val / factor).toFixed(4);
        }
      } else if (k === "SupplierName") {
        // If supplier changes, recalculate using new factor if we have a volume
        const newSupplier = Object.values(supplierMap).find(s => s.SupplierName === v);
        const newFactor = newSupplier?.ConversionFactor ? Number(newSupplier.ConversionFactor) : 1.5;
        const curVol = Number(f.CertifiedVolume);
        if (!isNaN(curVol) && f.CertifiedVolume !== "") {
          next.CertifiedQuantityM3 = (curVol * newFactor).toFixed(4);
        }
      }
      return next;
    });
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Certificate Register Center</h1>
          <p className="page-subtitle">Manage successful and unsuccessful certificate imports</p>
        </div>
      </div>

      <input type="file" accept=".pdf" multiple style={{ display: "none" }} ref={fileInputRef} onChange={handleFileUpload} />

      <div className="action-grid">
        <div className="action-card" onClick={() => fileInputRef.current?.click()}>
          <div className="action-icon blue"></div>
          <div className="action-content">
            <h3>Upload PoS/PoC Certificate PDFs</h3>
            <p>ISCC, RSB, or other certification body documents — AI will auto-parse.</p>
          </div>
        </div>
        <div className="action-card" onClick={() => { resetForm(); setFormOpen(true); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
          <div className="action-icon green"></div>
          <div className="action-content">
            <h3>New Certificate</h3>
            <p>Manually enter all 55 fields for a new certificate record.</p>
          </div>
        </div>
      </div>

      {uploading && (
        <div className="form-card" style={{ marginBottom: 24, padding: "16px 20px", display: "flex", alignItems: "center", gap: 12 }}>
          <div className="spinner" style={{ width: 18, height: 18, border: "2px solid #e5e7eb", borderTopColor: "#2563eb", borderRadius: "50%", animation: "spin 1s linear infinite" }} />
          <span style={{ fontSize: 14, fontWeight: 500 }}>
            {activeUploadLog?.status === "PROCESSING" ? "AI is parsing PDF… Certificate register will refresh when done." : "Uploading file…"}
          </span>
        </div>
      )}

      {activeUploadLog && activeUploadLog.status !== "PENDING" && activeUploadLog.status !== "PROCESSING" && (
        <UploadFeedback log={activeUploadLog} onDismiss={() => setActiveUploadLog(null)} />
      )}

      {deleteTarget && (
        <DeleteLogModal
          log={deleteTarget}
          deleteRecord={deleteRecord}
          setDeleteRecord={setDeleteRecord}
          onConfirm={(deleteRec) => handleDeleteUploadLog(deleteTarget, deleteRec)}
          onCancel={() => { setDeleteTarget(null); setDeleteRecord(false); }}
          deleting={deleting}
        />
      )}

      {viewCert && <CertificateDetailModal cert={viewCert} onClose={() => setViewCert(null)} />}

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>

      {/* ── New / Edit form ── */}
      {formOpen && (
        <div className="modal-overlay" onClick={() => { if (!editingId) { resetForm(); setFormOpen(false); } }}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 850, width: "100%", maxHeight: "90vh", display: "flex", flexDirection: "column" }}>
            <div className="modal-header" style={{ flexShrink: 0 }}>
              <h2 className="modal-title">{editingId ? "Edit Certificate (All Fields)" : "New Certificate (All Fields)"}</h2>
              <button className="btn btn-secondary" style={{ padding: "4px 10px", fontSize: 12 }} onClick={() => { resetForm(); setFormOpen(false); }}>✕ Close</button>
            </div>
            <div className="modal-body" style={{ overflowY: "auto", flex: 1, padding: "20px" }}>
              <form onSubmit={handleSubmit}>
                {FORM_SECTIONS.map((section) => (
                  <div key={section.title} style={{ marginBottom: 20 }}>
                    <div style={{
                      background: "#f0f9ff", borderLeft: "3px solid #2563eb",
                      padding: "6px 12px", fontWeight: 700, fontSize: 13,
                      color: "#1e40af", marginBottom: 12, borderRadius: "0 4px 4px 0"
                    }}>
                      {section.title}
                    </div>
                    <div className="form-grid" style={{ margin: 0 }}>
                      {section.fields.map((fd) => (
                        <div key={fd.key} className="form-field">
                          <label>
                            {fd.label}
                            {(fd as any).required && <span style={{ color: "#dc2626" }}> *</span>}:
                          </label>
                          <FieldInput
                            fieldDef={fd}
                            value={form[fd.key] ?? ""}
                            onChange={setF(fd.key)}
                            disabled={fd.key === "CertificateID" && !!editingId}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                ))}

                <div className="form-actions" style={{ marginTop: "16px" }}>
                  <button className="btn btn-primary" type="submit" disabled={loading}>
                    {editingId ? "Update Certificate" : "Save Certificate"}
                  </button>
                  <button type="button" className="btn btn-secondary"
                    onClick={() => { resetForm(); if (!editingId) setFormOpen(false); }}>
                    Reset
                  </button>
                  {editingId && (
                    <button type="button" className="btn btn-secondary"
                      onClick={() => { resetForm(); setFormOpen(false); }}>
                      Cancel
                    </button>
                  )}
                  {formError && <div className="form-error">{formError}</div>}
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* ── Recent Uploads ── */}
      {(historyTotal > 0 || uploadHistory.length > 0 || historyFilters.date_start || historyFilters.date_end || historyFilters.status || historyFilters.has_errors || historyFilters.has_skipped || historyFilters.has_successful) && (
        <div className="table-card" style={{ marginBottom: 24 }}>
          <div className="table-header" style={{ cursor: "pointer", userSelect: "none", display: "flex", justifyContent: "space-between", alignItems: "center" }}
            onClick={() => setHistoryOpen(!historyOpen)}>
            <div className="table-title">Recent Uploads</div>
            <span style={{ fontSize: 18, transform: historyOpen ? "rotate(0deg)" : "rotate(180deg)", display: "inline-block", transition: "transform 0.2s" }}>▴</span>
          </div>

          {historyOpen && (
            <>
              <div style={{ padding: "12px 20px", background: "#f9fafb", borderBottom: "1px solid #e5e7eb" }}>
                <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "flex-end" }}>
                  <div className="form-field" style={{ width: "130px" }}>
                    <label>Date (From)</label>
                    <input type="date" value={historyFilters.date_start || ""} onChange={e => setHistoryFilters(f => ({ ...f, date_start: e.target.value }))} />
                  </div>
                  <div className="form-field" style={{ width: "130px" }}>
                    <label>Date (To)</label>
                    <input type="date" value={historyFilters.date_end || ""} onChange={e => setHistoryFilters(f => ({ ...f, date_end: e.target.value }))} />
                  </div>
                  <div className="form-field" style={{ flex: 1, minWidth: "100px" }}>
                    <label>Status</label>
                    <select value={historyFilters.status || ""} onChange={e => setHistoryFilters(f => ({ ...f, status: e.target.value }))}>
                      <option value="">All</option>
                      <option value="COMPLETED">Completed</option>
                      <option value="FAILED">Failed</option>
                      <option value="PROCESSING">Processing</option>
                    </select>
                  </div>
                  <div style={{ display: "flex", gap: "12px", alignItems: "center", height: "34px", paddingBottom: "4px" }}>
                    {[["has_errors", "Has Errors"], ["has_skipped", "Has Skipped"], ["has_successful", "Has Success"]].map(([k, lbl]) => (
                      <label key={k} style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12, cursor: "pointer" }}>
                        <input type="checkbox" checked={(historyFilters as any)[k]} onChange={e => setHistoryFilters(f => ({ ...f, [k]: e.target.checked }))} /> {lbl}
                      </label>
                    ))}
                  </div>
                  <div style={{ display: "flex", gap: "6px" }}>
                    <button className="btn btn-primary" style={{ padding: "6px 12px" }} onClick={() => { setHistoryPage(1); loadHistoryData(); }}>Filter</button>
                    <button className="btn btn-secondary" style={{ padding: "6px 12px" }} onClick={() => {
                      setHistoryFilters({ date_start: "", date_end: "", status: "", has_errors: false, has_skipped: false, has_successful: false });
                      setHistoryPage(1); setTimeout(() => loadHistoryData(), 0);
                    }}>Reset</button>
                  </div>
                </div>
              </div>

              <table className="data-table" style={{ fontSize: 12 }}>
                <thead>
                  <tr><th>Time</th><th>File Name</th><th>Status</th><th>Summary</th><th>Actions</th></tr>
                </thead>
                <tbody>
                  {uploadHistory.length > 0 ? uploadHistory.map((log) => (
                    <tr key={log.id}>
                      <td>{new Date(log.timestamp).toLocaleString()}</td>
                      <td>{log.filename}</td>
                      <td>
                        <span style={{
                          padding: "2px 6px", borderRadius: 4, fontSize: 10, fontWeight: 600,
                          background: log.status === "COMPLETED" ? "#f0fdf4" : log.status === "FAILED" ? "#fef2f2" : "#fefce8",
                          color: log.status === "COMPLETED" ? "#166534" : log.status === "FAILED" ? "#991b1b" : "#854d0e",
                        }}>{log.status}</span>
                      </td>
                      <td>{log.summary || "—"}</td>
                      <td style={{ display: "flex", gap: 4 }}>
                        <button className="btn btn-secondary" style={{ padding: "2px 6px", fontSize: 10 }}
                          onClick={async () => {
                            try {
                              const fullLog = await getCertificateUploadStatus(log.id);
                              setActiveUploadLog(fullLog);
                              window.scrollTo({ top: 0, behavior: "smooth" });
                            } catch { alert("Failed to fetch upload details."); }
                          }}>
                          View Details
                        </button>
                        <button className="btn btn-secondary"
                          style={{ padding: "2px 6px", fontSize: 10, color: "#b91c1c", borderColor: "#fca5a5" }}
                          onClick={() => { setDeleteTarget(log); setDeleteRecord(false); }}>
                          Delete
                        </button>
                      </td>
                    </tr>
                  )) : (
                    <tr><td colSpan={5} style={{ textAlign: "center", padding: "12px", color: "#6b7280" }}>No upload logs found.</td></tr>
                  )}
                </tbody>
              </table>

              <div style={{ padding: "12px 20px", borderTop: "1px solid #e5e7eb", display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "13px" }}>
                <div style={{ color: "#6b7280" }}>
                  Showing {historyTotal > 0 ? (historyPage - 1) * historySize + 1 : 0} to {Math.min(historyPage * historySize, historyTotal)} of {historyTotal} entries
                </div>
                <div style={{ display: "flex", gap: "16px", alignItems: "center" }}>
                  <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                    <span>Rows:</span>
                    <select value={historySize} onChange={(e) => { setHistorySize(Number(e.target.value)); setHistoryPage(1); }}
                      style={{ padding: "4px 8px", borderRadius: "4px", border: "1px solid #d1d5db" }}>
                      {[5, 10, 20].map(n => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </div>
                  <div style={{ display: "flex", gap: "4px" }}>
                    <button className="btn btn-secondary" style={{ padding: "4px 8px" }} disabled={historyPage === 1} onClick={() => setHistoryPage(p => Math.max(1, p - 1))}>Prev</button>
                    <button className="btn btn-secondary" style={{ padding: "4px 8px" }} disabled={historyPage * historySize >= historyTotal} onClick={() => setHistoryPage(p => p + 1)}>Next</button>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}



      {/* ── Successful Certificate Register ── */}
      <div className="table-card">
        <div className="table-header">
          <div className="table-title">Successful Certificate Register (PoS/PoC)</div>
        </div>

        <div style={{ padding: "12px 20px", background: "#f9fafb", borderBottom: "1px solid #e5e7eb" }}>
          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "flex-end" }}>
            <div className="form-field" style={{ flex: 1, minWidth: "120px" }}>
              <label>Feedstock</label>
              <input value={filters.feedstock || ""} onChange={e => setFilters(f => ({ ...f, feedstock: e.target.value }))} placeholder="Search feedstock..." />
            </div>
            <div className="form-field" style={{ flex: 1, minWidth: "100px" }}>
              <label>Pathway</label>
              <select value={filters.pathway || ""} onChange={e => setFilters(f => ({ ...f, pathway: e.target.value }))}>
                <option value="">All</option>
                <option value="HEFA">HEFA</option>
                <option value="FT">FT</option>
                <option value="ATJ">ATJ</option>
              </select>
            </div>
            <div className="form-field" style={{ flex: 1, minWidth: "120px" }}>
              <label>Origin</label>
              <input value={filters.origin || ""} onChange={e => setFilters(f => ({ ...f, origin: e.target.value }))} placeholder="Search country..." />
            </div>
            <div className="form-field" style={{ flex: 1, minWidth: "100px" }}>
              <label>Issuing Body</label>
              <select value={filters.issuing_body || ""} onChange={e => setFilters(f => ({ ...f, issuing_body: e.target.value }))}>
                <option value="">All</option>
                <option value="ISCC">ISCC</option>
                <option value="RSB">RSB</option>
              </select>
            </div>
            <div className="form-field" style={{ width: "130px" }}>
              <label>Issue Date (From)</label>
              <input type="date" value={filters.issue_date_start || ""} onChange={e => setFilters(f => ({ ...f, issue_date_start: e.target.value }))} />
            </div>
            <div className="form-field" style={{ width: "130px" }}>
              <label>Issue Date (To)</label>
              <input type="date" value={filters.issue_date_end || ""} onChange={e => setFilters(f => ({ ...f, issue_date_end: e.target.value }))} />
            </div>
            <div style={{ display: "flex", gap: "6px" }}>
              <button className="btn btn-primary" style={{ padding: "6px 12px" }} onClick={() => { setPage(1); loadData(); }}>Filter</button>
              <button className="btn btn-secondary" style={{ padding: "6px 12px" }} onClick={() => {
                setFilters({ feedstock: "", pathway: "", origin: "", issuing_body: "", issue_date_start: "", issue_date_end: "" });
                setPage(1); setTimeout(() => loadData(), 0);
              }}>Reset</button>
            </div>
          </div>
        </div>

        {loading && <div style={{ padding: "12px 20px", fontSize: 13 }}>Loading…</div>}
        {error && <div style={{ padding: "12px 20px", fontSize: 13, color: "#b91c1c", background: "#fef2f2" }}>{error}</div>}

        {!loading && !error && (
          <>
            <div style={{ width: "100%", overflowY: "auto", maxHeight: 520 }}>
              <table className="data-table" style={{ width: "100%", tableLayout: "fixed" }}>
                <thead style={{ position: "sticky", top: 0, zIndex: 2, background: "#f9fafb" }}>
                  <tr>
                    <th style={{ width: "12%" }}>Certificate No.</th>
                    <th style={{ width: "9%" }}>Issue Date</th>
                    <th style={{ width: "12%" }}>Supplier</th>
                    <th style={{ width: "9%" }}>Certified Quantity (mt)</th>
                    <th style={{ width: "9%" }}>MT Src</th>
                    <th style={{ width: "9%" }}>Certified Volume (m³)</th>
                    <th style={{ width: "9%" }}>M3 Src</th>
                    <th style={{ width: "7%" }}>CF</th>
                    <th style={{ width: "9%" }}>GHG / MJ</th>
                    <th style={{ width: "15%" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((c) => {
                    const vol_mt = c.CertifiedQuantityMT != null
                      ? Number(c.CertifiedQuantityMT).toLocaleString(undefined, { maximumFractionDigits: 2 })
                      : Number(c.CertifiedVolume || 0).toFixed(2);
                    const vol_m3 = c.CertifiedQuantityM3 != null
                      ? Number(c.CertifiedQuantityM3).toLocaleString(undefined, { maximumFractionDigits: 2 })
                      : "—";

                    const isPDF = c.QuantitySource?.startsWith("pdf_");
                    const baseSource = c.QuantitySource?.replace("pdf_", "").replace("man_", "");
                    
                    // Display Logic:
                    // If source contains 'mt' (or 'both') -> mt is PDF or MANUAL, m3 is CALC
                    // If source contains 'm3' (or 'both') -> m3 is PDF or MANUAL, mt is CALC
                    const mtIsPrimary = baseSource === "both" || baseSource === "mt";
                    const m3IsPrimary = baseSource === "both" || baseSource === "m3";
                    
                    const mtSourceText = mtIsPrimary ? (isPDF ? "PDF" : "MANUAL") : "CALC";
                    const m3SourceText = m3IsPrimary ? (isPDF ? "PDF" : "MANUAL") : "CALC";
                    
                    const mtSourceColor = mtSourceText === "CALC" ? "#6b7280" : (mtSourceText === "MANUAL" ? "#f59e0b" : "#0369a1");
                    const m3SourceColor = m3SourceText === "CALC" ? "#6b7280" : (m3SourceText === "MANUAL" ? "#f59e0b" : "#0369a1");

                    const cfValue = c.ConversionFactor ? Number(c.ConversionFactor).toFixed(3) : "—";
                    const isMTBold = mtSourceText !== "CALC";
                    const isM3Bold = m3SourceText !== "CALC";

                    const td = (v: string | null | undefined) => (
                      <td style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={v ?? ""}>{v || "—"}</td>
                    );
                    return (
                      <tr key={c.CertificateID}>
                        <td style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={c.CertificateID}>
                          {c.CertificateID}
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>{formatDate(c.IssueDate)}</td>
                        {td(c.SupplierName)}
                        <td style={{ whiteSpace: "nowrap", fontWeight: isMTBold ? 700 : 400 }}>{vol_mt}</td>
                        <td style={{ fontSize: 10, fontWeight: 700, color: mtSourceColor }}>{mtSourceText}</td>
                        <td style={{ whiteSpace: "nowrap", fontWeight: isM3Bold ? 700 : 400 }}>{vol_m3}</td>
                        <td style={{ fontSize: 10, fontWeight: 700, color: m3SourceColor }}>{m3SourceText}</td>
                        <td style={{ fontSize: 11, color: "#475569", fontWeight: 500 }}>{cfValue}</td>
                        <td style={{ whiteSpace: "nowrap" }}>{Number(c.GHGIntensity).toFixed(2)}</td>
                        <td>
                          <div style={{ display: "flex", gap: 4 }}>
                            <button type="button" className="btn btn-secondary" style={{ padding: "3px 6px", fontSize: 10 }} onClick={() => setViewCert(c)}>View</button>
                            <button type="button" className="btn btn-primary"   style={{ padding: "3px 6px", fontSize: 10 }} onClick={() => startEdit(c)}>Edit</button>
                            <button type="button" className="btn btn-delete"    style={{ padding: "3px 6px", fontSize: 10 }} onClick={() => handleDelete(c.CertificateID)}>Del</button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {rows.length === 0 && (
                    <tr><td colSpan={7} style={{ padding: "14px 20px", color: "#6b7280" }}>No certificates yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>

            <div style={{ padding: "12px 20px", borderTop: "1px solid #e5e7eb", display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "13px" }}>
              <div style={{ color: "#6b7280" }}>
                Showing {(page - 1) * size + 1} to {Math.min(page * size, totalRows)} of {totalRows} entries
              </div>
              <div style={{ display: "flex", gap: "16px", alignItems: "center" }}>
                <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                  <span>Rows per page:</span>
                  <select value={size} onChange={(e) => { setSize(Number(e.target.value)); setPage(1); }}
                    style={{ padding: "4px 8px", borderRadius: "4px", border: "1px solid #d1d5db" }}>
                    {[10, 20, 50, 100].map(n => <option key={n} value={n}>{n}</option>)}
                  </select>
                </div>
                <div style={{ display: "flex", gap: "4px" }}>
                  <button className="btn btn-secondary" style={{ padding: "4px 8px" }}
                    disabled={page === 1} onClick={() => setPage(p => Math.max(1, p - 1))}>Previous</button>
                  <button className="btn btn-secondary" style={{ padding: "4px 8px" }}
                    disabled={page * size >= totalRows} onClick={() => setPage(p => p + 1)}>Next</button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {/* ── Unsuccessful Certificate Register ── */}
      <div className="table-card" style={{ marginBottom: 32, borderTop: "4px solid #ef4444" }}>
        <div className="table-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div className="table-title">Unsuccessful Certificate Register (PoS/PoC)</div>
          <div style={{ display: "flex", gap: "8px" }}>
            <button className={`btn ${unsuccessfulTypeFilter === 'all' ? 'btn-primary' : 'btn-secondary'}`}
              style={{ padding: "4px 10px", fontSize: 11 }} onClick={() => setUnsuccessfulTypeFilter('all')}>All Issues</button>
            <button className={`btn ${unsuccessfulTypeFilter === 'skipped' ? 'btn-primary' : 'btn-secondary'}`}
              style={{ padding: "4px 10px", fontSize: 11 }} onClick={() => setUnsuccessfulTypeFilter('skipped')}>Skipped</button>
            <button className={`btn ${unsuccessfulTypeFilter === 'error' ? 'btn-primary' : 'btn-secondary'}`}
              style={{ padding: "4px 10px", fontSize: 11 }} onClick={() => setUnsuccessfulTypeFilter('error')}>Errors</button>
          </div>
        </div>
        
        <div style={{ width: "100%", overflowX: "auto" }}>
          <table className="data-table" style={{ fontSize: 12 }}>
            <thead>
              <tr>
                <th style={{ width: "15%" }}>File Name</th>
                <th style={{ width: "8%" }}>Row #</th>
                <th style={{ width: "15%" }}>PoS/Certificate ID</th>
                <th style={{ width: "10%" }}>Type</th>
                <th>Reason / Error Message</th>
                <th style={{ width: "15%" }}>Timestamp</th>
              </tr>
            </thead>
            <tbody>
              {unsuccessfulRows
                .filter(r => unsuccessfulTypeFilter === 'all' || r.type === unsuccessfulTypeFilter)
                .length > 0 ? unsuccessfulRows
                  .filter(r => unsuccessfulTypeFilter === 'all' || r.type === unsuccessfulTypeFilter)
                  .map((r, i) => (
                    <tr key={i}>
                      <td title={r.fileName} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.fileName}</td>
                      <td>{r.row}</td>
                      <td style={{ fontWeight: 600 }}>{r.id || "N/A"}</td>
                      <td>
                        <span style={{
                          padding: "2px 6px", borderRadius: 4, fontSize: 10, fontWeight: 700,
                          background: r.type === 'skipped' ? "#fefce8" : "#fef2f2",
                          color: r.type === 'skipped' ? "#854d0e" : "#991b1b"
                        }}>
                          {r.type.toUpperCase()}
                        </span>
                      </td>
                      <td style={{ color: "#475569" }}>{r.reason || r.error || "Unknown issue"}</td>
                      <td style={{ color: "#94a3b8" }}>{new Date(r.timestamp).toLocaleString()}</td>
                    </tr>
              )) : (
                <tr><td colSpan={6} style={{ textAlign: "center", padding: "24px", color: "#94a3b8" }}>No records match the current filters.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div style={{ padding: "10px 20px", background: "#f8fafc", fontSize: 11, color: "#64748b", borderTop: "1px solid #e2e8f0" }}>
          Showing issues from the latest {uploadHistory.length} upload logs. To see more, change the paging in Recent Uploads.
        </div>
      </div>
    </div>
  );
}

// ─── Delete Log Modal ─────────────────────────────────────────────────────────

function DeleteLogModal({ log, deleteRecord, setDeleteRecord, onConfirm, onCancel, deleting }: {
  log: UploadLog; deleteRecord: boolean; setDeleteRecord: (v: boolean) => void;
  onConfirm: (v: boolean) => void; onCancel: () => void; deleting: boolean;
}) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ background: "white", borderRadius: 10, padding: 28, maxWidth: 440, width: "90%", boxShadow: "0 20px 60px rgba(0,0,0,0.2)" }}>
        <div style={{ fontSize: 18, fontWeight: 700, color: "#1f2937", marginBottom: 8 }}>Delete Upload Log</div>
        <div style={{ fontSize: 13, color: "#6b7280", marginBottom: 18 }}>
          Are you sure you want to delete the upload log and PDF file for:
          <div style={{ fontWeight: 600, color: "#1f2937", marginTop: 6, padding: "6px 10px", background: "#f3f4f6", borderRadius: 6 }}>{log.filename}</div>
        </div>
        <label style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "12px", background: "#fef2f2", borderRadius: 8, border: "1px solid #fca5a5", marginBottom: 20, cursor: "pointer" }}>
          <input type="checkbox" checked={deleteRecord} onChange={e => setDeleteRecord(e.target.checked)} style={{ marginTop: 2 }} />
          <div>
            <div style={{ fontWeight: 600, color: "#b91c1c", fontSize: 13 }}>Also delete the certificate record from database</div>
            <div style={{ fontSize: 11, color: "#6b7280", marginTop: 2 }}>This will permanently remove the associated certificate entry. This action cannot be undone.</div>
          </div>
        </label>
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
          <button className="btn btn-secondary" onClick={onCancel} disabled={deleting}>Cancel</button>
          <button className="btn btn-primary" style={{ background: "#dc2626", borderColor: "#dc2626" }}
            onClick={() => onConfirm(deleteRecord)} disabled={deleting}>
            {deleting ? "Deleting…" : deleteRecord ? "Delete Log & Record" : "Delete Log Only"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Upload Feedback Modal ────────────────────────────────────────────────────

function UploadFeedback({ log, onDismiss }: { log: UploadLog; onDismiss: () => void }) {
  const results = log.details;
  const [openCategory, setOpenCategory] = useState<string | null>(
    results?.errors?.length ? "errors" : results?.skipped?.length ? "skipped" : "successful"
  );
  const [showPreview, setShowPreview] = useState(false);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);

  const toggle = (cat: string) => setOpenCategory(openCategory === cat ? null : cat);

  useEffect(() => {
    getUploadLogPdfUrl(log.id)
      .then(res => setPdfUrl(res.url))
      .catch(err => console.error("Failed to load upload log PDF URL", err));
  }, [log.id]);

  return (
    <div className="modal-overlay" onClick={onDismiss}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: showPreview ? 1000 : 700, width: "100%", maxHeight: "90vh", display: "flex", flexDirection: "column", transition: "max-width 0.3s ease" }}>
        
        {/* Header */}
        <div className="modal-header" style={{ flexShrink: 0 }}>
          <h2 className="modal-title" style={{ maxWidth: "60%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            Upload Results: {log.filename}
          </h2>
          <div style={{ display: "flex", gap: "8px" }}>
            <button className="btn btn-secondary" style={{ padding: "4px 10px", fontSize: 12, background: showPreview ? "#e5e7eb" : undefined }}
              onClick={() => setShowPreview(!showPreview)}>
              {showPreview ? "👁 Hide PDF" : "👁 View PDF"}
            </button>
            <button className="btn btn-secondary" style={{ padding: "4px 10px", fontSize: 12 }} onClick={onDismiss}>✕ Close</button>
          </div>
        </div>

        {/* Body */}
        <div className="modal-body" style={{ display: "flex", gap: "0", overflow: "hidden", padding: 0, flex: 1 }}>
          
          {/* Left panel: Data / Results */}
          <div style={{ flex: showPreview ? "0 0 500px" : "1", overflowY: "auto", padding: "24px", borderRight: showPreview ? "1px solid #e5e7eb" : "none" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
              <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: "#374151" }}>{log.summary}</p>
              <a href={pdfUrl || "#"} 
                 download={log.filename}
                 style={{ fontSize: 12, color: "#2563eb", fontWeight: 600, textDecoration: "none" }}>
                 ⬇ Download original
              </a>
            </div>

            {results && (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {/* Successful */}
                <div style={{ border: "1px solid #e5e7eb", borderRadius: 8, overflow: "hidden" }}>
                  <div style={{ padding: "10px 14px", background: "#f0fdf4", cursor: "pointer", display: "flex", justifyContent: "space-between", borderBottom: openCategory === "successful" ? "1px solid #e5e7eb" : "none" }}
                    onClick={() => toggle("successful")}>
                    <span style={{ fontSize: 13, color: "#166534", fontWeight: 700 }}>Successful ({results.successful?.length ?? 0})</span>
                    <span style={{ color: "#166534" }}>{openCategory === "successful" ? "▴" : "▾"}</span>
                  </div>
                  {openCategory === "successful" && (
                    <div style={{ padding: "12px", background: "#fff", maxHeight: 400, overflowY: "auto" }}>
                      {!results.successful?.length ? <span style={{ color: "#9ca3af", fontSize: 12 }}>None</span> : results.successful.map((s: any, i: number) => (
                        <div key={i} style={{ padding: "12px", marginBottom: "12px", background: "#f9fafb", border: "1px solid #e5e7eb", borderRadius: "8px" }}>
                          <div style={{ fontWeight: 700, color: "#111827", marginBottom: "8px", fontSize: 13 }}>ID: {s.id}</div>
                          {s.extracted_data ? (
                            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                              {Object.entries(s.extracted_data)
                                .filter(([k]) => !["_model_used", "_extraction_method", "Raw_Text_Preview", "FileLink"].includes(k))
                                .map(([k, v], idx) => (
                                  <div key={idx} style={{ padding: "6px 10px", background: "#fff", border: "1px solid #eceef1", borderRadius: "4px" }}>
                                    <div style={{ fontSize: 10, fontWeight: 700, color: "#9ca3af", textTransform: "uppercase", letterSpacing: "0.025em" }}>{k.replace(/_/g, " ")}</div>
                                    <div style={{ fontSize: 12, color: "#1f2937", marginTop: 2, wordBreak: "break-word" }}>{String(v)}</div>
                                  </div>
                                ))}
                            </div>
                          ) : <div style={{ color: "#9ca3af", fontSize: 12 }}>No data extracted.</div>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Skipped */}
                <div style={{ border: "1px solid #e5e7eb", borderRadius: 8, overflow: "hidden" }}>
                  <div style={{ padding: "10px 14px", background: "#fefce8", cursor: "pointer", display: "flex", justifyContent: "space-between", borderBottom: openCategory === "skipped" ? "1px solid #e5e7eb" : "none" }}
                    onClick={() => toggle("skipped")}>
                    <span style={{ fontSize: 13, color: "#854d0e", fontWeight: 700 }}>Skipped ({results.skipped?.length ?? 0})</span>
                    <span style={{ color: "#854d0e" }}>{openCategory === "skipped" ? "▴" : "▾"}</span>
                  </div>
                  {openCategory === "skipped" && (
                    <div style={{ padding: "12px", background: "#fff", maxHeight: 200, overflowY: "auto" }}>
                      {!results.skipped?.length ? <span style={{ color: "#9ca3af", fontSize: 12 }}>None</span> : results.skipped.map((s: any, i: number) => (
                        <div key={i} style={{ padding: "6px 0", fontSize: 12, borderBottom: i < results.skipped.length - 1 ? "1px solid #f3f4f6" : "none" }}>
                          <b>Row {s.row}:</b> {s.id} — <span style={{ color: "#6b7280" }}>{s.reason}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Errors */}
                <div style={{ border: "1px solid #fee2e2", borderRadius: 8, overflow: "hidden" }}>
                  <div style={{ padding: "10px 14px", background: "#fef2f2", cursor: "pointer", display: "flex", justifyContent: "space-between", borderBottom: openCategory === "errors" ? "1px solid #fee2e2" : "none" }}
                    onClick={() => toggle("errors")}>
                    <span style={{ fontSize: 13, color: "#b91c1c", fontWeight: 700 }}>Errors ({results.errors?.length ?? 0})</span>
                    <span style={{ color: "#b91c1c" }}>{openCategory === "errors" ? "▴" : "▾"}</span>
                  </div>
                  {openCategory === "errors" && (
                    <div style={{ padding: "12px", background: "#fff", maxHeight: 200, overflowY: "auto" }}>
                      {!results.errors?.length ? <span style={{ color: "#9ca3af", fontSize: 12 }}>None</span> : results.errors.map((s: any, i: number) => (
                        <div key={i} style={{ padding: "6px 0", fontSize: 12, color: "#b91c1c", borderBottom: i < results.errors.length - 1 ? "1px solid #fee2e2" : "none" }}>
                          <b>Row {s.row}:</b> {s.id || "Unknown"} — <i>{s.error}</i>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Right panel: PDF Preview */}
          {showPreview && (
            <div style={{ flex: 1, background: "#374151", display: "flex", alignItems: "center", justifyContent: "center", position: "relative" }}>
              {!pdfUrl ? (
                <div style={{ color: "white", textAlign: "center", padding: 20 }}>
                  <div className="spinner" style={{ margin: "0 auto 12px" }}></div>
                  <div style={{ fontSize: 12 }}>Preparing secure link...</div>
                </div>
              ) : (
                <iframe
                  src={pdfUrl}
                  style={{ width: "100%", height: "100%", border: "none" }}
                  title="PDF Preview"
                />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
