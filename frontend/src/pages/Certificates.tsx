import { useEffect, useState } from "react";
import { Certificate, getCertificates, createCertificate, updateCertificate, deleteCertificate } from "../api";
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

  useEffect(() => {
    setLoading(true);
    getCertificates()
      .then(setRows)
      .catch((err) => setError(err.message ?? "Failed to load certificates"))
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
      <div className="upload-zone">
        <div className="upload-icon">🎫</div>
        <div className="upload-text">Upload PoS/PoC Certificate PDFs</div>
        <div className="upload-hint">ISCC, RSB, or other certification body documents — AI will auto-parse</div>
      </div>

      <div className="form-card">
        <div
          className="form-heading"
          style={{ display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer", userSelect: "none" }}
          onClick={() => setFormOpen((o) => !o)}
        >
          <span>{editingId ? "Edit Certificate" : "New Certificate"}</span>
          <span style={{ fontSize: 18, transition: "transform 0.2s", display: "inline-block", transform: formOpen ? "rotate(180deg)" : "rotate(0deg)" }}>▾</span>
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

      <div className="table-card">
        <div className="table-header">
          <div className="table-title">🎫 Certificate Register (PoS/PoC)</div>
          <div className="search-box">
            <span>🔍</span>
            <input type="text" placeholder="Search certificates..." />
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
      </div>
    </div>
  );
}
