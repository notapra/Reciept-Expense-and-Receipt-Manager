import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const DISCLAIMER =
  'ReceiptWise organizes records and does not provide tax or legal advice.';

export default function Layout() {
  const {
    user, currentOrg, memberships, selectOrg, role,
    isAdmin, canWrite, canExport, canManageMembers, canViewAudit, logout,
  } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const navClass = ({ isActive }) => (isActive ? 'nav-link active' : 'nav-link');
  const disabledClass = 'nav-link nav-disabled';

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <Link to="/app">ReceiptWise</Link>
        </div>
        <nav>
          <NavLink to="/app" end className={navClass}>Dashboard</NavLink>
          <NavLink to="/app/expenses" className={navClass}>Expenses</NavLink>
          <NavLink
            to="/app/approvals"
            className={isAdmin ? navClass : disabledClass}
            title={!isAdmin ? 'Admin only' : undefined}
            onClick={(e) => { if (!isAdmin) e.preventDefault(); }}
          >
            Approvals
          </NavLink>
          <NavLink
            to="/app/members"
            className={canManageMembers || role ? navClass : disabledClass}
          >
            Members
          </NavLink>
          <NavLink
            to="/app/categories"
            className={isAdmin ? navClass : disabledClass}
            title={!isAdmin ? 'Admin only' : undefined}
            onClick={(e) => { if (!isAdmin) e.preventDefault(); }}
          >
            Categories
          </NavLink>
          <NavLink
            to="/app/reports"
            className={canExport || canWrite ? navClass : disabledClass}
          >
            Reports
          </NavLink>
          <NavLink
            to="/app/audit"
            className={canViewAudit ? navClass : disabledClass}
            title={!canViewAudit ? 'Admin only' : undefined}
            onClick={(e) => { if (!canViewAudit) e.preventDefault(); }}
          >
            Audit Log
          </NavLink>
        </nav>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-org">
            {memberships.length > 1 ? (
              <select
                value={currentOrg?.id || ''}
                onChange={(e) => {
                  const org = memberships.find((m) => m.id === Number(e.target.value));
                  if (org) selectOrg(org);
                }}
              >
                {memberships.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            ) : (
              <strong>{currentOrg?.name || 'No organization'}</strong>
            )}
            {role && <span className={`role-badge role-${role}`}>{role}</span>}
          </div>
          <div className="topbar-user">
            <span className="user-email">{user?.email}</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={handleLogout}>
              Log out
            </button>
          </div>
        </header>

        <main className="content">
          <Outlet />
        </main>

        <footer className="app-footer">{DISCLAIMER}</footer>
      </div>
    </div>
  );
}

export function PublicFooter() {
  return <footer className="public-footer">{DISCLAIMER}</footer>;
}
