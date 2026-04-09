import { useState, FormEvent } from "react";

const API = import.meta.env.VITE_API_BASE_URL ?? "";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch(`${API}/api/v1/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail ?? "Login failed. Please check your credentials.");
      }
      const data = await res.json();
      localStorage.setItem("access_token", data.access_token);
      localStorage.setItem("user", JSON.stringify(data.user));
      // Redirect to home
      window.location.href = "/";
    } catch (err: any) {
      setError(err.message ?? "An unexpected error occurred.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={styles.page}>
      {/* Background gradient blobs */}
      <div style={styles.blobTop} />
      <div style={styles.blobBottom} />

      <div style={styles.card}>
        {/* Logo */}
        <div style={styles.logoRow}>
          <div style={styles.logoIcon}>SAF</div>
          <div>
            <div style={styles.logoTitle}>SAF Platform</div>
            <div style={styles.logoSub}>FuelEU Aviation</div>
          </div>
        </div>

        <h1 style={styles.heading}>Welcome back</h1>
        <p style={styles.subheading}>Sign in to your compliance workspace</p>

        <form onSubmit={handleSubmit} style={styles.form}>
          <div style={styles.field}>
            <label htmlFor="email" style={styles.label}>Email address</label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@yourcompany.com"
              style={styles.input}
            />
          </div>

          <div style={styles.field}>
            <label htmlFor="password" style={styles.label}>Password</label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              style={styles.input}
            />
          </div>

          {error && (
            <div style={styles.errorBox}>
              <span style={styles.errorIcon}>⚠</span> {error}
            </div>
          )}

          <button
            id="login-submit"
            type="submit"
            disabled={loading}
            style={{ ...styles.button, ...(loading ? styles.buttonDisabled : {}) }}
          >
            {loading ? "Signing in…" : "Sign in →"}
          </button>
        </form>

        <p style={styles.footer}>
          SAF Platform · <span style={{ color: "#6b7280" }}>traceon.co</span>
        </p>
      </div>
    </div>
  );
}

// ── Inline styles (no Tailwind dependency) ────────────────────────────────────

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: "100vh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "linear-gradient(135deg, #0f172a 0%, #1e293b 60%, #0f172a 100%)",
    position: "relative",
    overflow: "hidden",
    fontFamily: "'Inter', 'Segoe UI', system-ui, sans-serif",
  },
  blobTop: {
    position: "absolute",
    top: "-10rem",
    right: "-10rem",
    width: "30rem",
    height: "30rem",
    borderRadius: "50%",
    background: "radial-gradient(circle, rgba(99,102,241,0.15) 0%, transparent 70%)",
    pointerEvents: "none",
  },
  blobBottom: {
    position: "absolute",
    bottom: "-8rem",
    left: "-8rem",
    width: "24rem",
    height: "24rem",
    borderRadius: "50%",
    background: "radial-gradient(circle, rgba(16,185,129,0.12) 0%, transparent 70%)",
    pointerEvents: "none",
  },
  card: {
    position: "relative",
    zIndex: 1,
    background: "rgba(255,255,255,0.04)",
    border: "1px solid rgba(255,255,255,0.10)",
    backdropFilter: "blur(20px)",
    borderRadius: "1.5rem",
    padding: "2.5rem",
    width: "100%",
    maxWidth: "420px",
    boxShadow: "0 25px 50px rgba(0,0,0,0.5)",
  },
  logoRow: {
    display: "flex",
    alignItems: "center",
    gap: "0.75rem",
    marginBottom: "2rem",
  },
  logoIcon: {
    width: "2.5rem",
    height: "2.5rem",
    borderRadius: "0.6rem",
    background: "linear-gradient(135deg, #6366f1, #8b5cf6)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: "#fff",
    fontWeight: 700,
    fontSize: "0.75rem",
    letterSpacing: "0.05em",
  },
  logoTitle: {
    color: "#f1f5f9",
    fontWeight: 700,
    fontSize: "1rem",
  },
  logoSub: {
    color: "#64748b",
    fontSize: "0.7rem",
    marginTop: "0.1rem",
  },
  heading: {
    color: "#f1f5f9",
    fontSize: "1.6rem",
    fontWeight: 700,
    margin: "0 0 0.4rem",
  },
  subheading: {
    color: "#94a3b8",
    fontSize: "0.9rem",
    margin: "0 0 2rem",
  },
  form: {
    display: "flex",
    flexDirection: "column",
    gap: "1.25rem",
  },
  field: {
    display: "flex",
    flexDirection: "column",
    gap: "0.4rem",
  },
  label: {
    color: "#cbd5e1",
    fontSize: "0.8rem",
    fontWeight: 500,
  },
  input: {
    background: "rgba(255,255,255,0.06)",
    border: "1px solid rgba(255,255,255,0.12)",
    borderRadius: "0.6rem",
    color: "#f1f5f9",
    fontSize: "0.9rem",
    padding: "0.65rem 0.9rem",
    outline: "none",
    transition: "border-color 0.2s",
  },
  errorBox: {
    background: "rgba(239,68,68,0.12)",
    border: "1px solid rgba(239,68,68,0.30)",
    borderRadius: "0.5rem",
    color: "#fca5a5",
    fontSize: "0.85rem",
    padding: "0.6rem 0.9rem",
  },
  errorIcon: {
    marginRight: "0.4rem",
  },
  button: {
    background: "linear-gradient(135deg, #6366f1, #8b5cf6)",
    border: "none",
    borderRadius: "0.65rem",
    color: "#fff",
    cursor: "pointer",
    fontSize: "0.95rem",
    fontWeight: 600,
    padding: "0.75rem",
    transition: "opacity 0.2s, transform 0.15s",
    marginTop: "0.25rem",
  },
  buttonDisabled: {
    opacity: 0.6,
    cursor: "not-allowed",
  },
  footer: {
    color: "#475569",
    fontSize: "0.75rem",
    textAlign: "center",
    marginTop: "1.75rem",
  },
};
