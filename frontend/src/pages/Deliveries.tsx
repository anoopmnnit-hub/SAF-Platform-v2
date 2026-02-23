import { useEffect, useState } from "react";
import { Delivery, getDeliveries, createDelivery, updateDelivery } from "../api";

export default function Deliveries() {
  const [rows, setRows] = useState<Delivery[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    DeliveryID: "",
    DeliveryDate: "",
    Supplier: "",
    BatchNo: "",
    Volume: "",
    Unit: "MT",
    Location: "",
  });
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    getDeliveries()
      .then(setRows)
      .catch((err) => setError(err.message ?? "Failed to load deliveries"))
      .finally(() => setLoading(false));
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!form.DeliveryID.trim() || !form.Supplier.trim() || !form.BatchNo.trim()) {
      setFormError("Delivery ID, Supplier, and BatchNo are required.");
      return;
    }
    if (!form.DeliveryDate) {
      setFormError("Delivery date is required.");
      return;
    }
    const vol = Number(form.Volume);
    if (!Number.isFinite(vol) || vol <= 0) {
      setFormError("Volume must be a positive number.");
      return;
    }

    try {
      setLoading(true);
      const payload: Delivery = {
        DeliveryID: form.DeliveryID.trim(),
        DeliveryDate: form.DeliveryDate,
        Supplier: form.Supplier.trim(),
        BatchNo: form.BatchNo.trim(),
        Volume: vol,
        Unit: form.Unit,
        Location: form.Location || null,
        FeedstockReported: null,
        PathwayReported: null,
        FileLink: null,
      };
      let saved: Delivery;
      if (editingId) {
        saved = await updateDelivery(editingId, payload);
        setRows((prev) =>
          prev.map((d) => (d.DeliveryID === editingId ? saved : d)),
        );
      } else {
        saved = await createDelivery(payload);
        setRows((prev) => [saved, ...prev]);
      }
      setForm({
        DeliveryID: "",
        DeliveryDate: "",
        Supplier: "",
        BatchNo: "",
        Volume: "",
        Unit: "MT",
        Location: "",
      });
      setEditingId(null);
    } catch (err: any) {
      setFormError(err.message ?? "Failed to create delivery");
    } finally {
      setLoading(false);
    }
  }

  function startEdit(row: Delivery) {
    setEditingId(row.DeliveryID);
    setForm({
      DeliveryID: row.DeliveryID,
      DeliveryDate: row.DeliveryDate,
      Supplier: row.Supplier,
      BatchNo: row.BatchNo,
      Volume: String(row.Volume),
      Unit: row.Unit,
      Location: row.Location ?? "",
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div>
      <div className="upload-zone">
        <div className="upload-icon">🚚</div>
        <div className="upload-text">Upload Delivery Records</div>
        <div className="upload-hint">
          SAP export, CSV, or supplier PDF delivery notes
        </div>
      </div>

      <div className="form-card">
        <div className="form-heading">New Delivery</div>
        <form onSubmit={handleSubmit} className="form-grid">
          <div className="form-field">
            <label>Delivery ID:</label>
            <input
              value={form.DeliveryID}
              onChange={(e) =>
                setForm((f) => ({ ...f, DeliveryID: e.target.value }))
              }
              disabled={Boolean(editingId)}
            />
          </div>
          <div className="form-field">
            <label>Delivery Date:</label>
            <input
              type="date"
              value={form.DeliveryDate}
              onChange={(e) =>
                setForm((f) => ({ ...f, DeliveryDate: e.target.value }))
              }
            />
          </div>
          <div className="form-field">
            <label>Supplier:</label>
            <input
              value={form.Supplier}
              onChange={(e) =>
                setForm((f) => ({ ...f, Supplier: e.target.value }))
              }
            />
          </div>
          <div className="form-field">
            <label>Batch No.:</label>
            <input
              value={form.BatchNo}
              onChange={(e) =>
                setForm((f) => ({ ...f, BatchNo: e.target.value }))
              }
            />
          </div>
          <div className="form-field">
            <label>Volume:</label>
            <input
              value={form.Volume}
              onChange={(e) =>
                setForm((f) => ({ ...f, Volume: e.target.value }))
              }
            />
          </div>
          <div className="form-field">
            <label>Unit:</label>
            <select
              value={form.Unit}
              onChange={(e) =>
                setForm((f) => ({ ...f, Unit: e.target.value }))
              }
            >
              <option value="MT">MT</option>
              <option value="L">L</option>
              <option value="MJ">MJ</option>
            </select>
          </div>
          <div className="form-field">
            <label>Location:</label>
            <input
              value={form.Location}
              onChange={(e) =>
                setForm((f) => ({ ...f, Location: e.target.value }))
              }
            />
          </div>
          <div className="form-actions">
            <button className="btn btn-primary" type="submit" disabled={loading}>
              {editingId ? "Update Delivery" : "Save Delivery"}
            </button>
            {formError && <div className="form-error">{formError}</div>}
          </div>
        </form>
      </div>
      <div className="table-card">
        <div className="table-header">
          <div className="table-title">🚚 SAF Deliveries</div>
          <div className="search-box">
            <span>🔍</span>
            <input type="text" placeholder="Search deliveries..." />
          </div>
        </div>
        {loading && (
          <div style={{ padding: "12px 20px", fontSize: 13 }}>Loading…</div>
        )}
        {error && (
          <div
            style={{
              padding: "12px 20px",
              fontSize: 13,
              color: "#b91c1c",
              borderTop: "1px solid #fee2e2",
              background: "#fef2f2",
            }}
          >
            {error}
          </div>
        )}
        {!loading && !error && (
          <table className="data-table">
            <thead>
              <tr>
                <th>Delivery ID</th>
                <th>Date</th>
                <th>Supplier</th>
                <th>Batch No.</th>
                <th>Volume</th>
                <th>Unit</th>
                <th>Location</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.DeliveryID}>
                  <td>{d.DeliveryID}</td>
                  <td>{d.DeliveryDate}</td>
                  <td>{d.Supplier}</td>
                  <td>{d.BatchNo}</td>
                  <td>{d.Volume}</td>
                  <td>{d.Unit}</td>
                  <td>{d.Location ?? "-"}</td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: "4px 8px", fontSize: 11 }}
                      onClick={() => startEdit(d)}
                    >
                      Update
                    </button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    style={{ padding: "14px 20px", fontSize: 13, color: "#6b7280" }}
                  >
                    No deliveries yet. Create some via the API or import flow.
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

