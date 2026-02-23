export default function ReconciliationView() {
  return (
    <div>
      <div className="reconcile-grid">
        <div className="reconcile-card">
          <div className="reconcile-header">
            <div className="reconcile-icon" style={{ background: "#E3F0FF", color: "#0A4D8C" }}>
              📄
            </div>
            <div className="reconcile-title">Purchase Contracts</div>
          </div>
          <div className="reconcile-count">24</div>
          <div className="reconcile-label">Active contracts</div>
        </div>

        <div className="reconcile-card">
          <div className="reconcile-header">
            <div className="reconcile-icon" style={{ background: "#D4F4E8", color: "#1B7F5C" }}>
              🚚
            </div>
            <div className="reconcile-title">Deliveries</div>
          </div>
          <div className="reconcile-count">187</div>
          <div className="reconcile-label">Total deliveries</div>
        </div>

        <div className="reconcile-card">
          <div className="reconcile-header">
            <div className="reconcile-icon" style={{ background: "#E0E7FF", color: "#3730A3" }}>
              🎫
            </div>
            <div className="reconcile-title">Certificates</div>
          </div>
          <div className="reconcile-count">184</div>
          <div className="reconcile-label">PoS/PoC issued</div>
        </div>
      </div>
    </div>
  );
}

