import { useEffect, useState } from "react";
import { Certificate, getCertificates, createCertificate, updateCertificate } from "../api";

export default function Certificates() {
  const [rows, setRows] = useState<Certificate[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    CertificateID: "",
    BatchNo: "",
    CertifiedVolume: "",
    Feedstock: "",
    Pathway: "",
    GHGIntensity: "",
    CountryOfOrigin: "",
    IssuingBody: "",
    IssueDate: "",
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    getCertificates()
      .then(setRows)
      .catch((err) => setError(err.message ?? "Failed to load certificates"))
      .finally(() => setLoading(false));
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!form.CertificateID.trim() || !form.BatchNo.trim()) {
      setFormError("Certificate ID and BatchNo are required.");
      return;
    }
    const vol = Number(form.CertifiedVolume);
    const ghg = Number(form.GHGIntensity);
    if (!Number.isFinite(vol) || vol <= 0) {
      setFormError("Certified volume must be a positive number.");
      return;
    }
    if (!Number.isFinite(ghg) || ghg <= 0) {
      setFormError("GHG intensity must be a positive number.");
      return;
    }
    if (!form.IssueDate) {
      setFormError("Issue date is required.");
      return;
    }

    try {
      setLoading(true);
      const payload: Certificate = {
        CertificateID: form.CertificateID.trim(),
        BatchNo: form.BatchNo.trim(),
        CertifiedVolume: vol,
        Feedstock: form.Feedstock.trim(),
        Pathway: form.Pathway.trim(),
        GHGIntensity: ghg,
        CountryOfOrigin: form.CountryOfOrigin.trim(),
        IssuingBody: form.IssuingBody.trim(),
        IssueDate: form.IssueDate,
        FileLink: null,
      };
      let saved: Certificate;
      if (editingId) {
        saved = await updateCertificate(editingId, payload);
        setRows((prev) =>
          prev.map((c) => (c.CertificateID === editingId ? saved : c)),
        );
      } else {
        saved = await createCertificate(payload);
        setRows((prev) => [saved, ...prev]);
      }
      setForm({
        CertificateID: "",
        BatchNo: "",
        CertifiedVolume: "",
        Feedstock: "",
        Pathway: "",
        GHGIntensity: "",
        CountryOfOrigin: "",
        IssuingBody: "",
        IssueDate: "",
      });
      setEditingId(null);
    } catch (err: any) {
      setFormError(err.message ?? "Failed to create certificate");
    } finally {
      setLoading(false);
    }
  }

  function startEdit(row: Certificate) {
    setEditingId(row.CertificateID);
    setForm({
      CertificateID: row.CertificateID,
      BatchNo: row.BatchNo,
      CertifiedVolume: String(row.CertifiedVolume),
      Feedstock: row.Feedstock,
      Pathway: row.Pathway,
      GHGIntensity: String(row.GHGIntensity),
      CountryOfOrigin: row.CountryOfOrigin,
      IssuingBody: row.IssuingBody,
      IssueDate: row.IssueDate,
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div>
      <div className="upload-zone">
        <div className="upload-icon">🎫</div>
        <div className="upload-text">Upload PoS/PoC Certificate PDFs</div>
        <div className="upload-hint">
          ISCC, RSB, or other certification body documents — AI will auto-parse
        </div>
      </div>

      <div className="form-card">
        <div className="form-heading">New Certificate</div>
        <form onSubmit={handleSubmit} className="form-grid">
          <div className="form-field">
            <label>Certificate No.:</label>
            <input
              value={form.CertificateID}
              onChange={(e) =>
                setForm((f) => ({ ...f, CertificateID: e.target.value }))
              }
              disabled={Boolean(editingId)}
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
            <label>Certified Volume:</label>
            <input
              value={form.CertifiedVolume}
              onChange={(e) =>
                setForm((f) => ({ ...f, CertifiedVolume: e.target.value }))
              }
            />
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
              value={form.Pathway}
              onChange={(e) =>
                setForm((f) => ({ ...f, Pathway: e.target.value }))
              }
            />
          </div>
          <div className="form-field">
            <label>GHG Intensity (gCO₂/MJ):</label>
            <input
              value={form.GHGIntensity}
              onChange={(e) =>
                setForm((f) => ({ ...f, GHGIntensity: e.target.value }))
              }
            />
          </div>
          <div className="form-field">
            <label>Country of Origin:</label>
            <input
              value={form.CountryOfOrigin}
              onChange={(e) =>
                setForm((f) => ({ ...f, CountryOfOrigin: e.target.value }))
              }
            />
          </div>
          <div className="form-field">
            <label>Issuing Body:</label>
            <input
              value={form.IssuingBody}
              onChange={(e) =>
                setForm((f) => ({ ...f, IssuingBody: e.target.value }))
              }
            />
          </div>
          <div className="form-field">
            <label>Issue Date:</label>
            <input
              type="date"
              value={form.IssueDate}
              onChange={(e) =>
                setForm((f) => ({ ...f, IssueDate: e.target.value }))
              }
            />
          </div>
          <div className="form-actions">
            <button className="btn btn-primary" type="submit" disabled={loading}>
              {editingId ? "Update Certificate" : "Save Certificate"}
            </button>
            {formError && <div className="form-error">{formError}</div>}
          </div>
        </form>
      </div>
      <div className="table-card">
        <div className="table-header">
          <div className="table-title">🎫 Certificate Register (PoS/PoC)</div>
          <div className="search-box">
            <span>🔍</span>
            <input type="text" placeholder="Search certificates..." />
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
                <th>Certificate No.</th>
                <th>Batch No.</th>
                <th>Volume</th>
                <th>Feedstock</th>
                <th>Pathway</th>
                <th>GHG (gCO₂/MJ)</th>
                <th>Origin</th>
                <th>Issuing Body</th>
                <th>Issue Date</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.CertificateID}>
                  <td>{c.CertificateID}</td>
                  <td>{c.BatchNo}</td>
                  <td>{c.CertifiedVolume}</td>
                  <td>{c.Feedstock}</td>
                  <td>{c.Pathway}</td>
                  <td>{c.GHGIntensity}</td>
                  <td>{c.CountryOfOrigin}</td>
                  <td>{c.IssuingBody}</td>
                  <td>{c.IssueDate}</td>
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
                    No certificates yet. Upload PoS/PoC data via the API or import flow.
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

