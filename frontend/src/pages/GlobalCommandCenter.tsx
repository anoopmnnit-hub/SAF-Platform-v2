export default function GlobalCommandCenter() {
  return (
    <div>
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Annual SAF Mandate</div>
          <div className="kpi-value">67%</div>
          <div className="kpi-trend up">
            <span>↗️</span> +12% vs Q4 2025
          </div>
          <div className="kpi-sub">Target: 2% by Dec 2026</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">Certified Volume (t)</div>
          <div className="kpi-value">8,450</div>
          <div className="kpi-trend up">
            <span>✅</span> On track
          </div>
          <div className="kpi-sub">12,600t total target</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">Unlinked Deliveries</div>
          <div className="kpi-value">3</div>
          <div className="kpi-trend down">
            <span>⚠️</span> Requires attention
          </div>
          <div className="kpi-sub">Missing PoS certificates</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">Avg GHG Intensity</div>
          <div className="kpi-value">22.4</div>
          <div className="kpi-trend up">
            <span>✅</span> Below threshold
          </div>
          <div className="kpi-sub">gCO₂/MJ (RED II: &lt;65)</div>
        </div>
      </div>

      <div className="chart-grid">
        <div className="chart-card">
          <div className="chart-header">
            <div className="chart-title">📈 Mandate Fulfillment Progress</div>
          </div>
          <div className="radial-chart">
            <div className="radial-inner">
              <div className="radial-pct">67%</div>
              <div className="radial-label">Completed</div>
            </div>
          </div>
        </div>

        <div className="chart-card">
          <div className="chart-header">
            <div className="chart-title">📉 Carbon Intensity Trend</div>
          </div>
          <div className="chart-placeholder">
            Line chart: gCO₂/MJ over time
            <br />
            <br />
            Jan: 24.2 gCO₂/MJ
            <br />
            Feb: 22.4 gCO₂/MJ
            <br />
            Trend: ↘️ Improving
          </div>
        </div>
      </div>
    </div>
  );
}

