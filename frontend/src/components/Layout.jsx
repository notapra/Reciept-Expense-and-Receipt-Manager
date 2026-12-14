import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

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
          {isAdmin && (
            <NavLink to="/app/approvals" className={navClass}>Approvals</NavLink>
          )}
          <NavLink
            to="/app/members"
            className={canManageMembers || role ? navClass : disabledClass}
          >
            Members
          </NavLink>
          {isAdmin && (
            <NavLink to="/app/categories" className={navClass}>Categories</NavLink>
          )}
          <NavLink
            to="/app/reports"
            className={canExport || canWrite ? navClass : disabledClass}
          >
            Reports
          </NavLink>
          {canViewAudit && (
            <NavLink to="/app/audit" className={navClass}>Audit Log</NavLink>
          )}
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
      </div>
    </div>
  );
}

export function PublicFooter() {
  return null;
}
