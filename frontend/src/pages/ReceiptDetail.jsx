import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, formatMoney } from '../api';
import { useAuth } from '../context/AuthContext';
import StatusBadge from '../components/StatusBadge';

const API_BASE = import.meta.env.VITE_API_URL || '';

export default function ReceiptDetail() {
  const { id } = useParams();
  const { currentOrg } = useAuth();
  const [receipt, setReceipt] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!currentOrg) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const data = await api(`/api/orgs/${currentOrg.id}/receipts/${id}`);
        if (!cancelled) {
          setReceipt(data);
          setError('');
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.message || 'Could not load receipt.');
          setReceipt(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [currentOrg, id]);

  if (loading) return <div className="loading">Loading…</div>;
  if (error && !receipt) return <div className="alert alert-error">{error}</div>;
  if (!receipt) return <div className="empty-state">Receipt not found.</div>;

  const items = receipt.items || [];

  return (
    <div className="page">
      <p><Link to="/app/expenses">← Expenses</Link></p>
      <div className="page-header">
        <div>
          <h1>{receipt.vendor_name || 'Receipt'}</h1>
          <p className="muted">
            {receipt.date} · {receipt.item_count} item{receipt.item_count === 1 ? '' : 's'}
          </p>
        </div>
        <StatusBadge status={receipt.status} />
      </div>
      {error && <div className="alert alert-error">{error}</div>}

      <div className="stat-row">
        <div className="stat">
          <span className="stat-label">Receipt total</span>
          <span className="stat-value">{formatMoney(receipt.amount_cents || 0)}</span>
        </div>
        {receipt.tax_total_cents != null && (
          <div className="stat">
            <span className="stat-label">Tax</span>
            <span className="stat-value">{formatMoney(receipt.tax_total_cents)}</span>
          </div>
        )}
        <div className="stat">
          <span className="stat-label">Submitter</span>
          <span className="stat-value" style={{ fontSize: '1rem' }}>
            {receipt.submitter_email || '—'}
          </span>
        </div>
      </div>

      {receipt.has_image && (
        <p>
          <a
            href={`${API_BASE}/api/orgs/${currentOrg.id}/receipts/${id}/image`}
            target="_blank"
            rel="noreferrer"
            className="btn btn-ghost"
          >
            View receipt image
          </a>
        </p>
      )}

      <h2>Line items</h2>
      {items.length === 0 ? (
        <div className="empty-state">No line items on this receipt.</div>
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Category</th>
              <th>Type</th>
              <th>Amount</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td>
                  <Link to={`/app/expenses/${item.id}`}>{item.notes || 'Item'}</Link>
                </td>
                <td>{item.category_name || '—'}</td>
                <td>{item.is_personal ? 'Personal' : 'Business'}</td>
                <td>{formatMoney(item.amount_cents)}</td>
                <td><StatusBadge status={item.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
