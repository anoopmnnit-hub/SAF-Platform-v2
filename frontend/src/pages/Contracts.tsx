import { useEffect, useState, useRef } from "react";
import { Contract, getContracts, createContract, updateContract, deleteContract, uploadContracts, UploadResult, getUploadStatus, getUploadLogs, UploadLog, ContractFilters, API_BASE_URL, previewContractUpload, UploadLogFilters } from "../api";
import SmartDateInput from "../components/SmartDateInput";

function formatDate(iso: string): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${d}-${months[parseInt(m, 10) - 1]}-${y}`;
}

const EMPTY_FORM = {
  ContractID: "", Supplier: "", TotalVolume: "", VolumeUnit: "",
  Feedstock: "", ProductionPathway: "", REDCategory: "", StartDate: "", EndDate: "",
};

export default function Contracts() {
  const [rows, setRows] = useState<Contract[]>([]);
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
  const [filters, setFilters] = useState<ContractFilters>({
    supplier: "", volume_unit: "", feedstock: "",
    production_pathway: "", status: "", valid_until_start: "", valid_until_end: ""
  });

  const [historyPage, setHistoryPage] = useState(1);
  const [historySize, setHistorySize] = useState(10);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyFilters, setHistoryFilters] = useState<UploadLogFilters>({
    date_start: "", date_end: "", status: "", has_errors: false, has_skipped: false, has_successful: false
  });

  async function loadContractsData() {
    setLoading(true);
    try {
      const activeFilters = { ...filters, page, size };
      const contractsData = await getContracts(activeFilters);
      setRows(contractsData.items);
      setTotalRows(contractsData.total);
    } catch (err: any) {
      setError(err.message ?? "Failed to load contracts data");
    } finally {
      setLoading(false);
    }
  }

  async function loadHistoryData() {
    try {
      const logs = await getUploadLogs({ ...historyFilters, page: historyPage, size: historySize });
      setUploadHistory(logs.items);
      setHistoryTotal(logs.total);
    } catch (err: any) {
      console.error(err);
    }
  }

  useEffect(() => {
    loadContractsData();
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
    if (!form.ContractID.trim() || !form.Supplier.trim()) {
      setFormError("Contract ID and Supplier are required."); return;
    }
    const vol = Number(form.TotalVolume);
    if (!Number.isFinite(vol) || vol <= 0) { setFormError("Total volume must be a positive number."); return; }
    if (!form.StartDate || !form.EndDate) { setFormError("Start and end dates are required."); return; }
    if (new Date(form.EndDate) < new Date(form.StartDate)) { setFormError("End date must be after start date."); return; }

    try {
      setLoading(true);
      const payload: Contract = {
        ContractID: form.ContractID.trim(), Supplier: form.Supplier.trim(),
        TotalVolume: vol, VolumeUnit: form.VolumeUnit || "MT",
        Feedstock: form.Feedstock.trim(), ProductionPathway: form.ProductionPathway.trim(),
        REDCategory: form.REDCategory.trim(), StartDate: form.StartDate, EndDate: form.EndDate,
        remaining_volume: vol, is_expired: false,
      };
      if (editingId) {
        const saved = await updateContract(editingId, payload);
        setRows((prev: Contract[]) => prev.map((c: Contract) => (c.ContractID === editingId ? saved : c)));
      } else {
        const saved = await createContract(payload);
        setRows((prev: Contract[]) => [saved, ...prev]);
      }
      resetForm();
      setFormOpen(false);
    } catch (err: any) {
      setFormError(err.message ?? "Failed to save contract");
    } finally {
      setLoading(false);
    }
  }

  function startEdit(row: Contract) {
    setFormError(null);
    setEditingId(row.ContractID);
    setForm({
      ContractID: row.ContractID, Supplier: row.Supplier, TotalVolume: String(row.TotalVolume),
      VolumeUnit: row.VolumeUnit, Feedstock: row.Feedstock, ProductionPathway: row.ProductionPathway,
      REDCategory: row.REDCategory, StartDate: row.StartDate, EndDate: row.EndDate,
    });
    setFormOpen(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleDelete(id: string) {
    setFormError(null);
    if (!window.confirm(`Delete contract "${id}"? This cannot be undone.`)) return;
    try {
      await deleteContract(id);
      setRows((prev: Contract[]) => prev.filter((c: Contract) => c.ContractID !== id));
    } catch (err: any) {
      alert(err.message ?? "Failed to delete contract");
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setLoading(true);
      setError(null);
      setActiveUploadLog(null);

      const res = await uploadContracts(file);

      // Start polling
      setPolling(true);
      pollStatus(res.log_id);

    } catch (err: any) {
      setError(err.message ?? "Failed to upload file");
      setLoading(false);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = ""; // reset input
    }
  }

  async function pollStatus(logId: number) {
    if (!logId) {
      console.error("pollStatus called without logId");
      return;
    }
    const interval = setInterval(async () => {
      try {
        const log = await getUploadStatus(logId);
        setActiveUploadLog(log);

        if (log.status === "COMPLETED" || log.status === "FAILED") {
          clearInterval(interval);
          setPolling(false);
          setLoading(false);
          await loadContractsData(); // refresh table
          await loadHistoryData(); // refresh history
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
          <h1 className="page-title">Purchase Contracts</h1>
          <p className="page-subtitle">Manage your supply agreements and mass-upload records</p>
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
          <div className="action-icon blue">📤</div>
          <div className="action-content">
            <h3>Upload Contracts</h3>
            <p>Upload a CSV or Excel file to bulk-import purchase agreements.</p>
          </div>
        </div>

        <div className="action-card" onClick={() => { resetForm(); setFormOpen(true); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
          <div className="action-icon green">✨</div>
          <div className="action-content">
            <h3>New Contract</h3>
            <p>Manually create a single purchase contract record.</p>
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
              <h2 className="modal-title">{editingId ? "Edit Contract" : "New Contract Setup"}</h2>
              <button className="btn btn-secondary" style={{ padding: "4px 10px", fontSize: 12 }} onClick={() => { resetForm(); setFormOpen(false); }}>✕ Close</button>
            </div>
            <div className="modal-body" style={{ overflowY: "auto", flex: 1, padding: "20px" }}>
              <form onSubmit={handleSubmit} className="form-grid">
                <div className="form-field">
                  <label>Contract ID <span style={{ color: "#dc2626" }}>*</span>:</label>
                  <input placeholder="e.g. CON-2024-001" value={form.ContractID}
                    onChange={(e) => setForm((f: any) => ({ ...f, ContractID: e.target.value }))}
                    disabled={Boolean(editingId)} />
                </div>
                <div className="form-field">
                  <label>Supplier <span style={{ color: "#dc2626" }}>*</span>:</label>
                  <input placeholder="e.g. Neste OYJ" value={form.Supplier}
                    onChange={(e) => setForm((f: any) => ({ ...f, Supplier: e.target.value }))} />
                </div>
                <div className="form-field">
                  <label>Total Volume <span style={{ color: "#dc2626" }}>*</span>:</label>
                  <input placeholder="e.g. 1000.00" value={form.TotalVolume}
                    onChange={(e) => setForm((f: any) => ({ ...f, TotalVolume: e.target.value }))} />
                </div>
                <div className="form-field">
                  <label>Volume Unit <span style={{ color: "#dc2626" }}>*</span>:</label>
                  <select value={form.VolumeUnit} style={{ color: form.VolumeUnit === "" ? "#9ca3af" : "inherit" }}
                    onChange={(e) => setForm((f: any) => ({ ...f, VolumeUnit: e.target.value }))}>
                    <option value="" disabled>Select value</option>
                    <option value="MT">MT</option>
                    <option value="L">L</option>
                    <option value="MJ">MJ</option>
                  </select>
                </div>
                <div className="form-field">
                  <label>Feedstock <span style={{ color: "#dc2626" }}>*</span>:</label>
                  <input placeholder="e.g. Used Cooking Oil" value={form.Feedstock}
                    onChange={(e) => setForm((f: any) => ({ ...f, Feedstock: e.target.value }))} />
                </div>
                <div className="form-field">
                  <label>Production Pathway <span style={{ color: "#dc2626" }}>*</span>:</label>
                  <select value={form.ProductionPathway} style={{ color: form.ProductionPathway === "" ? "#9ca3af" : "inherit" }}
                    onChange={(e) => setForm((f: any) => ({ ...f, ProductionPathway: e.target.value }))}>
                    <option value="" disabled>Select value</option>
                    <option value="HEFA">HEFA</option>
                    <option value="FT">FT</option>
                    <option value="ATJ">ATJ</option>
                  </select>
                </div>
                <div className="form-field">
                  <label>RED Category <span style={{ color: "#dc2626" }}>*</span>:</label>
                  <select value={form.REDCategory} style={{ color: form.REDCategory === "" ? "#9ca3af" : "inherit" }}
                    onChange={(e) => setForm((f: any) => ({ ...f, REDCategory: e.target.value }))}>
                    <option value="" disabled>Select value</option>
                    <option value="Annexure IX A">Annexure IX A</option>
                    <option value="Annexure IX B">Annexure IX B</option>
                  </select>
                </div>
                <div className="form-field" style={{ gridColumn: "1 / -1" }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
                    <div>
                      <label style={{ display: "block", marginBottom: "6px", fontSize: "12px", fontWeight: "600", color: "#4b5563" }}>
                        Start Date <span style={{ color: "#dc2626" }}>*</span>:
                      </label>
                      <SmartDateInput value={form.StartDate} onChange={(v) => setForm((f: any) => ({ ...f, StartDate: v }))} />
                    </div>
                    <div>
                      <label style={{ display: "block", marginBottom: "6px", fontSize: "12px", fontWeight: "600", color: "#4b5563" }}>
                        End Date <span style={{ color: "#dc2626" }}>*</span>:
                      </label>
                      <SmartDateInput value={form.EndDate} onChange={(v) => setForm((f: any) => ({ ...f, EndDate: v }))} />
                    </div>
                  </div>
                </div>
                <div className="form-actions" style={{ gridColumn: "1 / -1", marginTop: "12px" }}>
                  <button className="btn btn-primary" type="submit" disabled={loading}>
                    {editingId ? "Update Contract" : "Save Contract"}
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
                      <td>
                        <button
                          className="btn btn-secondary"
                          style={{ padding: "2px 6px", fontSize: 10 }}
                          onClick={async () => {
                            try {
                              const fullLog = await getUploadStatus(log.id);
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
          <div className="table-title">📋 Active Purchase Contracts</div>
        </div>

        <div style={{ padding: "12px 20px", background: "#f9fafb", borderBottom: "1px solid #e5e7eb" }}>
          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "flex-end" }}>
            <div className="form-field" style={{ flex: 1, minWidth: "120px" }}>
              <label>Supplier</label>
              <input value={filters.supplier || ""} onChange={e => setFilters(f => ({ ...f, supplier: e.target.value }))} placeholder="Search supplier..." />
            </div>
            <div className="form-field" style={{ flex: 1, minWidth: "100px" }}>
              <label>Unit</label>
              <select value={filters.volume_unit || ""} onChange={e => setFilters(f => ({ ...f, volume_unit: e.target.value }))}>
                <option value="">All</option>
                <option value="MT">MT</option>
                <option value="L">L</option>
                <option value="MJ">MJ</option>
              </select>
            </div>
            <div className="form-field" style={{ flex: 1, minWidth: "120px" }}>
              <label>Feedstock</label>
              <input value={filters.feedstock || ""} onChange={e => setFilters(f => ({ ...f, feedstock: e.target.value }))} placeholder="Search..." />
            </div>
            <div className="form-field" style={{ flex: 1, minWidth: "100px" }}>
              <label>Pathway</label>
              <select value={filters.production_pathway || ""} onChange={e => setFilters(f => ({ ...f, production_pathway: e.target.value }))}>
                <option value="">All</option>
                <option value="HEFA">HEFA</option>
                <option value="FT">FT</option>
                <option value="ATJ">ATJ</option>
              </select>
            </div>
            <div className="form-field" style={{ flex: 1, minWidth: "100px" }}>
              <label>Status</label>
              <select value={filters.status || ""} onChange={e => setFilters(f => ({ ...f, status: e.target.value }))}>
                <option value="">All</option>
                <option value="Active">Active</option>
                <option value="Expired">Expired</option>
              </select>
            </div>
            <div className="form-field" style={{ width: "130px" }}>
              <label>Valid Until (From)</label>
              <input type="date" value={filters.valid_until_start || ""} onChange={e => setFilters(f => ({ ...f, valid_until_start: e.target.value }))} />
            </div>
            <div className="form-field" style={{ width: "130px" }}>
              <label>Valid Until (To)</label>
              <input type="date" value={filters.valid_until_end || ""} onChange={e => setFilters(f => ({ ...f, valid_until_end: e.target.value }))} />
            </div>
            <div style={{ display: "flex", gap: "6px" }}>
              <button className="btn btn-primary" style={{ padding: "6px 12px" }} onClick={() => { setPage(1); loadContractsData(); }}>Filter</button>
              <button className="btn btn-secondary" style={{ padding: "6px 12px" }} onClick={() => {
                setFilters({ supplier: "", volume_unit: "", feedstock: "", production_pathway: "", status: "", valid_until_start: "", valid_until_end: "" });
                setPage(1);
                setTimeout(() => loadContractsData(), 0);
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
                <th>Contract ID</th><th>Supplier</th><th>Total Volume</th><th>Unit</th>
                <th>Remaining</th><th>Feedstock</th><th>Pathway</th>
                <th>Valid Until</th><th>Status</th><th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.ContractID}>
                  <td>{c.ContractID}</td>
                  <td>{c.Supplier}</td>
                  <td>{Number(c.TotalVolume).toFixed(2)}</td>
                  <td>{c.VolumeUnit}</td>
                  <td>{c.remaining_volume != null ? Number(c.remaining_volume).toFixed(2) : "-"}</td>
                  <td>{c.Feedstock}</td>
                  <td>{c.ProductionPathway}</td>
                  <td>{formatDate(c.EndDate)}</td>
                  <td>{c.is_expired ? "Expired" : "Active"}</td>
                  <td style={{ display: "flex", gap: 4, justifyContent: "center" }}>
                    <button type="button" className="btn btn-primary"
                      style={{ padding: "4px 8px", fontSize: 11 }} onClick={() => startEdit(c)}>
                      Update
                    </button>
                    <button type="button" className="btn btn-delete"
                      style={{ padding: "4px 8px", fontSize: 11 }} onClick={() => handleDelete(c.ContractID)}>
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={9} style={{ padding: "14px 20px", fontSize: 13, color: "#6b7280" }}>
                    No contracts yet.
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
    window.open(`${API_BASE_URL}/api/v1/contracts/upload-logs/${log.id}/download`, "_blank");
  };

  const loadPreview = async () => {
    if (previewData) {
      setPreviewData(null);
      return;
    }
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      const data = await previewContractUpload(log.id);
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
            <button className="btn btn-primary" style={{ padding: "4px 8px", fontSize: 11 }} onClick={handleDownload}>⬇ Download File</button>
            <button className="btn btn-secondary" style={{ padding: "4px 8px", fontSize: 11, background: previewData ? "#e5e7eb" : undefined }} onClick={loadPreview}>
              {previewData ? "Hide Preview" : "👁 Preview Data"}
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
