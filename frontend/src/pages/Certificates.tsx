import { useEffect, useState, useRef } from "react";
import { Certificate, getCertificates, createCertificate, updateCertificate, deleteCertificate, CertificateFilters, uploadCertificates, getCertificateUploadStatus, getCertificateUploadLogs, UploadLog, previewCertificateUpload, deleteCertificateUploadLog, UploadLogFilters, API_BASE_URL } from "../api";
import SmartDateInput from "../components/SmartDateInput";

function formatDate(iso: string): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${d}-${months[parseInt(m, 10) - 1]}-${y}`;
}

const EMPTY_FORM = {
  CertificateID: "", BatchNo: "", CertifiedVolume: "", Feedstock: "",
  Pathway: "", GHGIntensity: "", CountryOfOrigin: "", IssuingBody: "", IssueDate: "", FileLink: "",
};

export default function Certificates() {
  const [rows, setRows] = useState<Certificate[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [activeUploadLog, setActiveUploadLog] = useState<UploadLog | null>(null);
  const [uploadHistory, setUploadHistory] = useState<UploadLog[]>([]);
  const [historyOpen, setHistoryOpen] = useState(true);
  const [polling, setPolling] = useState(false);
  const [uploading, setUploading] = useState(false); // separate from grid loading
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [filters, setFilters] = useState<CertificateFilters>({
    feedstock: "", pathway: "", origin: "", issuing_body: "", issue_date_start: "", issue_date_end: ""
  });

  const [historyPage, setHistoryPage] = useState(1);
  const [historySize, setHistorySize] = useState(10);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyFilters, setHistoryFilters] = useState<UploadLogFilters>({
    date_start: "", date_end: "", status: "", has_errors: false, has_skipped: false, has_successful: false
  });

  // Delete confirmation modal state
  const [deleteTarget, setDeleteTarget] = useState<UploadLog | null>(null);
  const [deleteRecord, setDeleteRecord] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function loadData(silent = false) {
    if (!silent) setLoading(true);
    try {
      const activeFilters = { ...filters, page, size };
      const res = await getCertificates(activeFilters);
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
    } catch (err: any) {
      console.error(err);
    }
  }

  async function handleDeleteUploadLog(log: UploadLog, deleteRec: boolean) {
    setDeleting(true);
    try {
      await deleteCertificateUploadLog(log.id, deleteRec);
      setDeleteTarget(null);
      setDeleteRecord(false);
      // If we were viewing this log, clear it
      if (activeUploadLog?.id === log.id) setActiveUploadLog(null);
      await loadHistoryData();
      if (deleteRec) await loadData();
    } catch (err: any) {
      alert("Delete failed: " + err.message);
    } finally {
      setDeleting(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [page, size]);

  useEffect(() => {
    loadHistoryData();
  }, [historyPage, historySize]);

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setUploading(true);  // show upload banner — grid stays visible
      setError(null);
      setActiveUploadLog(null);

      const res = await uploadCertificates(file);
      setPolling(true);
      pollStatus(res.log_id);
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
          setPolling(false);
          setUploading(false);  // hide banner
          // Refresh grid silently — no loading spinner, grid stays visible
          await loadData(true);
          await loadHistoryData();
        }
      } catch (err) {
        clearInterval(interval);
        setPolling(false);
        setLoading(false);
        setError("Error polling upload status");
      }
    }, 1500);
  }

  function resetForm() {
    setForm(EMPTY_FORM);
    setEditingId(null);
    setFormError(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!form.CertificateID.trim() || !form.BatchNo.trim()) {
      setFormError("Certificate ID and BatchNo are required."); return;
    }
    const vol = Number(form.CertifiedVolume);
    const ghg = Number(form.GHGIntensity);
    if (!Number.isFinite(vol) || vol <= 0) { setFormError("Certified volume must be a positive number."); return; }
    if (!Number.isFinite(ghg) || ghg <= 0) { setFormError("GHG intensity must be a positive number."); return; }
    if (!form.IssueDate) { setFormError("Issue date is required."); return; }

    try {
      setLoading(true);
      const payload: Certificate = {
        CertificateID: form.CertificateID.trim(), BatchNo: form.BatchNo.trim(),
        CertifiedVolume: vol, Feedstock: form.Feedstock.trim(), Pathway: form.Pathway.trim(),
        GHGIntensity: ghg, CountryOfOrigin: form.CountryOfOrigin.trim(),
        IssuingBody: form.IssuingBody.trim(), IssueDate: form.IssueDate, FileLink: form.FileLink || null,
      };
      if (editingId) {
        const saved = await updateCertificate(editingId, payload);
        setRows((prev) => prev.map((c) => (c.CertificateID === editingId ? saved : c)));
      } else {
        const saved = await createCertificate(payload);
        setRows((prev) => [saved, ...prev]);
      }
      resetForm();
      setFormOpen(false);
    } catch (err: any) {
      setFormError(err.message ?? "Failed to save certificate");
    } finally {
      setLoading(false);
    }
  }

  function startEdit(row: Certificate) {
    setFormError(null);
    setEditingId(row.CertificateID);
    setForm({
      CertificateID: row.CertificateID, BatchNo: row.BatchNo,
      CertifiedVolume: String(row.CertifiedVolume), Feedstock: row.Feedstock,
      Pathway: row.Pathway, GHGIntensity: String(row.GHGIntensity),
      CountryOfOrigin: row.CountryOfOrigin, IssuingBody: row.IssuingBody, IssueDate: row.IssueDate,
      FileLink: row.FileLink ?? "",
    });
    setFormOpen(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleDelete(id: string) {
    setFormError(null);
    if (!window.confirm(`Delete certificate "${id}"? This cannot be undone.`)) return;
    try {
      await deleteCertificate(id);
      setRows((prev) => prev.filter((c) => c.CertificateID !== id));
    } catch (err: any) {
      alert(err.message ?? "Failed to delete certificate");
    }
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">🎫 Certificate Register (PoS/PoC)</h1>
          <p className="page-subtitle">Manage your sustainability certificates</p>
        </div>
      </div>

      <input
        type="file"
        accept=".pdf"
        style={{ display: "none" }}
        ref={fileInputRef}
        onChange={handleFileUpload}
      />

      <div className="action-grid">
        <div className="action-card" onClick={() => fileInputRef.current?.click()}>
          <div className="action-icon blue">📄</div>
          <div className="action-content">
            <h3>Upload PoS/PoC Certificate PDFs</h3>
            <p>ISCC, RSB, or other certification body documents — AI will auto-parse.</p>
          </div>
        </div>

        <div className="action-card" onClick={() => { resetForm(); setFormOpen(true); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
          <div className="action-icon green">📝</div>
          <div className="action-content">
            <h3>New Certificate</h3>
            <p>Manually construct a single certificate registry.</p>
          </div>
        </div>
      </div>

      {uploading && (
        <div className="form-card" style={{ marginBottom: 24, padding: "16px 20px", display: "flex", alignItems: "center", gap: 12 }}>
          <div className="spinner" style={{ width: 18, height: 18, border: "2px solid #e5e7eb", borderTopColor: "#2563eb", borderRadius: "50%", animation: "spin 1s linear infinite" }}></div>
          <span style={{ fontSize: 14, fontWeight: 500 }}>
            {activeUploadLog?.status === "PROCESSING" ? "⏳ AI is parsing PDF data... Certificate register will refresh automatically when done." : "Uploading file..."}
          </span>
        </div>
      )}

      {activeUploadLog && activeUploadLog.status !== "PENDING" && activeUploadLog.status !== "PROCESSING" && (
        <UploadFeedback
          log={activeUploadLog}
          onDismiss={() => setActiveUploadLog(null)}
        />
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

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>

      <div className="form-card" style={{ display: formOpen || editingId ? "block" : "none" }}>
        <div
          className="form-heading"
          style={{ display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer", userSelect: "none" }}
          onClick={() => { if (!editingId) setFormOpen(false); }}
        >
          <span>{editingId ? "Edit Certificate" : "New Certificate"}</span>
          {!editingId && (
            <span style={{ fontSize: 18, transition: "transform 0.2s", display: "inline-block", transform: "rotate(180deg)" }}>▴</span>
          )}
        </div>

        {formOpen && (
          <form onSubmit={handleSubmit} className="form-grid">
            <div className="form-field">
              <label>CertificateID <span style={{ color: "#dc2626" }}>*</span>:</label>
              <input placeholder="e.g. ISCC-2024-001" value={form.CertificateID}
                onChange={(e) => setForm((f) => ({ ...f, CertificateID: e.target.value }))}
                disabled={Boolean(editingId)} />
            </div>
            <div className="form-field">
              <label>Batch No. <span style={{ color: "#dc2626" }}>*</span>:</label>
              <input placeholder="e.g. BATCH-001" value={form.BatchNo}
                onChange={(e) => setForm((f) => ({ ...f, BatchNo: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Certified Volume <span style={{ color: "#dc2626" }}>*</span>:</label>
              <input placeholder="e.g. 500.00" value={form.CertifiedVolume}
                onChange={(e) => setForm((f) => ({ ...f, CertifiedVolume: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Feedstock <span style={{ color: "#dc2626" }}>*</span>:</label>
              <input placeholder="e.g. Used Cooking Oil" value={form.Feedstock}
                onChange={(e) => setForm((f) => ({ ...f, Feedstock: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Pathway <span style={{ color: "#dc2626" }}>*</span>:</label>
              <select value={form.Pathway} style={{ color: form.Pathway === "" ? "#9ca3af" : "inherit" }}
                onChange={(e) => setForm((f) => ({ ...f, Pathway: e.target.value }))}>
                <option value="" disabled>Select value</option>
                <option value="HEFA">HEFA</option>
                <option value="FT">FT</option>
                <option value="ATJ">ATJ</option>
              </select>
            </div>
            <div className="form-field">
              <label>GHG Intensity (gCO₂/MJ) <span style={{ color: "#dc2626" }}>*</span>:</label>
              <input placeholder="e.g. 14.52" value={form.GHGIntensity}
                onChange={(e) => setForm((f) => ({ ...f, GHGIntensity: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Country of Origin <span style={{ color: "#dc2626" }}>*</span>:</label>
              <input placeholder="e.g. Netherlands" value={form.CountryOfOrigin}
                onChange={(e) => setForm((f) => ({ ...f, CountryOfOrigin: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Issuing Body <span style={{ color: "#dc2626" }}>*</span>:</label>
              <select value={form.IssuingBody} style={{ color: form.IssuingBody === "" ? "#9ca3af" : "inherit" }}
                onChange={(e) => setForm((f) => ({ ...f, IssuingBody: e.target.value }))}>
                <option value="" disabled>Select value</option>
                <option value="ISCC">ISCC</option>
                <option value="RSB">RSB</option>
              </select>
            </div>
            <div className="form-field">
              <label>Issue Date <span style={{ color: "#dc2626" }}>*</span>:</label>
              <SmartDateInput value={form.IssueDate}
                onChange={(v) => setForm((f) => ({ ...f, IssueDate: v }))} />
            </div>
            <div className="form-field">
              <label>File Link:</label>
              <input type="url" placeholder="Upload File" value={form.FileLink}
                onChange={(e) => setForm((f) => ({ ...f, FileLink: e.target.value }))} />
            </div>
            <div className="form-actions">
              <button className="btn btn-primary" type="submit" disabled={loading}>
                {editingId ? "Update Certificate" : "Save Certificate"}
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => { resetForm(); if (!editingId) setFormOpen(false); }}>
                Reset
              </button>
              {editingId && (
                <button type="button" className="btn btn-secondary" onClick={() => { resetForm(); setFormOpen(false); }}>
                  Cancel
                </button>
              )}
              {formError && <div className="form-error">{formError}</div>}
            </div>
          </form>
        )}
      </div>

      {(historyTotal > 0 || uploadHistory.length > 0 || historyFilters.date_start || historyFilters.date_end || historyFilters.status || historyFilters.has_errors || historyFilters.has_skipped || historyFilters.has_successful) ? (
        <div className="table-card" style={{ marginBottom: 24 }}>
          <div
            className="table-header"
            style={{ cursor: "pointer", userSelect: "none", display: "flex", justifyContent: "space-between", alignItems: "center" }}
            onClick={() => setHistoryOpen(!historyOpen)}
          >
            <div className="table-title">⏳ Recent Uploads</div>
            <span style={{ fontSize: 18, transition: "transform 0.2s", display: "inline-block", transform: historyOpen ? "rotate(0deg)" : "rotate(180deg)" }}>▴</span>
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
                    <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12, cursor: "pointer" }}>
                      <input type="checkbox" checked={historyFilters.has_errors} onChange={e => setHistoryFilters(f => ({ ...f, has_errors: e.target.checked }))} /> Has Errors
                    </label>
                    <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12, cursor: "pointer" }}>
                      <input type="checkbox" checked={historyFilters.has_skipped} onChange={e => setHistoryFilters(f => ({ ...f, has_skipped: e.target.checked }))} /> Has Skipped
                    </label>
                    <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12, cursor: "pointer" }}>
                      <input type="checkbox" checked={historyFilters.has_successful} onChange={e => setHistoryFilters(f => ({ ...f, has_successful: e.target.checked }))} /> Has Success
                    </label>
                  </div>
                  <div style={{ display: "flex", gap: "6px" }}>
                    <button className="btn btn-primary" style={{ padding: "6px 12px" }} onClick={() => { setHistoryPage(1); loadHistoryData(); }}>Filter</button>
                    <button className="btn btn-secondary" style={{ padding: "6px 12px" }} onClick={() => {
                      setHistoryFilters({ date_start: "", date_end: "", status: "", has_errors: false, has_skipped: false, has_successful: false });
                      setHistoryPage(1);
                      setTimeout(() => loadHistoryData(), 0);
                    }}>Reset</button>
                  </div>
                </div>
              </div>

              <table className="data-table" style={{ fontSize: 12 }}>
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>File Name</th>
                    <th>Status</th>
                    <th>Summary</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {uploadHistory.length > 0 ? uploadHistory.map((log) => (
                    <tr key={log.id}>
                      <td>{new Date(log.timestamp).toLocaleString()}</td>
                      <td>{log.filename}</td>
                      <td>
                        <span style={{
                          padding: "2px 6px",
                          borderRadius: 4,
                          fontSize: 10,
                          fontWeight: 600,
                          background: log.status === "COMPLETED" ? "#f0fdf4" : log.status === "FAILED" ? "#fef2f2" : "#fefce8",
                          color: log.status === "COMPLETED" ? "#166534" : log.status === "FAILED" ? "#991b1b" : "#854d0e"
                        }}>
                          {log.status}
                        </span>
                      </td>
                      <td>{log.summary || "-"}</td>
                      <td style={{ display: "flex", gap: 4 }}>
                        <button
                          className="btn btn-secondary"
                          style={{ padding: "2px 6px", fontSize: 10 }}
                          onClick={async () => {
                            try {
                              const fullLog = await getCertificateUploadStatus(log.id);
                              setActiveUploadLog(fullLog);
                            } catch (err) {
                              alert("Failed to fetch upload details.");
                            }
                          }}
                        >
                          View Details
                        </button>
                        <button
                          className="btn btn-secondary"
                          style={{ padding: "2px 6px", fontSize: 10, color: "#b91c1c", borderColor: "#fca5a5" }}
                          onClick={() => { setDeleteTarget(log); setDeleteRecord(false); }}
                        >
                          🗑 Delete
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
                    <select
                      value={historySize}
                      onChange={(e) => { setHistorySize(Number(e.target.value)); setHistoryPage(1); }}
                      style={{ padding: "4px 8px", borderRadius: "4px", border: "1px solid #d1d5db" }}
                    >
                      <option value={5}>5</option>
                      <option value={10}>10</option>
                      <option value={20}>20</option>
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
      ) : null}

      <div className="table-card">
        <div className="table-header">
          <div className="table-title">🎫 Certificate Register (PoS/PoC)</div>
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
                setPage(1);
                setTimeout(() => loadData(), 0);
              }}>Reset</button>
            </div>
          </div>
        </div>
        {loading && <div style={{ padding: "12px 20px", fontSize: 13 }}>Loading…</div>}
        {error && (
          <div style={{ padding: "12px 20px", fontSize: 13, color: "#b91c1c", borderTop: "1px solid #fee2e2", background: "#fef2f2" }}>
            {error}
          </div>
        )}
        {!loading && !error && (
          <table className="data-table">
            <thead>
              <tr>
                <th>Certificate No.</th><th>Batch No.</th><th>Volume</th><th>Feedstock</th>
                <th>Pathway</th><th>GHG (gCO₂/MJ)</th><th>Origin</th>
                <th>Issuing Body</th><th>Issue Date</th><th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.CertificateID}>
                  <td>{c.CertificateID}</td>
                  <td>{c.BatchNo}</td>
                  <td>{Number(c.CertifiedVolume).toFixed(2)}</td>
                  <td>{c.Feedstock}</td>
                  <td>{c.Pathway}</td>
                  <td>{Number(c.GHGIntensity).toFixed(2)}</td>
                  <td>{c.CountryOfOrigin}</td>
                  <td>{c.IssuingBody}</td>
                  <td>{formatDate(c.IssueDate)}</td>
                  <td style={{ display: "flex", gap: 4, justifyContent: "center" }}>
                    <button type="button" className="btn btn-primary"
                      style={{ padding: "4px 8px", fontSize: 11 }} onClick={() => startEdit(c)}>
                      Update
                    </button>
                    <button type="button" className="btn btn-delete"
                      style={{ padding: "4px 8px", fontSize: 11 }} onClick={() => handleDelete(c.CertificateID)}>
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={9} style={{ padding: "14px 20px", fontSize: 13, color: "#6b7280" }}>
                    No certificates yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}

        {!loading && !error && (
          <div style={{ padding: "12px 20px", borderTop: "1px solid #e5e7eb", display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "13px" }}>
            <div style={{ color: "#6b7280" }}>
              Showing {(page - 1) * size + 1} to {Math.min(page * size, totalRows)} of {totalRows} entries
            </div>
            <div style={{ display: "flex", gap: "16px", alignItems: "center" }}>
              <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                <span>Rows per page:</span>
                <select
                  value={size}
                  onChange={(e) => { setSize(Number(e.target.value)); setPage(1); }}
                  style={{ padding: "4px 8px", borderRadius: "4px", border: "1px solid #d1d5db" }}
                >
                  <option value={10}>10</option>
                  <option value={20}>20</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </div>
              <div style={{ display: "flex", gap: "4px" }}>
                <button
                  className="btn btn-secondary"
                  style={{ padding: "4px 8px" }}
                  disabled={page === 1}
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <button
                  className="btn btn-secondary"
                  style={{ padding: "4px 8px" }}
                  disabled={page * size >= totalRows}
                  onClick={() => setPage(p => p + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- Delete Confirmation Modal ----------
function DeleteLogModal({ log, deleteRecord, setDeleteRecord, onConfirm, onCancel, deleting }: {
  log: UploadLog;
  deleteRecord: boolean;
  setDeleteRecord: (v: boolean) => void;
  onConfirm: (deleteRec: boolean) => void;
  onCancel: () => void;
  deleting: boolean;
}) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ background: "white", borderRadius: 10, padding: 28, maxWidth: 440, width: "90%", boxShadow: "0 20px 60px rgba(0,0,0,0.2)" }}>
        <div style={{ fontSize: 18, fontWeight: 700, color: "#1f2937", marginBottom: 8 }}>🗑 Delete Upload Log</div>
        <div style={{ fontSize: 13, color: "#6b7280", marginBottom: 18 }}>
          Are you sure you want to delete the upload log and PDF file for:
          <div style={{ fontWeight: 600, color: "#1f2937", marginTop: 6, padding: "6px 10px", background: "#f3f4f6", borderRadius: 6 }}>{log.filename}</div>
        </div>

        <label style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "12px", background: "#fef2f2", borderRadius: 8, border: "1px solid #fca5a5", marginBottom: 20, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={deleteRecord}
            onChange={e => setDeleteRecord(e.target.checked)}
            style={{ marginTop: 2 }}
          />
          <div>
            <div style={{ fontWeight: 600, color: "#b91c1c", fontSize: 13 }}>Also delete the certificate record from database</div>
            <div style={{ fontSize: 11, color: "#6b7280", marginTop: 2 }}>This will permanently remove the associated certificate entry. This action cannot be undone.</div>
          </div>
        </label>

        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
          <button className="btn btn-secondary" onClick={onCancel} disabled={deleting}>Cancel</button>
          <button
            className="btn btn-primary"
            style={{ background: "#dc2626", borderColor: "#dc2626" }}
            onClick={() => onConfirm(deleteRecord)}
            disabled={deleting}
          >
            {deleting ? "Deleting…" : deleteRecord ? "Delete Log & Record" : "Delete Log Only"}
          </button>
        </div>
      </div>
    </div>
  );
}

function UploadFeedback({ log, onDismiss }: { log: UploadLog; onDismiss: () => void }) {
  const results = log.details;
  const [openCategory, setOpenCategory] = useState<string | null>(
    results?.errors?.length && results.errors.length > 0 ? "errors" :
      (results?.skipped?.length && results.skipped.length > 0 ? "skipped" : "successful")
  );

  const [previewData, setPreviewData] = useState<{ columns: string[], rows: Record<string, any>[] } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const toggle = (cat: string) => setOpenCategory(openCategory === cat ? null : cat);

  const handleDownload = () => {
    window.open(`${API_BASE_URL}/api/v1/certificates/upload-logs/${log.id}/download`, "_blank");
  };

  const loadPreview = async () => {
    if (previewData) {
      setPreviewData(null);
      return;
    }
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      const data = await previewCertificateUpload(log.id);
      setPreviewData(data);
    } catch (err: any) {
      setPreviewError(err.message || "Failed to load preview");
    } finally {
      setPreviewLoading(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onDismiss}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: previewData ? 800 : 500, width: "100%" }}>
        <div className="modal-header">
          <h2 className="modal-title">📤 Upload Results: {log.filename}</h2>
          <div style={{ display: "flex", gap: "8px" }}>
            <button className="btn btn-primary" style={{ padding: "4px 8px", fontSize: 11 }} onClick={handleDownload}>⬇ Download PDF</button>
            <button className="btn btn-secondary" style={{ padding: "4px 8px", fontSize: 11, background: previewData ? "#e5e7eb" : undefined }} onClick={loadPreview}>
              {previewData ? "Hide Details" : "👁 Read PDF"}
            </button>
            <button className="btn btn-secondary" style={{ padding: "4px 8px", fontSize: 11 }} onClick={onDismiss}>✕ Close</button>
          </div>
        </div>
        <div className="modal-body">
          <p style={{ margin: "0 0 16px 0", fontSize: 14, fontWeight: 500 }}>{log.summary}</p>

          {results && (
            <>
              {/* Successful */}
              <div style={{ border: "1px solid #e5e7eb", borderRadius: 6, marginBottom: 8 }}>
                <div
                  style={{ padding: "8px 12px", background: "#f0fdf4", cursor: "pointer", display: "flex", justifyContent: "space-between" }}
                  onClick={() => toggle("successful")}
                >
                  <span style={{ fontSize: 13, color: "#166534", fontWeight: 600 }}>✅ Successful ({results.successful?.length ?? 0})</span>
                  <span>{openCategory === "successful" ? "▴" : "▾"}</span>
                </div>
                {openCategory === "successful" && (
                  <div style={{ padding: "12px", fontSize: 12, maxHeight: 350, overflowY: "auto", borderTop: "1px solid #e5e7eb" }}>
                    {!results.successful?.length ? "None" : results.successful.map((s: any, i: number) => (
                      <div key={i} style={{ padding: "8px", marginBottom: "8px", background: "#ffffff", border: "1px solid #e5e7eb", borderRadius: "6px" }}>
                        <div style={{ fontWeight: 600, color: "#1f2937", marginBottom: "8px" }}>ID: {s.id}</div>
                        {s.extracted_data ? (
                          <table className="data-table" style={{ fontSize: 11, background: "#f9fafb" }}>
                            <tbody>
                              {Object.entries(s.extracted_data).map(([key, val], idx) => {
                                if (key === "Raw_Text_Preview") return null;
                                return (
                                  <tr key={idx}>
                                    <td style={{ fontWeight: 600, width: "35%", color: "#4b5563", padding: "4px 8px" }}>{key.replace(/_/g, " ")}</td>
                                    <td style={{ padding: "4px 8px" }}>{String(val)}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        ) : (
                          <div style={{ color: "#6b7280" }}>No JSON details extracted.</div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Skipped */}
              <div style={{ border: "1px solid #e5e7eb", borderRadius: 6, marginBottom: 8 }}>
                <div
                  style={{ padding: "8px 12px", background: "#fefce8", cursor: "pointer", display: "flex", justifyContent: "space-between" }}
                  onClick={() => toggle("skipped")}
                >
                  <span style={{ fontSize: 13, color: "#854d0e", fontWeight: 600 }}>⚠️ Skipped ({results.skipped?.length ?? 0})</span>
                  <span>{openCategory === "skipped" ? "▴" : "▾"}</span>
                </div>
                {openCategory === "skipped" && (
                  <div style={{ padding: "8px 12px", fontSize: 12, maxHeight: 150, overflowY: "auto", borderTop: "1px solid #e5e7eb" }}>
                    {!results.skipped?.length ? "None" : results.skipped.map((s: any, i: number) => (
                      <div key={i} style={{ padding: "2px 0" }}>Row {s.row}: {s.id} - <span style={{ color: "#71717a" }}>{s.reason}</span></div>
                    ))}
                  </div>
                )}
              </div>

              {/* Errors */}
              <div style={{ border: "1px solid #fee2e2", borderRadius: 6 }}>
                <div
                  style={{ padding: "8px 12px", background: "#fef2f2", cursor: "pointer", display: "flex", justifyContent: "space-between" }}
                  onClick={() => toggle("errors")}
                >
                  <span style={{ fontSize: 13, color: "#991b1b", fontWeight: 600 }}>❌ Errors ({results.errors?.length ?? 0})</span>
                  <span>{openCategory === "errors" ? "▴" : "▾"}</span>
                </div>
                {openCategory === "errors" && (
                  <div style={{ padding: "8px 12px", fontSize: 12, maxHeight: 150, overflowY: "auto", borderTop: "1px solid #fee2e2" }}>
                    {!results.errors?.length ? "None" : results.errors.map((s: any, i: number) => (
                      <div key={i} style={{ padding: "2px 0", color: "#b91c1c" }}>Row {s.row}: {s.id || "Unknown"} - <b>{s.error}</b></div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {previewLoading && <div style={{ marginTop: 16, fontSize: 13, color: "#6b7280" }}>Loading preview...</div>}
          {previewError && <div style={{ marginTop: 16, fontSize: 13, color: "#b91c1c" }}>{previewError}</div>}

          {previewData && (
            <div style={{ marginTop: 16, borderTop: "1px solid #e5e7eb", paddingTop: 16 }}>
              <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Extracted Text</h3>
              <div style={{ overflowX: "auto", border: "1px solid #e5e7eb", borderRadius: 6, maxHeight: 300, overflowY: "auto", padding: 12, background: "#f9fafb" }}>
                <pre style={{ margin: 0, fontSize: 11, color: "#374151", whiteSpace: "pre-wrap" }}>
                  {previewData.rows.map(r => r["Text Content"]).join("\n")}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
