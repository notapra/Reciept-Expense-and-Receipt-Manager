import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import Landing from './pages/Landing';
import Login from './pages/Login';
import Signup from './pages/Signup';
import Setup from './pages/Setup';
import Dashboard from './pages/Dashboard';
import Expenses from './pages/Expenses';
import ExpenseDetail from './pages/ExpenseDetail';
import ReceiptReview from './pages/ReceiptReview';
import ReceiptDetail from './pages/ReceiptDetail';
import Approvals from './pages/Approvals';
import Members from './pages/Members';
import Categories from './pages/Categories';
import Reports from './pages/Reports';
import Audit from './pages/Audit';
import NotFound, { Forbidden } from './pages/NotFound';

function PrivateRoute({ children }) {
  const { user, loading, memberships } = useAuth();
  if (loading) return <div className="loading-screen">Loading…</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (!memberships?.length && window.location.pathname !== '/setup') {
    return <Navigate to="/setup" replace />;
  }
  return children;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/signup" element={<Signup />} />
      <Route
        path="/setup"
        element={
          <PrivateRoute>
            <Setup />
          </PrivateRoute>
        }
      />
      <Route
        path="/app"
        element={
          <PrivateRoute>
            <Layout />
          </PrivateRoute>
        }
      >
        <Route index element={<Dashboard />} />
        <Route path="expenses" element={<Expenses />} />
        <Route path="expenses/receipt-review" element={<ReceiptReview />} />
        <Route path="expenses/:id" element={<ExpenseDetail />} />
        <Route path="receipts/:id" element={<ReceiptDetail />} />
        <Route path="approvals" element={<Approvals />} />
        <Route path="members" element={<Members />} />
        <Route path="categories" element={<Categories />} />
        <Route path="reports" element={<Reports />} />
        <Route path="audit" element={<Audit />} />
      </Route>
      <Route path="/403" element={<Forbidden />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  );
}
