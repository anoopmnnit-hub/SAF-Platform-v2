import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import MultiSelect from "../components/MultiSelect";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "";

const PROFILES = [
  { id: "airport", label: "By Airport" },
  { id: "country", label: "By Country" },
  { id: "cert_type", label: "By Certification Type" },
];

export default function Export() {
  const navigate = useNavigate();
  const [profile, setProfile] = useState("airport");
  const [filterValues, setFilterValues] = useState<string[]>([]);
  const [options, setOptions] = useState<string[]>([]);
  const [loadingOpts, setLoadingOpts] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [msg, setMsg] = useState<{ text: string; type: "error" | "info" } | null>(null);

  useEffect(() => {
    fetchOptions();
  }, [profile]);

  async function fetchOptions() {
    setLoadingOpts(true);
    setFilterValues([]);
    setMsg(null);
    try {
      const token = localStorage.getItem("access_token");
      const params = new URLSearchParams({ group_by: profile });
      const res = await fetch(`${API_BASE_URL}/api/v1/export/options?${params.toString()}`, {
        headers: {
          "Bypass-Tunnel-Reminder": "true",
          "Authorization": `Bearer ${token}`,
        },
      });
      if (res.status === 401 || res.status === 403) {
        navigate("/login");
        return;
      }
      if (!res.ok) throw new Error("Failed to load options");
      const data = await res.json();
      setOptions(data.options || []);
    } catch (err: any) {
      setMsg({ text: "Error loading filters: " + err.message, type: "error" });
    } finally {
      setLoadingOpts(false);
    }
  }

  async function handleExport() {
    setExporting(true);
    setMsg(null);
    try {
      const token = localStorage.getItem("access_token");
      const params = new URLSearchParams({ group_by: profile });
      if (filterValues.length > 0) {
        params.append("filter_values", filterValues.join(","));
      }
      const res = await fetch(`${API_BASE_URL}/api/v1/export/?${params.toString()}`, {
        headers: {
          "Bypass-Tunnel-Reminder": "true",
          "Authorization": `Bearer ${token}`,
        },
      });
      if (!res.ok) throw new Error("Export failed");
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `SAF_EXPORT_${profile.toUpperCase()}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err: any) {
      setMsg({ text: "Error: " + err.message, type: "error" });
    } finally {
      setExporting(false);
    }
  }

  return (
    <div style={{ padding: "40px", maxWidth: "1200px", margin: "0 auto", fontFamily: "inherit" }}>
      {/* Header */}
      <div style={{ marginBottom: "32px" }}>
        <h1 style={{ fontSize: "18px", fontWeight: 800, color: "#0A2540", marginBottom: "16px" }}>Export Portal</h1>
        <p style={{ fontSize: "12px", color: "#6b7280", lineHeight: "1.6" }}>
          Generate FuelEU Aviation reports, certificate audit trails, and grouped data exports for regulators and internal audit.
        </p>
      </div>

      {/* Main Container Card */}
      <div style={{ 
        background: "#fff", 
        border: "1px solid #e5e7eb", 
        borderRadius: "12px", 
        padding: "32px", 
        boxShadow: "0 1px 3px 0 rgba(0, 0, 0, 0.05)",
        marginBottom: "40px"
      }}>
        <h3 style={{ fontSize: "15px", fontWeight: 800, color: "#0A2540", marginBottom: "24px" }}>
          Export Certificates
        </h3>
        
        <div style={{ display: "flex", alignItems: "flex-end", gap: "12px" }}>
          {/* Export Profile */}
          <div style={{ width: "200px" }}>
            <label style={{ display: "block", fontSize: "11px", fontWeight: 700, color: "#374151", marginBottom: "6px" }}>
              Export Profile
            </label>
            <select
              value={profile}
              onChange={(e) => setProfile(e.target.value)}
              style={{
                width: "100%",
                height: "36px",
                padding: "0 12px",
                borderRadius: "4px",
                border: "1px solid #d1d5db",
                fontSize: "13px",
                color: "#111827",
                background: "#fff",
                outline: "none"
              }}
            >
              {PROFILES.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
          </div>

          {/* Filter */}
          <div style={{ width: "220px" }}>
            <label style={{ display: "block", fontSize: "11px", fontWeight: 700, color: "#374151", marginBottom: "6px" }}>
              Filter ({options.length} options)
            </label>
            <MultiSelect
              options={options}
              selected={filterValues}
              onChange={setFilterValues}
              placeholder="All"
            />
          </div>

          {/* Export Button */}
          <button
            onClick={handleExport}
            disabled={exporting || (options.length === 0 && !loadingOpts)}
            style={{
              height: "36px",
              padding: "0 24px",
              borderRadius: "6px",
              background: "#004488",
              color: "#fff",
              fontSize: "14px",
              fontWeight: 800,
              border: "none",
              cursor: exporting ? "not-allowed" : "pointer",
              transition: "background 0.2s"
            }}
          >
            {exporting ? "..." : "Export"}
          </button>
        </div>

        {msg && (
          <div style={{ marginTop: "16px", fontSize: "12px", color: msg.type === "error" ? "#dc2626" : "#059669" }}>
            {msg.text}
          </div>
        )}
      </div>

      {/* Footer Section */}
      <div>
        <h2 style={{ fontSize: "16px", fontWeight: 800, color: "#6b7280", marginBottom: "8px" }}>Audit & Compliance Reports</h2>
        <p style={{ fontSize: "12px", color: "#9ca3af", lineHeight: "1.6" }}>
          Regulator-ready reports (RED III, FuelEU Aviation) are currently available via the Export Certificates panel above by selecting the appropriate group and certificate fields.
        </p>
      </div>
    </div>
  );
}
