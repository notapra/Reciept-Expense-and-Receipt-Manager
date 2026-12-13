import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';

export default function Audit() {
  const { currentOrg, canViewAudit } = useAuth();
  const [entries, setEntries] = useState([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!currentOrg || !canViewAudit) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const data = await api(`/api/orgs/${currentOrg.id}/audit?page=${page}&per_page=25`);
        if (!cancelled) {
          setEntries(data.entries || []);
          setPages(data.pages || 1);
          setError('');
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.status === 403 ? 'Only admins can view the audit log.' : err.message);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [currentOrg, page, canViewAudit]);

  if (!canViewAudit) {
    return (
      <div className="page">
        <h1>Audit Log</h1>
        <div className="alert alert-error">Only admins can view the audit log.</div>
      </div>
    );
  }

  return (
    <div className="page">
      <h1>Audit Log</h1>
      {error && <div className="alert alert-error">{error}</div>}
      {loading ? (
        <div className="loading">Loading…</div>
      ) : entries.length === 0 ? (
        <div className="empty-state">No audit entries yet.</div>
      ) : (
        <>
          <table className="data-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>User</th>
                <th>Action</th>
                <th>Record</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id}>
                  <td>{e.timestamp ? new Date(e.timestamp).toLocaleString() : '—'}</td>
                  <td>{e.user_email}</td>
                  <td>{e.action}</td>
                  <td>{e.record_type} #{e.record_id}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="pagination">
            <button type="button" className="btn btn-ghost btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Prev</button>
            <span>Page {page} of {pages}</span>
            <button type="button" className="btn btn-ghost btn-sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        </>
      )}
    </div>
  );
}
