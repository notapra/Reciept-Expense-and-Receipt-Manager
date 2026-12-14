import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, formatMoney } from '../api';
import { useAuth } from '../context/AuthContext';
import StatusBadge from '../components/StatusBadge';
import ApproveRejectButtons from '../components/ApproveRejectButtons';

const API_BASE = import.meta.env.VITE_API_URL || '';

export default function ExpenseDetail() {
  const { id } = useParams();
  const { currentOrg, isAdmin, user, role } = useAuth();
  const [expense, setExpense] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  const load = async () => {
    if (!currentOrg) return;
    setLoading(true);
    try {
      const data = await api(`/api/orgs/${currentOrg.id}/expenses/${id}`);
      setExpense(data);
    } catch (err) {
      setError(err.status === 403 ? 'You do not have permission to view this expense.' : err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [currentOrg, id]);

  const approve = async () => {
    setBusy(true);
    try {
      const data = await api(`/api/orgs/${currentOrg.id}/expenses/${id}/approve`, { method: 'POST' });
      setExpense(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const reject = async (note) => {
    setBusy(true);
    try {
      const data = await api(`/api/orgs/${currentOrg.id}/expenses/${id}/reject`, {
        method: 'POST',
        body: { rejection_note: note },
      });
      setExpense(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const softDelete = async () => {
    if (!window.confirm('Soft-delete this expense?')) return;
    setBusy(true);
    try {
      await api(`/api/orgs/${currentOrg.id}/expenses/${id}`, { method: 'DELETE' });
      navigate('/app/expenses');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  if (loading) return <div className="loading">Loading…</div>;
  if (error && !expense) return <div className="alert alert-error">{error}</div>;
  if (!expense) return <div className="empty-state">Expense not found.</div>;

  const canDelete =
    (role === 'employee' && expense.submitted_by === user?.id && expense.status === 'pending') ||
    role === 'owner' ||
    role === 'admin';

  return (
    <div className="page">
      <p><Link to="/app/expenses">← Expenses</Link></p>
      <div className="page-header">
        <h1>{formatMoney(expense.amount_cents)}</h1>
        <StatusBadge status={expense.status} />
      </div>
      {error && <div className="alert alert-error">{error}</div>}

      <dl className="detail-list">
        <dt>Date</dt><dd>{expense.date}</dd>
        <dt>Vendor</dt><dd>{expense.vendor_name || '—'}</dd>
        <dt>Category</dt><dd>{expense.category_name || '—'}</dd>
        <dt>Submitter</dt><dd>{expense.submitter_email}</dd>
        <dt>Notes</dt><dd>{expense.notes || '—'}</dd>
        <dt>Personal</dt><dd>{expense.is_personal ? 'Yes' : 'No'}</dd>
        {expense.receipt_id && (
          <>
            <dt>Receipt</dt>
            <dd>
              <Link to={`/app/receipts/${expense.receipt_id}`}>
                View full receipt
              </Link>
            </dd>
          </>
        )}
        {expense.rejection_note && (
          <>
            <dt>Rejection note</dt>
            <dd>{expense.rejection_note}</dd>
          </>
        )}
      </dl>

      {(expense.has_image || expense.receipt_id) && (
        <p>
          <a
            href={
              expense.has_image || expense.receipt_id
                ? `${API_BASE}/api/orgs/${currentOrg.id}/expenses/${id}/image`
                : '#'
            }
            target="_blank"
            rel="noreferrer"
            className="btn btn-ghost"
          >
            View receipt image
          </a>
        </p>
      )}

      <div className="detail-actions">
        <ApproveRejectButtons
          isAdmin={isAdmin}
          status={expense.status}
          onApprove={approve}
          onReject={reject}
          busy={busy}
        />
        {canDelete && (
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={softDelete}>
            Delete
          </button>
        )}
      </div>
    </div>
  );
}
