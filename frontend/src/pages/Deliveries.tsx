import { useEffect, useState } from "react";
import { Delivery, getDeliveries, createDelivery, updateDelivery, deleteDelivery } from "../api";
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

  useEffect(() => {
    setLoading(true);
    getDeliveries()
      .then(setRows)
      .catch((err) => setError(err.message ?? "Failed to load deliveries"))
      .finally(() => setLoading(false));
  }, []);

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

  return (
    <div>
      <div className="upload-zone">
        <div className="upload-icon">🚚</div>
        <div className="upload-text">Upload Delivery Records</div>
        <div className="upload-hint">SAP export, CSV, or supplier PDF delivery notes</div>
      </div>

      <div className="form-card">
        <div
          className="form-heading"
          style={{ display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer", userSelect: "none" }}
          onClick={() => setFormOpen((o) => !o)}
        >
          <span>{editingId ? "Edit Delivery" : "New Delivery"}</span>
          <span style={{ fontSize: 18, transition: "transform 0.2s", display: "inline-block", transform: formOpen ? "rotate(180deg)" : "rotate(0deg)" }}>▾</span>
        </div>

        {formOpen && (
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
            <div className="form-actions">
              <button className="btn btn-primary" type="submit" disabled={loading}>
                {editingId ? "Update Delivery" : "Save Delivery"}
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => { resetForm(); if (!editingId) setFormOpen(false); }}>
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
        )}
      </div>

      <div className="table-card">
        <div className="table-header">
          <div className="table-title">🚚 SAF Deliveries</div>
          <div className="search-box">
            <span>🔍</span>
            <input type="text" placeholder="Search deliveries..." />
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
      </div>
    </div>
  );
}
