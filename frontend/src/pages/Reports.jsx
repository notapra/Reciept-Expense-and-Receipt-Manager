import { useEffect, useState } from 'react';
import { api, formatMoney } from '../api';
import { useAuth } from '../context/AuthContext';

export default function Reports() {
  const { currentOrg, canExport } = useAuth();
  const [year, setYear] = useState(new Date().getFullYear());
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!currentOrg) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const data = await api(`/api/orgs/${currentOrg.id}/summary?year=${year}`);
        if (!cancelled) {
          setSummary(data);
          setError('');
        }
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [currentOrg, year]);

  const downloadCsv = async () => {
    setError('');
    try {
      const blob = await api(`/api/orgs/${currentOrg.id}/export.csv?year=${year}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `expenses_${year}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || 'Export failed — accountants, admins, and owners only.');
    }
  };

  return (
    <div className="page">
      <div className="page-header">
        <h1>Reports</h1>
        <div className="inline-form">
          <label>
            Year
            <input
              type="number"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              min={2000}
              max={2100}
            />
          </label>
          {canExport && (
            <button type="button" className="btn btn-primary" onClick={downloadCsv}>
              Download CSV
            </button>
          )}
        </div>
      </div>
      {!canExport && (
        <p className="muted">CSV export is available to owners, admins, and accountants.</p>
      )}
      {error && <div className="alert alert-error">{error}</div>}
      {loading ? (
        <div className="loading">Loading…</div>
      ) : summary ? (
        <>
          <h2>By category</h2>
          {summary.by_category?.length ? (
            <table className="data-table">
              <thead>
                <tr><th>Category</th><th>Total</th></tr>
              </thead>
              <tbody>
                {summary.by_category.map((c) => (
                  <tr key={c.category}>
                    <td>{c.category}</td>
                    <td>{formatMoney(c.total_cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="muted">No data for {year}.</p>
          )}

          <h2>By month</h2>
          {summary.by_month?.length ? (
            <table className="data-table">
              <thead>
                <tr><th>Month</th><th>Total</th></tr>
              </thead>
              <tbody>
                {summary.by_month
                  .slice()
                  .sort((a, b) => a.month - b.month)
                  .map((m) => (
                    <tr key={m.month}>
                      <td>{m.month}</td>
                      <td>{formatMoney(m.total_cents)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          ) : (
            <p className="muted">No monthly data.</p>
          )}

          <h2>By status</h2>
          <ul className="simple-list">
            {(summary.by_status || []).map((s) => (
              <li key={s.status}>
                <span>{s.status} ({s.count})</span>
                <strong>{formatMoney(s.total_cents)}</strong>
              </li>
            ))}
          </ul>
          <p>Pending count: <strong>{summary.pending_count}</strong></p>
        </>
      ) : null}
    </div>
  );
}
