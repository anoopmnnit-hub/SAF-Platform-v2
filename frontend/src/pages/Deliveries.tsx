import { useEffect, useState, useRef } from "react";
import { Delivery, getDeliveries, createDelivery, updateDelivery, deleteDelivery, DeliveryFilters, uploadDeliveries, getDeliveryUploadStatus, getDeliveryUploadLogs, UploadLog, UploadResult, API_BASE_URL, previewDeliveryUpload, UploadLogFilters } from "../api";
import SmartDateInput from "../components/SmartDateInput";

// Helper: format YYYY-MM-DD → dd-mmm-yyyy for display
function formatDate(iso: string): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${d}-${months[parseInt(m, 10) - 1]}-${y}`;
}

const EMPTY_FORM = {
  DeliveryID: "", DeliveryDate: "", Supplier: "", BatchNo: "",
  Volume: "", Unit: "", Location: "",
  FeedstockReported: "", PathwayReported: "", FileLink: "",
};

export default function Deliveries() {
  const [rows, setRows] = useState<Delivery[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [activeUploadLog, setActiveUploadLog] = useState<UploadLog | null>(null);
  const [uploadHistory, setUploadHistory] = useState<UploadLog[]>([]);
  const [historyOpen, setHistoryOpen] = useState(true);
  const [polling, setPolling] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [filters, setFilters] = useState<DeliveryFilters>({
    supplier: "", unit: "", location: "", date_start: "", date_end: ""
  });

  const [historyPage, setHistoryPage] = useState(1);
  const [historySize, setHistorySize] = useState(10);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyFilters, setHistoryFilters] = useState<UploadLogFilters>({
    date_start: "", date_end: "", status: "", has_errors: false, has_skipped: false, has_successful: false
  });

  async function loadDeliveriesData() {
    setLoading(true);
    try {
      const activeFilters = { ...filters, page, size };
      const res = await getDeliveries(activeFilters);
      setRows(res.items);
      setTotalRows(res.total);
    } catch (err: any) {
      setError(err.message ?? "Failed to load deliveries");
    } finally {
      setLoading(false);
    }
  }

  async function loadHistoryData() {
    try {
      const logs = await getDeliveryUploadLogs({ ...historyFilters, page: historyPage, size: historySize });
      setUploadHistory(logs.items);
      setHistoryTotal(logs.total);
    } catch (err: any) {
      console.error(err);
    }
  }

  useEffect(() => {
    loadDeliveriesData();
  }, [page, size]);

  useEffect(() => {
    loadHistoryData();
  }, [historyPage, historySize]);

  function resetForm() {
    setForm(EMPTY_FORM);
    setEditingId(null);
    setFormError(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!form.DeliveryID.trim() || !form.Supplier.trim() || !form.BatchNo.trim()) {
      setFormError("Delivery ID, Supplier, and BatchNo are required.");
      return;
    }
    if (!form.DeliveryDate) { setFormError("Delivery date is required."); return; }
    const vol = Number(form.Volume);
    if (!Number.isFinite(vol) || vol <= 0) { setFormError("Volume must be a positive number."); return; }

    try {
      setLoading(true);
      const payload: Delivery = {
        DeliveryID: form.DeliveryID.trim(),
        DeliveryDate: form.DeliveryDate,
        Supplier: form.Supplier.trim(),
        BatchNo: form.BatchNo.trim(),
        Volume: vol,
        Unit: form.Unit || "MT",
        Location: form.Location || null,
        FeedstockReported: form.FeedstockReported || null,
        PathwayReported: form.PathwayReported || null,
        FileLink: form.FileLink || null,
      };
      if (editingId) {
        const saved = await updateDelivery(editingId, payload);
        setRows((prev) => prev.map((d) => (d.DeliveryID === editingId ? saved : d)));
      } else {
        const saved = await createDelivery(payload);
        setRows((prev) => [saved, ...prev]);
      }
      resetForm();
      setFormOpen(false);
    } catch (err: any) {
      setFormError(err.message ?? "Failed to save delivery");
    } finally {
      setLoading(false);
    }
  }

  function startEdit(row: Delivery) {
    setFormError(null);
    setEditingId(row.DeliveryID);
    setForm({
      DeliveryID: row.DeliveryID, DeliveryDate: row.DeliveryDate,
      Supplier: row.Supplier, BatchNo: row.BatchNo,
      Volume: String(row.Volume), Unit: row.Unit, Location: row.Location ?? "",
      FeedstockReported: row.FeedstockReported ?? "", PathwayReported: row.PathwayReported ?? "",
      FileLink: row.FileLink ?? "",
    });
    setFormOpen(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleDelete(id: string) {
    setFormError(null);
    if (!window.confirm(`Delete delivery "${id}"? This cannot be undone.`)) return;
    try {
      await deleteDelivery(id);
      setRows((prev) => prev.filter((d) => d.DeliveryID !== id));
    } catch (err: any) {
      alert(err.message ?? "Failed to delete delivery");
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setLoading(true);
      setError(null);
      setActiveUploadLog(null);

      const res = await uploadDeliveries(file);

      setPolling(true);
      pollStatus(res.log_id);

    } catch (err: any) {
      setError(err.message ?? "Failed to upload file");
      setLoading(false);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function pollStatus(logId: number) {
    if (!logId) return;
    const interval = setInterval(async () => {
      try {
        const log = await getDeliveryUploadStatus(logId);
        setActiveUploadLog(log);

        if (log.status === "COMPLETED" || log.status === "FAILED") {
          clearInterval(interval);
          setPolling(false);
          setLoading(false);
          await loadDeliveriesData();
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

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">SAF Deliveries</h1>
          <p className="page-subtitle">Manage your supply drop-offs and bulk imports</p>
        </div>
      </div>

      <input
        type="file"
        accept=".csv, .xls, .xlsx"
        style={{ display: "none" }}
        ref={fileInputRef}
        onChange={handleFileUpload}
      />

      <div className="action-grid">
        <div className="action-card" onClick={() => fileInputRef.current?.click()}>
          <div className="action-icon blue">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
          </div>
          <div className="action-content">
            <h3>Upload Delivery Records</h3>
            <p>Upload SAP export, CSV, or supplier PDF delivery notes.</p>
          </div>
        </div>

        <div className="action-card" onClick={() => { resetForm(); setFormOpen(true); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
          <div className="action-icon green">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
          </div>
          <div className="action-content">
            <h3>New Delivery</h3>
            <p>Manually create a single delivery record.</p>
          </div>
        </div>
      </div>

      {polling && (
        <div className="form-card" style={{ marginBottom: 24, padding: "16px 20px", display: "flex", alignItems: "center", gap: 12 }}>
          <div className="spinner" style={{ width: 18, height: 18, border: "2px solid #e5e7eb", borderTopColor: "#2563eb", borderRadius: "50%", animation: "spin 1s linear infinite" }}></div>
          <span style={{ fontSize: 14, fontWeight: 500 }}>
            {activeUploadLog?.status === "PROCESSING" ? "Processing records..." : "Uploading file..."}
          </span>
        </div>
      )}

      {activeUploadLog && activeUploadLog.status !== "PENDING" && activeUploadLog.status !== "PROCESSING" && (
        <UploadFeedback
          log={activeUploadLog}
          onDismiss={() => setActiveUploadLog(null)}
        />
      )}

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>

      {formOpen && (
        <div className="modal-overlay" onClick={() => { if (!editingId) { resetForm(); setFormOpen(false); } }}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 700, width: "100%", maxHeight: "90vh", display: "flex", flexDirection: "column" }}>
            <div className="modal-header" style={{ flexShrink: 0 }}>
              <h2 className="modal-title font-medium">{editingId ? "Edit Delivery" : "New Delivery"}</h2>
              <button className="btn btn-secondary" style={{ padding: "4px 10px", fontSize: 12 }} onClick={() => { resetForm(); setFormOpen(false); }}>✕ Close</button>
            </div>
            <div className="modal-body" style={{ overflowY: "auto", flex: 1, padding: "20px" }}>
              <form onSubmit={handleSubmit} className="form-grid">
                <div className="form-field">
                  <label>Delivery ID <span style={{ color: "#dc2626" }}>*</span>:</label>
                  <input placeholder="e.g. DEL-2024-001" value={form.DeliveryID}
                    onChange={(e) => setForm((f) => ({ ...f, DeliveryID: e.target.value }))}
                    disabled={Boolean(editingId)} />
                </div>
                <div className="form-field">
                  <label>Delivery Date <span style={{ color: "#dc2626" }}>*</span>:</label>
                  <SmartDateInput value={form.DeliveryDate}
                    onChange={(v) => setForm((f) => ({ ...f, DeliveryDate: v }))} />
                </div>
                <div className="form-field">
                  <label>Supplier <span style={{ color: "#dc2626" }}>*</span>:</label>
                  <input placeholder="e.g. Neste OYJ" value={form.Supplier}
                    onChange={(e) => setForm((f) => ({ ...f, Supplier: e.target.value }))} />
                </div>
                <div className="form-field">
                  <label>Batch No. <span style={{ color: "#dc2626" }}>*</span>:</label>
                  <input placeholder="e.g. BATCH-001" value={form.BatchNo}
                    onChange={(e) => setForm((f) => ({ ...f, BatchNo: e.target.value }))} />
                </div>
                <div className="form-field">
                  <label>Volume <span style={{ color: "#dc2626" }}>*</span>:</label>
                  <input placeholder="e.g. 500.00" value={form.Volume}
                    onChange={(e) => setForm((f) => ({ ...f, Volume: e.target.value }))} />
                </div>
                <div className="form-field">
                  <label>Unit <span style={{ color: "#dc2626" }}>*</span>:</label>
                  <select value={form.Unit} style={{ color: form.Unit === "" ? "#9ca3af" : "inherit" }}
                    onChange={(e) => setForm((f) => ({ ...f, Unit: e.target.value }))}>
                    <option value="" disabled>Select value</option>
                    <option value="MT">MT</option>
                    <option value="L">L</option>
                    <option value="MJ">MJ</option>
                  </select>
                </div>
                <div className="form-field">
                  <label>Location:</label>
                  <input placeholder="e.g. Amsterdam Airport" value={form.Location}
                    onChange={(e) => setForm((f) => ({ ...f, Location: e.target.value }))} />
                </div>
                <div className="form-field">
                  <label>Feedstock Reported (Optional):</label>
                  <input type="text" placeholder="e.g. Used Cooking Oil" value={form.FeedstockReported}
                    onChange={(e) => setForm((f) => ({ ...f, FeedstockReported: e.target.value }))} />
                </div>
                <div className="form-field">
                  <label>Pathway Reported (Optional):</label>
                  <input type="text" placeholder="e.g. HEFA" value={form.PathwayReported}
                    onChange={(e) => setForm((f) => ({ ...f, PathwayReported: e.target.value }))} />
                </div>
                <div className="form-field">
                  <label>FileLink:</label>
                  <input type="url" placeholder="Upload File" value={form.FileLink}
                    onChange={(e) => setForm((f) => ({ ...f, FileLink: e.target.value }))} />
                </div>
                <div className="form-actions" style={{ gridColumn: "1 / -1", marginTop: "12px" }}>
                  <button className="btn btn-primary" type="submit" disabled={loading}>
                    {editingId ? "Update Delivery" : "Save Delivery"}
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => { resetForm(); if (!editingId) setFormOpen(false); }}>
                    Reset
                  </button>
                  {formError && <div className="form-error">{formError}</div>}
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {(historyTotal > 0 || uploadHistory.length > 0 || historyFilters.date_start || historyFilters.date_end || historyFilters.status || historyFilters.has_errors || historyFilters.has_skipped || historyFilters.has_successful) ? (
        <div className="table-card" style={{ marginBottom: 24 }}>
          <div
            className="table-header"
            style={{ cursor: "pointer", userSelect: "none", display: "flex", justifyContent: "space-between", alignItems: "center" }}
            onClick={() => setHistoryOpen(!historyOpen)}
          >
            <div className="table-title">Recent Uploads</div>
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
                      <td>
                        <button
                          className="btn btn-secondary"
                          style={{ padding: "2px 6px", fontSize: 10 }}
                          onClick={async () => {
                            try {
                              const fullLog = await getDeliveryUploadStatus(log.id);
                              setActiveUploadLog(fullLog);
                            } catch (err) {
                              alert("Failed to fetch upload details.");
                            }
                          }}
                        >
                          View Details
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
          <div className="table-title">SAF Deliveries</div>
        </div>

        <div style={{ padding: "12px 20px", background: "#f9fafb", borderBottom: "1px solid #e5e7eb" }}>
          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "flex-end" }}>
            <div className="form-field" style={{ flex: 1, minWidth: "120px" }}>
              <label>Supplier</label>
              <input value={filters.supplier || ""} onChange={e => setFilters(f => ({ ...f, supplier: e.target.value }))} placeholder="Search supplier..." />
            </div>
            <div className="form-field" style={{ flex: 1, minWidth: "100px" }}>
              <label>Unit</label>
              <select value={filters.unit || ""} onChange={e => setFilters(f => ({ ...f, unit: e.target.value }))}>
                <option value="">All</option>
                <option value="MT">MT</option>
                <option value="L">L</option>
                <option value="MJ">MJ</option>
              </select>
            </div>
            <div className="form-field" style={{ flex: 1, minWidth: "120px" }}>
              <label>Location</label>
              <input value={filters.location || ""} onChange={e => setFilters(f => ({ ...f, location: e.target.value }))} placeholder="Search location..." />
            </div>
            <div className="form-field" style={{ width: "130px" }}>
              <label>Date (From)</label>
              <input type="date" value={filters.date_start || ""} onChange={e => setFilters(f => ({ ...f, date_start: e.target.value }))} />
            </div>
            <div className="form-field" style={{ width: "130px" }}>
              <label>Date (To)</label>
              <input type="date" value={filters.date_end || ""} onChange={e => setFilters(f => ({ ...f, date_end: e.target.value }))} />
            </div>
            <div style={{ display: "flex", gap: "6px" }}>
              <button className="btn btn-primary" style={{ padding: "6px 12px" }} onClick={() => { setPage(1); loadDeliveriesData(); }}>Filter</button>
              <button className="btn btn-secondary" style={{ padding: "6px 12px" }} onClick={() => {
                setFilters({ supplier: "", unit: "", location: "", date_start: "", date_end: "" });
                setPage(1);
                setTimeout(() => loadDeliveriesData(), 0);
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
                <th>Delivery ID</th><th>Date</th><th>Supplier</th><th>Batch No.</th>
                <th>Volume</th><th>Unit</th><th>Location</th><th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.DeliveryID}>
                  <td>{d.DeliveryID}</td>
                  <td>{formatDate(d.DeliveryDate)}</td>
                  <td>{d.Supplier}</td>
                  <td>{d.BatchNo}</td>
                  <td>{Number(d.Volume).toFixed(2)}</td>
                  <td>{d.Unit}</td>
                  <td>{d.Location ?? "-"}</td>
                  <td style={{ display: "flex", gap: 4, justifyContent: "center" }}>
                    <button type="button" className="btn btn-primary"
                      style={{ padding: "4px 8px", fontSize: 11 }} onClick={() => startEdit(d)}>
                      Update
                    </button>
                    <button type="button" className="btn btn-delete"
                      style={{ padding: "4px 8px", fontSize: 11 }} onClick={() => handleDelete(d.DeliveryID)}>
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ padding: "14px 20px", fontSize: 13, color: "#6b7280" }}>
                    No deliveries yet.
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
    window.open(`${API_BASE_URL}/api/v1/deliveries/upload-logs/${log.id}/download`, "_blank");
  };

  const loadPreview = async () => {
    if (previewData) {
      setPreviewData(null);
      return;
    }
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      const data = await previewDeliveryUpload(log.id);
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
          <h2 className="modal-title font-medium">Upload Results: {log.filename}</h2>
          <div style={{ display: "flex", gap: "8px" }}>
            <button className="btn btn-primary" style={{ padding: "4px 8px", fontSize: 11 }} onClick={handleDownload}>⬇ Download File</button>
            <button className="btn btn-secondary" style={{ padding: "4px 8px", fontSize: 11, background: previewData ? "#e5e7eb" : undefined }} onClick={loadPreview}>
              {previewData ? "Hide Preview" : "Preview Data"}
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
                  <span style={{ fontSize: 13, color: "#166534", fontWeight: 600 }}>Successful ({results.successful?.length ?? 0})</span>
                  <span>{openCategory === "successful" ? "▴" : "▾"}</span>
                </div>
                {openCategory === "successful" && (
                  <div style={{ padding: "8px 12px", fontSize: 12, maxHeight: 150, overflowY: "auto", borderTop: "1px solid #e5e7eb" }}>
                    {!results.successful?.length ? "None" : results.successful.map((s: any, i: number) => (
                      <div key={i} style={{ padding: "2px 0" }}>Row {s.row}: {s.id}</div>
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
                  <span style={{ fontSize: 13, color: "#854d0e", fontWeight: 600 }}>Skipped ({results.skipped?.length ?? 0})</span>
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
                  <span style={{ fontSize: 13, color: "#991b1b", fontWeight: 600 }}>Errors ({results.errors?.length ?? 0})</span>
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
              <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>File Preview (First 50 rows)</h3>
              <div style={{ overflowX: "auto", border: "1px solid #e5e7eb", borderRadius: 6, maxHeight: 300, overflowY: "auto" }}>
                <table className="data-table" style={{ fontSize: 11, whiteSpace: "nowrap", margin: 0 }}>
                  <thead style={{ position: "sticky", top: 0, background: "#f9fafb", zIndex: 1 }}>
                    <tr>
                      {previewData.columns.map((c, i) => <th key={i} style={{ padding: "6px 10px" }}>{c}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {previewData.rows.map((r, i) => (
                      <tr key={i}>
                        {previewData.columns.map((c, j) => <td key={j} style={{ padding: "4px 10px" }}>{String(r[c] ?? "")}</td>)}
                      </tr>
                    ))}
                    {previewData.rows.length === 0 && (
                      <tr><td colSpan={previewData.columns.length} style={{ padding: "8px 10px", textAlign: "center", color: "#6b7280" }}>No data found in file</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
