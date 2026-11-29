import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { useState } from 'react';
import { AuthProvider } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { NotificationProvider } from './context/NotificationContext';
import ProtectedRoute from './routes/ProtectedRoute';
import Layout from './components/layout/Layout';
import Login from './pages/auth/Login';
import UiSandbox from './pages/sandbox/UISandbox';
import FarmList from './pages/farms/FarmList';
import FarmForm from './pages/farms/FarmForm';
import DiseaseLibrary from './pages/Diseases/DiseaseLibrary';
import DiseaseReports from './pages/reports/DiseaseReports';
import ReportDetail from './pages/reports/ReportDetail';
import OutbreakAlerts from './pages/outbreaks/OutbreakAlerts';
import Dashboard from './pages/dashboard/Dashboard';
import DiseaseMap from './pages/map/DiseaseMap';
import ComplianceLogs from './pages/compliance/ComplianceLogs';
import BarangayManagement from './pages/admin/BarangayManagement';
import UserManagement from './pages/admin/UserManagement';
import SmsGateway from './pages/admin/SmsGateway';
import AuditLogs from './pages/admin/AuditLogs';
import FarmerPortal from './pages/farmer/FarmerPortal';
import SplashScreen from './components/shared/SplashScreen';

// ---------------------------------------------------------------------------
// Temporary placeholder pages — replaced in Phase 5+ with real components
// ---------------------------------------------------------------------------
function PlaceholderPage({ name }) {
  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      height: '100%',
      gap: '0.5rem',
      color: 'var(--color-text-muted)',
      fontFamily: 'var(--font-body)',
    }}>
      <p style={{ fontSize: 'var(--text-xl)', fontWeight: 700, color: 'var(--color-text-primary)' }}>{name}</p>
      <p style={{ fontSize: 'var(--text-sm)' }}>Coming in a future phase.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// App — root router shell
// ---------------------------------------------------------------------------
function App() {
  const [splashDone, setSplashDone] = useState(() => sessionStorage.getItem('splashDone') === '1');

  const handleSplashFinish = () => {
    sessionStorage.setItem('splashDone', '1');
    setSplashDone(true);
  };

  return (
    <ThemeProvider>
    <AuthProvider>
    <NotificationProvider>
      {!splashDone && <SplashScreen onFinish={handleSplashFinish} />}
      <Router>
        <Routes>
          {/* Public routes */}
          <Route path="/login" element={<Login />} />

          {/* Protected routes — any authenticated user */}
          <Route element={<ProtectedRoute />}>
            {/* Layout wraps all inner protected pages with Sidebar + Navbar */}
            <Route element={<Layout />}>
              <Route path="/dashboard"      element={<Dashboard />} />
              <Route path="/farmer-portal"  element={<FarmerPortal />} />
              <Route path="/farms"          element={<FarmList />} />
              <Route path="/farms/new"      element={<FarmForm />} />
              <Route path="/farms/:id/edit" element={<FarmForm />} />
              <Route path="/diseases"       element={<DiseaseLibrary />} />
              <Route path="/reports"        element={<DiseaseReports />} />
              <Route path="/reports/:id"    element={<ReportDetail />} />
              <Route path="/outbreaks"      element={<OutbreakAlerts />} />
              <Route path="/map"            element={<DiseaseMap />} />
              <Route path="/compliance"            element={<ComplianceLogs />} />
              <Route path="/analytics"             element={<Navigate to="/dashboard" replace />} />

              {/* Settings & Audit Logs — no longer behind AdminLayout (Phase 10 pivot) */}
              <Route path="/settings"           element={<Navigate to="/settings/users" replace />} />
              <Route path="/settings/barangays" element={<BarangayManagement />} />
              <Route path="/settings/users"     element={<UserManagement />} />
              <Route path="/settings/sms"       element={<SmsGateway />} />
              <Route path="/logs"               element={<AuditLogs />} />

              {/* Legacy admin redirects — preserve deep-links from bookmarks/external refs */}
              <Route path="/admin/settings" element={<Navigate to="/settings/users" replace />} />
              <Route path="/admin/logs"     element={<Navigate to="/logs" replace />} />
              <Route path="/admin"          element={<Navigate to="/settings/users" replace />} />

              {/* Phase 4 sandbox — remove after verification */}
              <Route path="/ui-sandbox" element={<UiSandbox />} />
            </Route>
          </Route>

          {/* Fallback — redirect root to dashboard (ProtectedRoute handles auth check) */}
          <Route path="/" element={<Navigate to="/dashboard" replace />} />

          {/* 404 — catch all unknown paths */}
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </Router>
    </NotificationProvider>
    </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
