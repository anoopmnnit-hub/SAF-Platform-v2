import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import MultiSelect from "../components/MultiSelect";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "";

const PROFILES = [
  { id: "airport", label: "Airport / Location", icon: "✈️", desc: "Group by IATA codes (LHR, FRA, etc.)" },
  { id: "country", label: "Recipient Country", icon: "🌍", desc: "Group by destination regulatory region" },
  { id: "cert_type", label: "Certification Type", icon: "📜", desc: "Group by Issuing Body / Standard" },
];

export default function Export() {
  const navigate = useNavigate();
  const [profile, setProfile] = useState("airport");
  const [filterValues, setFilterValues] = useState<string[]>([]);
  const [options, setOptions] = useState<string[]>([]);
  const [loadingOpts, setLoadingOpts] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [msg, setMsg] = useState<{ text: string; type: "error" | "info" } | null>(null);

  // Fetch options whenever profile changes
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

      if (res.status === 401 || res.status === 403) {
        navigate("/login");
        return;
      }

      if (!res.ok) {
        const errData = await res.json().catch(() => ({ detail: res.statusText }));
        throw new Error(errData.detail || "Export failed");
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `SAF_AUDIT_EXPORT_${profile.toUpperCase()}_${new Date().toISOString().split("T")[0]}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setMsg({ text: "Export successful! Check your downloads.", type: "info" });
    } catch (err: any) {
      setMsg({ text: "Export failed: " + err.message, type: "error" });
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="max-w-6xl mx-auto py-10 px-6 animate-in fade-in duration-700">
      <header className="mb-10">
        <h1 className="text-4xl font-extrabold text-gray-900 tracking-tight mb-2">
          Export Portal
        </h1>
        <p className="text-lg text-gray-600 max-w-2xl">
          Centralized data extraction for regulatory compliance and audit readiness.
          Group your certificates and associated source files into ready-to-use audit bundles.
        </p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
        {/* Step 1: Profile Selection */}
        <div className="lg:col-span-5 space-y-6">
          <section className="bg-white rounded-3xl p-8 shadow-sm border border-gray-100 ring-1 ring-gray-900/5">
            <h2 className="text-xl font-bold text-gray-800 mb-6 flex items-center gap-2">
              <span className="bg-indigo-100 text-indigo-700 w-8 h-8 rounded-full flex items-center justify-center text-sm font-black">1</span>
              Select Audit Profile
            </h2>
            
            <div className="space-y-4">
              {PROFILES.map((p) => (
                <label 
                  key={p.id}
                  className={`
                    group flex items-start gap-4 p-5 rounded-2xl cursor-pointer transition-all duration-200 border-2
                    ${profile === p.id 
                      ? "bg-indigo-50/50 border-indigo-500 shadow-sm" 
                      : "bg-white border-transparent hover:border-gray-200 hover:bg-gray-50/50"}
                  `}
                >
                  <input 
                    type="radio" 
                    name="profile" 
                    checked={profile === p.id}
                    onChange={() => setProfile(p.id)}
                    className="mt-1.5 h-5 w-5 text-indigo-600 focus:ring-indigo-500 border-gray-300"
                  />
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-2xl">{p.icon}</span>
                      <span className={`font-bold text-lg ${profile === p.id ? "text-indigo-900" : "text-gray-900"}`}>
                        {p.label}
                      </span>
                    </div>
                    <p className="text-sm text-gray-500 leading-relaxed italic">
                      {p.desc}
                    </p>
                  </div>
                </label>
              ))}
            </div>
          </section>
        </div>

        {/* Step 2: Refining & Action */}
        <div className="lg:col-span-7 space-y-8">
          <section className="bg-white rounded-3xl p-8 shadow-sm border border-gray-100 ring-1 ring-gray-900/5 h-full flex flex-col">
            <h2 className="text-xl font-bold text-gray-800 mb-6 flex items-center gap-2">
              <span className="bg-indigo-100 text-indigo-700 w-8 h-8 rounded-full flex items-center justify-center text-sm font-black">2</span>
              Refine & Download
            </h2>

            <div className="flex-1 space-y-8">
              <div>
                <label className="block text-sm font-semibold text-gray-600 mb-3 uppercase tracking-wider">
                  Filter by {profile === "airport" ? "IATA Code" : profile === "country" ? "Jurisdiction" : "Standard"}
                </label>
                {loadingOpts ? (
                  <div className="h-14 bg-gray-50 rounded-xl animate-pulse flex items-center px-4">
                    <span className="text-sm text-gray-400 font-medium">Loading available options...</span>
                  </div>
                ) : (
                  <MultiSelect
                    options={options}
                    selected={filterValues}
                    onChange={setFilterValues}
                    placeholder={`All ${options.length} ${profile === "airport" ? "airports" : profile === "country" ? "countries" : "standards"} included`}
                  />
                )}
                <p className="mt-4 text-sm text-gray-400 italic">
                  Leave empty to include all available records for the selected profile.
                </p>
              </div>

              {/* Summary Stats Card */}
              <div className="bg-gray-50 rounded-2xl p-6 border border-gray-100">
                <div className="grid grid-cols-2 gap-4">
                  <div className="text-center p-4 bg-white rounded-xl shadow-sm border border-gray-50">
                    <div className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-1">Target Bundles</div>
                    <div className="text-2xl font-black text-indigo-600">{filterValues.length > 0 ? filterValues.length : options.length}</div>
                  </div>
                  <div className="text-center p-4 bg-white rounded-xl shadow-sm border border-gray-50">
                    <div className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-1">File Format</div>
                    <div className="text-2xl font-black text-indigo-600">ZIP Archive</div>
                  </div>
                </div>
              </div>
            </div>

            {/* Action Area */}
            <div className="mt-10 pt-8 border-t border-gray-100">
              {msg && (
                <div className={`p-5 rounded-2xl mb-6 text-sm flex items-center gap-3 border ${
                  msg.type === "error" ? "bg-red-50 text-red-700 border-red-100" : "bg-green-50 text-green-700 border-green-100"
                }`}>
                  <span className="text-xl">{msg.type === "error" ? "🛑" : "✅"}</span>
                  <span className="font-medium">{msg.text}</span>
                </div>
              )}

              <button
                onClick={handleExport}
                disabled={exporting || (options.length === 0 && !loadingOpts)}
                className={`
                  w-full py-5 rounded-2xl font-black text-lg transition-all duration-300 shadow-xl
                  ${exporting 
                    ? "bg-gray-100 text-gray-400 cursor-not-allowed" 
                    : "bg-indigo-600 text-white hover:bg-indigo-700 hover:shadow-indigo-200 active:scale-[0.98]"}
                `}
              >
                {exporting ? (
                  <span className="flex items-center justify-center gap-3">
                    <svg className="animate-spin h-5 w-5 text-gray-400" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                    Generating Audit Bundle...
                  </span>
                ) : (
                  "Generate Export Bundle"
                )}
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
