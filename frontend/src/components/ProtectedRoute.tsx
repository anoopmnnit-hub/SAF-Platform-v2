import { Navigate } from "react-router-dom";

/**
 * ProtectedRoute
 * --------------
 * Wraps routes that require authentication.
 * If no valid token is found in localStorage, redirects to /login.
 */
export default function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const token = localStorage.getItem("access_token");
  if (!token) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}
