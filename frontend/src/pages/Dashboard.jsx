import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, formatMoney } from '../api';
import { useAuth } from '../context/AuthContext';
import StatusBadge from '../components/StatusBadge';

export default function Dashboard() {
  const { currentOrg, isAdmin } = useAuth();
  const [summary, setSummary] = useState(null);
  const [recent, setRecent] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const year = new Date().getFullYear();

  useEffect(() => {
    if (!currentOrg) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError('');
      try {
        const [sum, exp] = await Promise.all([
          api(`/api/orgs/${currentOrg.id}/summary?year=${year}`),
          api(`/api/orgs/${currentOrg.id}/expenses?per_page=5`),
        ]);
        if (!cancelled) {
          setSummary(sum);
          setRecent(exp.expenses || []);
        }
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [currentOrg, year]);

  if (!currentOrg) {
    return (
      <div className="empty-state">
        <p>No organization selected.</p>
        <Link to="/setup" className="btn btn-primary">Create or join an org</Link>
      </div>
    );
  }

  if (loading) return <div className="loading">Loading dashboard…</div>;
  if (error) return <div className="alert alert-error">{error}</div>;

  const approved = summary?.by_status?.find((s) => s.status === 'approved');

  return (
    <div className="page">
      <h1>Dashboard</h1>
      <p className="muted">{currentOrg.name} · {year}</p>

      <div className="stat-row">
        <div className="stat">
          <span className="stat-label">Pending</span>
          <span className="stat-value">{summary?.pending_count ?? 0}</span>
        </div>
        <div className="stat">
          <span className="stat-label">Approved total</span>
          <span className="stat-value">{formatMoney(approved?.total_cents || 0)}</span>
        </div>
        {isAdmin && summary?.pending_count > 0 && (
          <Link to="/app/approvals" className="btn btn-primary">Review approvals</Link>
        )}
      </div>

      <h2>By category</h2>
      {summary?.by_category?.length ? (
        <ul className="simple-list">
          {summary.by_category.map((c) => (
            <li key={c.category}>
              <span>{c.category}</span>
              <strong>{formatMoney(c.total_cents)}</strong>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No expenses yet this year.</p>
      )}

      <h2>Recent expenses</h2>
      {recent.length === 0 ? (
        <p className="muted">No expenses yet. <Link to="/app/expenses">Add one</Link></p>
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Vendor</th>
              <th>Amount</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {recent.map((e) => (
              <tr key={e.id}>
                <td><Link to={`/app/expenses/${e.id}`}>{e.date}</Link></td>
                <td>{e.vendor_name || '—'}</td>
                <td>{formatMoney(e.amount_cents)}</td>
                <td><StatusBadge status={e.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
