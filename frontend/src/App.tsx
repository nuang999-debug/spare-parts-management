import { BrowserRouter, Routes, Route } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "./auth/AuthContext";
import ProtectedRoute from "./components/ProtectedRoute";
import AppShell from "./components/AppShell";
import Login from "./pages/Login";
import ChangePassword from "./pages/ChangePassword";
import PlanningPage from "./pages/PlanningPage";
import Import from "./pages/admin/Import";
import PackingRules from "./pages/admin/PackingRules";
import Users from "./pages/admin/Users";
import LoginHistory from "./pages/audit/LoginHistory";
import EditHistory from "./pages/audit/EditHistory";
import "./App.css";
import "./redesign.css";
import "./themes.css";

const queryClient = new QueryClient();
// The full items list is ~12 MB, so don't re-download it on every window focus or page switch.
// Every edit in this app (PR QTY, clear PR, imports, packing rules) already refreshes it explicitly;
// the 30-minute staleness only matters for changes made by someone else on another machine.
queryClient.setQueryDefaults(["items"], { staleTime: 30 * 60 * 1000, retry: 1 });

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route element={<ProtectedRoute />}>
              <Route path="/change-password" element={<ChangePassword />} />
              <Route element={<AppShell />}>
                <Route path="/" element={<PlanningPage />} />
                <Route element={<ProtectedRoute requireRole="ADMIN" />}>
                  <Route path="/admin/import" element={<Import />} />
                  <Route path="/admin/packing-rules" element={<PackingRules />} />
                  <Route path="/admin/users" element={<Users />} />
                  <Route path="/audit/login-history" element={<LoginHistory />} />
                  <Route path="/audit/edit-history" element={<EditHistory />} />
                </Route>
              </Route>
            </Route>
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
