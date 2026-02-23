import { useEffect, useState } from "react";
import { Contract, getContracts, createContract, updateContract } from "../api";

export default function Contracts() {
  const [rows, setRows] = useState<Contract[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    ContractID: "",
    Supplier: "",
    TotalVolume: "",
    VolumeUnit: "MT",
    Feedstock: "",
    ProductionPathway: "",
    REDCategory: "",
    StartDate: "",
    EndDate: "",
  });
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    getContracts()
      .then(setRows)
      .catch((err) => setError(err.message ?? "Failed to load contracts"))
      .finally(() => setLoading(false));
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!form.ContractID.trim() || !form.Supplier.trim()) {
      setFormError("Contract ID and Supplier are required.");
      return;
    }
    const vol = Number(form.TotalVolume);
    if (!Number.isFinite(vol) || vol <= 0) {
      setFormError("Total volume must be a positive number.");
      return;
    }
    if (!form.StartDate || !form.EndDate) {
      setFormError("Start and end dates are required.");
      return;
    }
    if (new Date(form.EndDate) < new Date(form.StartDate)) {
      setFormError("End date must be after start date.");
      return;
    }

    try {
      setLoading(true);
      const payload: Contract = {
        ContractID: form.ContractID.trim(),
        Supplier: form.Supplier.trim(),
        TotalVolume: vol,
        VolumeUnit: form.VolumeUnit,
        Feedstock: form.Feedstock.trim(),
        ProductionPathway: form.ProductionPathway.trim(),
        REDCategory: form.REDCategory.trim(),
        StartDate: form.StartDate,
        EndDate: form.EndDate,
        remaining_volume: vol,
        is_expired: false,
      };
      let saved: Contract;
      if (editingId) {
        saved = await updateContract(editingId, payload);
        setRows((prev) =>
          prev.map((c) => (c.ContractID === editingId ? saved : c)),
        );
      } else {
        saved = await createContract(payload);
        setRows((prev) => [saved, ...prev]);
      }
      setForm({
        ContractID: "",
        Supplier: "",
        TotalVolume: "",
        VolumeUnit: "MT",
        Feedstock: "",
        ProductionPathway: "",
        REDCategory: "",
        StartDate: "",
        EndDate: "",
      });
      setEditingId(null);
    } catch (err: any) {
      setFormError(err.message ?? "Failed to create contract");
    } finally {
      setLoading(false);
    }
  }

  function startEdit(row: Contract) {
    setEditingId(row.ContractID);
    setForm({
      ContractID: row.ContractID,
      Supplier: row.Supplier,
      TotalVolume: String(row.TotalVolume),
      VolumeUnit: row.VolumeUnit,
      Feedstock: row.Feedstock,
      ProductionPathway: row.ProductionPathway,
      REDCategory: row.REDCategory,
      StartDate: row.StartDate,
      EndDate: row.EndDate,
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div>
      <div className="upload-zone">
        <div className="upload-icon">📄</div>
        <div className="upload-text">Upload Purchase Contract</div>
        <div className="upload-hint">
          CSV, Excel, or JSON from contract management system
        </div>
      </div>

      <div className="form-card">
        <div className="form-heading">New Contract</div>
        <form onSubmit={handleSubmit} className="form-grid">
          <div className="form-field">
            <label>Contract ID:</label>
            <input
              value={form.ContractID}
              onChange={(e) =>
                setForm((f) => ({ ...f, ContractID: e.target.value }))
              }
              disabled={Boolean(editingId)}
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
            <label>Total Volume:</label>
            <input
              value={form.TotalVolume}
              onChange={(e) =>
                setForm((f) => ({ ...f, TotalVolume: e.target.value }))
              }
            />
          </div>
          <div className="form-field">
            <label>Volume Unit:</label>
            <select
              value={form.VolumeUnit}
              onChange={(e) =>
                setForm((f) => ({ ...f, VolumeUnit: e.target.value }))
              }
            >
              <option value="MT">MT</option>
              <option value="L">L</option>
              <option value="MJ">MJ</option>
            </select>
          </div>
          <div className="form-field">
            <label>Feedstock:</label>
            <input
              value={form.Feedstock}
              onChange={(e) =>
                setForm((f) => ({ ...f, Feedstock: e.target.value }))
              }
            />
          </div>
          <div className="form-field">
            <label>Pathway:</label>
            <input
              value={form.ProductionPathway}
              onChange={(e) =>
                setForm((f) => ({ ...f, ProductionPathway: e.target.value }))
              }
            />
          </div>
          <div className="form-field">
            <label>RED Category:</label>
            <input
              value={form.REDCategory}
              onChange={(e) =>
                setForm((f) => ({ ...f, REDCategory: e.target.value }))
              }
            />
          </div>
          <div className="form-field">
            <label>Start Date:</label>
            <input
              type="date"
              value={form.StartDate}
              onChange={(e) =>
                setForm((f) => ({ ...f, StartDate: e.target.value }))
              }
            />
          </div>
          <div className="form-field">
            <label>End Date:</label>
            <input
              type="date"
              value={form.EndDate}
              onChange={(e) =>
                setForm((f) => ({ ...f, EndDate: e.target.value }))
              }
            />
          </div>
          <div className="form-actions">
            <button className="btn btn-primary" type="submit" disabled={loading}>
              {editingId ? "Update Contract" : "Save Contract"}
            </button>
            {formError && <div className="form-error">{formError}</div>}
          </div>
        </form>
      </div>
      <div className="table-card">
        <div className="table-header">
          <div className="table-title">📋 Active Purchase Contracts</div>
          <div className="search-box">
            <span>🔍</span>
            <input type="text" placeholder="Search contracts..." />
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
                <th>Contract ID</th>
                <th>Supplier</th>
                <th>Total Volume</th>
                <th>Unit</th>
                <th>Remaining</th>
                <th>Feedstock</th>
                <th>Pathway</th>
                <th>Valid Until</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.ContractID}>
                  <td>{c.ContractID}</td>
                  <td>{c.Supplier}</td>
                  <td>{c.TotalVolume}</td>
                  <td>{c.VolumeUnit}</td>
                  <td>{c.remaining_volume ?? "-"}</td>
                  <td>{c.Feedstock}</td>
                  <td>{c.ProductionPathway}</td>
                  <td>{c.EndDate}</td>
                  <td>{c.is_expired ? "Expired" : "Active"}</td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: "4px 8px", fontSize: 11 }}
                      onClick={() => startEdit(c)}
                    >
                      Update
                    </button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td
                    colSpan={9}
                    style={{ padding: "14px 20px", fontSize: 13, color: "#6b7280" }}
                  >
                    No contracts yet. Create some via the API or import flow.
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

