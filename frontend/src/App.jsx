import { Suspense, lazy } from 'react';
import { BrowserRouter, HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext';

const Router = typeof window !== 'undefined' && window.location.protocol === 'file:'
  ? HashRouter
  : BrowserRouter;

// Pages & Components
import Sidebar from './components/Sidebar';

const Login = lazy(() => import('./pages/Login'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const CustomerDetails = lazy(() => import('./pages/CustomerDetails'));
const Reports = lazy(() => import('./pages/Reports'));
const UploadPage = lazy(() => import('./pages/UploadPage'));
const MonthlyCustomerDirectory = lazy(() => import('./pages/MonthlyCustomerDirectory'));
const PaymentControlCenter = lazy(() => import('./pages/PaymentControlCenter'));
const Admin = lazy(() => import('./pages/Admin'));

const RouteLoader = () => (
  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '60vh', color: '#64748B', fontSize: '0.9rem', fontWeight: 500 }}>
    Loading view...
  </div>
);

const ProtectedLayout = ({ children }) => {
  const { user } = useAuth();
  
  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return (
    <div className="app-container">
      <Sidebar />
      <main className="main-content">
        {children}
      </main>
    </div>
  );
};

const RoleGuard = ({ allowedRoles, children }) => {
  const { user } = useAuth();

  if (!user || !allowedRoles.includes(user.role)) {
    return <Navigate to="/" replace />;
  }

  return children;
};

const App = () => {
  const { user } = useAuth();

  return (
    <Router>
      <Suspense fallback={<RouteLoader />}>
        <Routes>
        {/* Public Routes */}
        <Route 
          path="/login" 
          element={user ? <Navigate to="/" replace /> : <Login />} 
        />

        {/* Private Protected Routes */}
        <Route 
          path="/" 
          element={
            <ProtectedLayout>
              <Dashboard />
            </ProtectedLayout>
          } 
        />
        <Route 
          path="/customers" 
          element={
            <ProtectedLayout>
              <RoleGuard allowedRoles={['ADMIN', 'OFFICER']}>
                <CustomerDetails />
              </RoleGuard>
            </ProtectedLayout>
          } 
        />
        <Route 
          path="/reports" 
          element={
            <ProtectedLayout>
              <RoleGuard allowedRoles={['ADMIN', 'OFFICER']}>
                <Reports />
              </RoleGuard>
            </ProtectedLayout>
          } 
        />
        
        {/* Billing Officer & Admin Only */}
        <Route 
          path="/upload" 
          element={
            <ProtectedLayout>
              <RoleGuard allowedRoles={['ADMIN', 'OFFICER']}>
                <UploadPage />
              </RoleGuard>
            </ProtectedLayout>
          } 
        />

        <Route 
          path="/monthly-directory" 
          element={
            <ProtectedLayout>
              <RoleGuard allowedRoles={['ADMIN', 'OFFICER']}>
                <MonthlyCustomerDirectory />
              </RoleGuard>
            </ProtectedLayout>
          } 
        />

        {/* Payment Control Center */}
        <Route 
          path="/payments" 
          element={
            <ProtectedLayout>
              <RoleGuard allowedRoles={['ADMIN', 'OFFICER']}>
                <PaymentControlCenter />
              </RoleGuard>
            </ProtectedLayout>
          } 
        />
        <Route path="/payment-control" element={<Navigate to="/payments" replace />} />
        <Route path="/import-approvals" element={<Navigate to="/admin?tab=approvals" replace />} />

        {/* Admin Only */}
        <Route 
          path="/admin" 
          element={
            <ProtectedLayout>
              <RoleGuard allowedRoles={['ADMIN']}>
                <Admin />
              </RoleGuard>
            </ProtectedLayout>
          } 
        />

        {/* Catch-all Redirect */}
        <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </Router>
  );
};

export default App;
