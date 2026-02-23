import { Routes, Route, NavLink } from "react-router-dom";
import GlobalCommandCenter from "./pages/GlobalCommandCenter";
import ReconciliationView from "./pages/ReconciliationView";
import AuditExport from "./pages/AuditExport";
import Contracts from "./pages/Contracts";
import Deliveries from "./pages/Deliveries";
import Certificates from "./pages/Certificates";

function App() {
  return (
    <div className="app">
      <aside className="sidebar">
        <div className="logo">
          <div className="logo-icon">✈️</div>
          <div>
            <div className="logo-text">SAF Platform</div>
            <div className="logo-sub">FuelEU Aviation</div>
          </div>
        </div>

        <nav className="nav">
          <div className="nav-section">
            <div className="nav-label">Compliance</div>
            <NavLink
              to="/"
              end
              className={({ isActive }) =>
                "nav-item" + (isActive ? " active" : "")
              }
            >
              <span className="nav-icon">🌍</span>
              Global Command Center
            </NavLink>
            <NavLink
              to="/reconcile"
              className={({ isActive }) =>
                "nav-item" + (isActive ? " active" : "")
              }
            >
              <span className="nav-icon">🔗</span>
              Reconciliation View
            </NavLink>
            <NavLink
              to="/audit"
              className={({ isActive }) =>
                "nav-item" + (isActive ? " active" : "")
              }
            >
              <span className="nav-icon">📊</span>
              Audit Export
            </NavLink>
          </div>

          <div className="nav-section">
            <div className="nav-label">Data Management</div>
            <NavLink
              to="/contracts"
              className={({ isActive }) =>
                "nav-item" + (isActive ? " active" : "")
              }
            >
              <span className="nav-icon">📄</span>
              Contracts
            </NavLink>
            <NavLink
              to="/deliveries"
              className={({ isActive }) =>
                "nav-item" + (isActive ? " active" : "")
              }
            >
              <span className="nav-icon">🚚</span>
              Deliveries
              <span className="badge">3</span>
            </NavLink>
            <NavLink
              to="/certificates"
              className={({ isActive }) =>
                "nav-item" + (isActive ? " active" : "")
              }
            >
              <span className="nav-icon">🎫</span>
              Certificates
            </NavLink>
          </div>
        </nav>

        <div className="user-section">
          <div className="user-avatar">LH</div>
          <div className="user-info">
            <div className="user-name">Lufthansa Hub</div>
            <div className="user-role">Operations Manager</div>
            <div className="user-org">Frankfurt Airport (FRA)</div>
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <h1>SAF Compliance Cockpit</h1>
          <div className="topbar-actions">
            <button className="btn btn-secondary">
              <span>📅</span> Q1 2026
            </button>
            <button className="btn btn-primary">
              <span>📤</span> Upload Data
            </button>
          </div>
        </header>

        <main className="content">
          <Routes>
            <Route path="/" element={<GlobalCommandCenter />} />
            <Route path="/reconcile" element={<ReconciliationView />} />
            <Route path="/audit" element={<AuditExport />} />
            <Route path="/contracts" element={<Contracts />} />
            <Route path="/deliveries" element={<Deliveries />} />
            <Route path="/certificates" element={<Certificates />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}

export default App;

