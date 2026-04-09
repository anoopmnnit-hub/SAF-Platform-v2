import { Routes, Route, NavLink, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import Dashboard from "./pages/Dashboard";
import Export from "./pages/Export";
import Suppliers from "./pages/Suppliers";
import Certificates from "./pages/Certificates";
import Login from "./pages/Login";
import ProtectedRoute from "./components/ProtectedRoute";

interface UserInfo {
  id: number;
  email: string;
  full_name: string;
  organisation?: string;
  role: string;
}

function AppShell() {
  const navigate = useNavigate();
  const [user, setUser] = useState<UserInfo | null>(null);

  useEffect(() => {
    const stored = localStorage.getItem("user");
    if (stored) {
      try {
        setUser(JSON.parse(stored));
      } catch {
        setUser(null);
      }
    }
  }, []);

  function handleLogout() {
    localStorage.removeItem("access_token");
    localStorage.removeItem("user");
    navigate("/login", { replace: true });
  }

  // Initials from full_name
  const initials = user?.full_name
    ? user.full_name.split(" ").map((w) => w[0]).join("").toUpperCase().slice(0, 2)
    : "??";

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="logo">
          <div className="logo-icon">SAF</div>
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
              Dashboard
            </NavLink>
            <NavLink
              to="/export"
              className={({ isActive }) =>
                "nav-item" + (isActive ? " active" : "")
              }
            >
              Export
            </NavLink>
          </div>

          <div className="nav-section">
            <div className="nav-label">Data Management</div>
            <NavLink
              to="/suppliers"
              className={({ isActive }) =>
                "nav-item" + (isActive ? " active" : "")
              }
            >
              Suppliers
            </NavLink>
            <NavLink
              to="/certificates"
              className={({ isActive }) =>
                "nav-item" + (isActive ? " active" : "")
              }
            >
              Certificates
            </NavLink>
          </div>
        </nav>

        <div className="user-section">
          <div className="user-avatar">{initials}</div>
          <div className="user-info">
            <div className="user-name">{user?.full_name ?? "—"}</div>
            <div className="user-role" style={{ textTransform: "capitalize" }}>{user?.role ?? ""}</div>
            <div className="user-org">{user?.organisation ?? user?.email ?? ""}</div>
          </div>
          <button
            onClick={handleLogout}
            title="Sign out"
            style={{
              marginLeft: "auto",
              background: "none",
              border: "none",
              cursor: "pointer",
              color: "#64748b",
              fontSize: "1rem",
              padding: "0.25rem",
            }}
          >
            ⏻
          </button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar" style={{ minHeight: "40px" }}>
          {/* Topbar cleared as requested, dynamic controls moved to pages */}
        </header>

        <main className="content">
          <Routes>
            <Route path="/" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
            <Route path="/export" element={<ProtectedRoute><Export /></ProtectedRoute>} />
            <Route path="/suppliers" element={<ProtectedRoute><Suppliers /></ProtectedRoute>} />
            <Route path="/certificates" element={<ProtectedRoute><Certificates /></ProtectedRoute>} />
          </Routes>
        </main>
      </div>
    </div>
  );
}

function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/*" element={<AppShell />} />
    </Routes>
  );
}

export default App;
