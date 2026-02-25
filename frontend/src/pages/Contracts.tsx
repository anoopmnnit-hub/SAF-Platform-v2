import { useEffect, useState, useRef } from "react";
import { Contract, getContracts, createContract, updateContract, deleteContract, uploadContracts } from "../api";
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
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function loadData() {
    setLoading(true);
    try {
      const data = await getContracts();
      setRows(data);
    } catch (err: any) {
      setError(err.message ?? "Failed to load contracts");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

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
        setRows((prev) => prev.map((c) => (c.ContractID === editingId ? saved : c)));
      } else {
        const saved = await createContract(payload);
        setRows((prev) => [saved, ...prev]);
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
      setRows((prev) => prev.filter((c) => c.ContractID !== id));
    } catch (err: any) {
      alert(err.message ?? "Failed to delete contract");
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setLoading(true);
      const res = await uploadContracts(file);
      alert(res.message);
      await loadData(); // refresh the table
    } catch (err: any) {
      alert(err.message ?? "Failed to upload file");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = ""; // reset input
      setLoading(false);
    }
  }

  return (
    <div>
      <input
        type="file"
        accept=".csv, .xls, .xlsx"
        style={{ display: "none" }}
        ref={fileInputRef}
        onChange={handleFileUpload}
      />
      <div className="upload-zone" onClick={() => fileInputRef.current?.click()}>
        <div className="upload-icon">📄</div>
        <div className="upload-text">Upload Purchase Contract</div>
        <div className="upload-hint">Click to upload CSV or Excel file</div>
      </div>

      <div className="form-card">
        <div
          className="form-heading"
          style={{ display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer", userSelect: "none" }}
          onClick={() => setFormOpen((o) => !o)}
        >
          <span>{editingId ? "Edit Contract" : "New Contract"}</span>
          <span style={{ fontSize: 18, transition: "transform 0.2s", display: "inline-block", transform: formOpen ? "rotate(180deg)" : "rotate(0deg)" }}>▾</span>
        </div>

        {formOpen && (
          <form onSubmit={handleSubmit} className="form-grid">
            <div className="form-field">
              <label>Contract ID <span style={{ color: "#dc2626" }}>*</span>:</label>
              <input placeholder="e.g. CON-2024-001" value={form.ContractID}
                onChange={(e) => setForm((f) => ({ ...f, ContractID: e.target.value }))}
                disabled={Boolean(editingId)} />
            </div>
            <div className="form-field">
              <label>Supplier <span style={{ color: "#dc2626" }}>*</span>:</label>
              <input placeholder="e.g. Neste OYJ" value={form.Supplier}
                onChange={(e) => setForm((f) => ({ ...f, Supplier: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Total Volume <span style={{ color: "#dc2626" }}>*</span>:</label>
              <input placeholder="e.g. 1000.00" value={form.TotalVolume}
                onChange={(e) => setForm((f) => ({ ...f, TotalVolume: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Volume Unit <span style={{ color: "#dc2626" }}>*</span>:</label>
              <select value={form.VolumeUnit} style={{ color: form.VolumeUnit === "" ? "#9ca3af" : "inherit" }}
                onChange={(e) => setForm((f) => ({ ...f, VolumeUnit: e.target.value }))}>
                <option value="" disabled>Select value</option>
                <option value="MT">MT</option>
                <option value="L">L</option>
                <option value="MJ">MJ</option>
              </select>
            </div>
            <div className="form-field">
              <label>Feedstock <span style={{ color: "#dc2626" }}>*</span>:</label>
              <input placeholder="e.g. Used Cooking Oil" value={form.Feedstock}
                onChange={(e) => setForm((f) => ({ ...f, Feedstock: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Production Pathway <span style={{ color: "#dc2626" }}>*</span>:</label>
              <select value={form.ProductionPathway} style={{ color: form.ProductionPathway === "" ? "#9ca3af" : "inherit" }}
                onChange={(e) => setForm((f) => ({ ...f, ProductionPathway: e.target.value }))}>
                <option value="" disabled>Select value</option>
                <option value="HEFA">HEFA</option>
                <option value="FT">FT</option>
                <option value="ATJ">ATJ</option>
              </select>
            </div>
            <div className="form-field">
              <label>RED Category <span style={{ color: "#dc2626" }}>*</span>:</label>
              <select value={form.REDCategory} style={{ color: form.REDCategory === "" ? "#9ca3af" : "inherit" }}
                onChange={(e) => setForm((f) => ({ ...f, REDCategory: e.target.value }))}>
                <option value="" disabled>Select value</option>
                <option value="Annexure IX A">Annexure IX A</option>
                <option value="Annexure IX B">Annexure IX B</option>
              </select>
            </div>
            <div className="form-field">
              <label>Start Date <span style={{ color: "#dc2626" }}>*</span>:</label>
              <SmartDateInput value={form.StartDate}
                onChange={(v) => setForm((f) => ({ ...f, StartDate: v }))} />
            </div>
            <div className="form-field">
              <label>End Date <span style={{ color: "#dc2626" }}>*</span>:</label>
              <SmartDateInput value={form.EndDate}
                onChange={(v) => setForm((f) => ({ ...f, EndDate: v }))} />
            </div>
            <div className="form-actions">
              <button className="btn btn-primary" type="submit" disabled={loading}>
                {editingId ? "Update Contract" : "Save Contract"}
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

      <div className="table-card">
        <div className="table-header">
          <div className="table-title">📋 Active Purchase Contracts</div>
          <div className="search-box">
            <span>🔍</span>
            <input type="text" placeholder="Search contracts..." />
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
      </div>
    </div>
  );
}
