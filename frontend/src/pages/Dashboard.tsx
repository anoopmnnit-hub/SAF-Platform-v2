import { useEffect, useState, useMemo } from "react";
import { getDashboardStats, DashboardStats, API_BASE_URL } from "../api";
import {
  PieChart, Pie, Cell, Tooltip, ResponsiveContainer, Legend,
  LineChart, Line, XAxis, YAxis, CartesianGrid
} from "recharts";
import MultiSelect from "../components/MultiSelect";

const COLORS = ["#0088FE", "#00C49F", "#FFBB28", "#FF8042", "#8884d8", "#82ca9d", "#a4de6c", "#d0ed57"];


// ─── Mandate Fulfillment PieChart ─────────────────────────────────────────────
function MandatePieChart({ fulfillment }: { fulfillment: number }) {
  const pct = Math.min(fulfillment, 100);
  const remaining = Math.max(100 - pct, 0);
  const data = [
    { name: "Fulfilled", value: parseFloat(pct.toFixed(1)) },
    { name: "Remaining", value: parseFloat(remaining.toFixed(1)) },
  ];
  const MANDATE_COLORS = ["#2563eb", "#e5e7eb"];

  return (
    <div style={{ width: "100%", height: 280, position: "relative" }}>
      <ResponsiveContainer>
        <PieChart>
          <Pie
            data={data}
            cx="50%"
            cy="50%"
            innerRadius={70}
            outerRadius={100}
            startAngle={90}
            endAngle={-270}
            dataKey="value"
            strokeWidth={0}
          >
            {data.map((_, index) => (
              <Cell key={index} fill={MANDATE_COLORS[index]} />
            ))}
          </Pie>
          <Tooltip formatter={(v) => `${v}%`} />
        </PieChart>
      </ResponsiveContainer>
      {/* Centre label */}
      <div style={{
        position: "absolute", top: "50%", left: "50%",
        transform: "translate(-50%, -50%)",
        textAlign: "center", pointerEvents: "none",
      }}>
        <div style={{ fontSize: 28, fontWeight: 800, color: "#2563eb" }}>
          {pct.toFixed(0)}%
        </div>
        <div style={{ fontSize: 12, color: "#6b7280", marginTop: 2 }}>Mandate Met</div>
      </div>
    </div>
  );
}

// ─── Main Dashboard ────────────────────────────────────────────────────────────

export default function Dashboard() {
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState<number>(currentYear);
  const years = Array.from({ length: 11 }, (_, i) => 2020 + i);

  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [selectedAirports, setSelectedAirports] = useState<string[]>([]);
  const [selectedCountries, setSelectedCountries] = useState<string[]>([]);

  useEffect(() => {
    getDashboardStats({ year }).then(setStats).catch(console.error);
  }, [year]);

  const airportOptions = useMemo(() => {
    if (!stats) return [];
    return stats.airport_distribution.map(d => d.name).sort();
  }, [stats]);

  const countryOptions = useMemo(() => {
    if (!stats) return [];
    return stats.country_distribution.map(d => d.name).sort();
  }, [stats]);

  const filteredAirportDist = useMemo(() => {
    if (!stats) return [];
    return stats.airport_distribution.filter(
      d => selectedAirports.length === 0 || selectedAirports.includes(d.name)
    );
  }, [stats, selectedAirports]);

  const filteredCountryDist = useMemo(() => {
    if (!stats) return [];
    return stats.country_distribution.filter(
      d => selectedCountries.length === 0 || selectedCountries.includes(d.name)
    );
  }, [stats, selectedCountries]);

  const filteredAirportTotal = useMemo(
    () => filteredAirportDist.reduce((sum, item) => sum + item.value, 0),
    [filteredAirportDist]
  );

  const filteredCountryTotal = useMemo(
    () => filteredCountryDist.reduce((sum, item) => sum + item.value, 0),
    [filteredCountryDist]
  );

  return (
    <div>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>

      {/* Year picker */}
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "20px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <label style={{ fontWeight: 600, color: "#374151", fontSize: "14px" }}>Dashboard Year:</label>
          <select
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="form-control"
            style={{ margin: 0, padding: "6px 16px", borderRadius: "4px", border: "1px solid #d1d5db", backgroundColor: "white", minWidth: "120px" }}
          >
            {years.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Annual SAF Mandate ({year})</div>
          <div className="kpi-value">{stats ? `${stats.mandate_fulfillment.toFixed(1)}%` : "..."}</div>
          <div className="kpi-trend up">{stats ? `${stats.certified_volume.toLocaleString()} mt` : "..."}</div>
          <div className="kpi-sub">Target: {stats ? `${stats.total_planned.toLocaleString()} mt` : "..."}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">Certified Volume (mt)</div>
          <div className="kpi-value">{stats ? stats.certified_volume.toLocaleString() : "..."}</div>
          <div className="kpi-trend up">On track</div>
          <div className="kpi-sub">{year} certified total</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">Planned Volume (mt)</div>
          <div className="kpi-value">{stats ? stats.total_planned.toLocaleString() : "..."}</div>
          <div className="kpi-trend up">From all suppliers</div>
          <div className="kpi-sub">{year} planned total</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">Avg GHG Intensity</div>
          <div className="kpi-value">{stats ? stats.avg_ghg_intensity.toFixed(1) : "..."}</div>
          <div className="kpi-trend up">Below threshold</div>
          <div className="kpi-sub">gCO₂eq/MJ ({year})</div>
        </div>
      </div>


      {/* Distribution charts */}
      <div className="chart-grid" style={{ marginTop: "2rem" }}>
        <div className="chart-card">
          <div className="chart-header">
            <div className="chart-title">
              Distribution by Airport (mt)
              <span style={{ fontSize: "0.875rem", color: "#6b7280", marginLeft: "8px", fontWeight: "normal" }}>
                Filtered Total: {filteredAirportTotal.toLocaleString()} mt
              </span>
            </div>
            <div style={{ marginTop: "1rem", width: "100%", maxWidth: "400px" }}>
              <MultiSelect
                options={airportOptions}
                selected={selectedAirports}
                onChange={setSelectedAirports}
                placeholder="Filter airports…"
              />
            </div>
          </div>
          <div style={{ width: "100%", height: 300, marginTop: "1rem" }}>
            {filteredAirportDist.length > 0 ? (
              <ResponsiveContainer>
                <PieChart>
                  <Pie
                    data={filteredAirportDist}
                    cx="50%" cy="50%"
                    labelLine={false}
                    label={({ name, percent }) => {
                      const code = (name ?? "").split(" - ")[0] || (name ?? "");
                      return `${code}: ${((percent || 0) * 100).toFixed(0)}%`;
                    }}
                    outerRadius={90}
                    dataKey="value"
                  >
                    {filteredAirportDist.map((_, index) => (
                      <Cell key={index} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(value) => `${Number(value).toLocaleString()} mt`} />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%", color: "#9ca3af", fontSize: 13 }}>
                No airport distribution data for {year}
              </div>
            )}
          </div>
        </div>

        <div className="chart-card">
          <div className="chart-header">
            <div className="chart-title">
              Distribution by Country (mt)
              <span style={{ fontSize: "0.875rem", color: "#6b7280", marginLeft: "8px", fontWeight: "normal" }}>
                Filtered Total: {filteredCountryTotal.toLocaleString()} mt
              </span>
            </div>
            <div style={{ marginTop: "1rem", width: "100%", maxWidth: "400px" }}>
              <MultiSelect
                options={countryOptions}
                selected={selectedCountries}
                onChange={setSelectedCountries}
                placeholder="Filter countries…"
              />
            </div>
          </div>
          <div style={{ width: "100%", height: 300, marginTop: "1rem" }}>
            {filteredCountryDist.length > 0 ? (
              <ResponsiveContainer>
                <PieChart>
                  <Pie
                    data={filteredCountryDist}
                    cx="50%" cy="50%"
                    labelLine={false}
                    label={({ name, percent }) => `${name}: ${((percent || 0) * 100).toFixed(0)}%`}
                    outerRadius={90}
                    dataKey="value"
                  >
                    {filteredCountryDist.map((_, index) => (
                      <Cell key={index} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(value) => `${Number(value).toLocaleString()} mt`} />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%", color: "#9ca3af", fontSize: 13 }}>
                No country distribution data for {year}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Mandate Fulfillment + GHG Trend */}
      <div className="chart-grid" style={{ marginTop: "2rem" }}>
        <div className="chart-card">
          <div className="chart-header">
            <div className="chart-title">Mandate Fulfillment Progress ({year})</div>
            <div style={{ fontSize: "0.8rem", color: "#6b7280", marginTop: 4 }}>
              Certified {stats ? stats.certified_volume.toLocaleString() : "—"} mt of {stats ? stats.total_planned.toLocaleString() : "—"} mt planned
            </div>
          </div>
          <MandatePieChart fulfillment={stats ? stats.mandate_fulfillment : 0} />
          <div style={{ display: "flex", justifyContent: "center", gap: 24, fontSize: 12, color: "#374151", marginTop: 8 }}>
            <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ width: 12, height: 12, borderRadius: "50%", background: "#2563eb", display: "inline-block" }} />
              Fulfilled
            </span>
            <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ width: 12, height: 12, borderRadius: "50%", background: "#e5e7eb", display: "inline-block" }} />
              Remaining
            </span>
          </div>
        </div>

        <div className="chart-card">
          <div className="chart-header">
            <div className="chart-title">Carbon Intensity Trend</div>
            <div style={{ fontSize: "0.8rem", color: "#6b7280", marginTop: "4px" }}>Avg gCO₂eq/MJ per month ({year})</div>
          </div>
          {stats && stats.ghg_intensity_trend.length > 0 ? (
            <div style={{ width: "100%", height: 300, marginTop: "1rem" }}>
              <ResponsiveContainer>
                <LineChart data={stats.ghg_intensity_trend} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                  <XAxis dataKey="month" tick={{ fontSize: 12, fill: "#6b7280" }} />
                  <YAxis tick={{ fontSize: 12, fill: "#6b7280" }} domain={["auto", "auto"]} unit=" g" />
                  <Tooltip
                    formatter={(value: any) => [`${value} gCO₂eq/MJ`, "Avg GHG Intensity"]}
                    labelFormatter={(label) => `Month: ${label}`}
                  />
                  <Line type="monotone" dataKey="avg_ghg" stroke="#0088FE" strokeWidth={2} dot={{ r: 4, fill: "#0088FE" }} activeDot={{ r: 6 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="chart-placeholder" style={{ display: "flex", alignItems: "center", justifyContent: "center", height: 300, color: "#9ca3af" }}>
              No GHG intensity data available for {year}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
