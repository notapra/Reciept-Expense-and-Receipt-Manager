import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, formatMoney } from '../api';
import { useAuth } from '../context/AuthContext';
import { getSocket } from '../socket';
import StatusBadge from '../components/StatusBadge';
import ApproveRejectButtons from '../components/ApproveRejectButtons';

export default function Approvals() {
  const { currentOrg, isAdmin, user } = useAuth();
  const [expenses, setExpenses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    if (!currentOrg) return;
    setLoading(true);
    try {
      // Ungrouped line items — approve/reject must use expense ids, not receipt ids
      const data = await api(
        `/api/orgs/${currentOrg.id}/expenses?status=pending&per_page=50&group_by_receipt=0`,
      );
      setExpenses(data.expenses || []);
      setError('');
    } catch (err) {
      setError(err.status === 403 ? 'Only admins can view the approvals queue.' : err.message);
    } finally {
      setLoading(false);
    }
  }, [currentOrg]);

  useEffect(() => { load(); }, [load]);

  // Live updates via Socket.IO
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    const onSubmitted = (payload) => {
      if (payload.org_id !== currentOrg?.id) return;
      setExpenses((prev) => {
        if (prev.some((e) => e.id === payload.id)) return prev;
        return [
          {
            id: payload.id,
            amount_cents: payload.amount_cents,
            status: payload.status,
            submitted_by: payload.submitted_by,
            submitter_email: payload.submitter_email,
            date: payload.date,
            vendor_name: null,
            category_name: null,
            notes: payload.notes || null,
            receipt_id: payload.receipt_id || null,
            type: 'expense',
          },
          ...prev,
        ];
      });
    };

    const onUpdated = (payload) => {
      if (payload.org_id !== currentOrg?.id) return;
      if (payload.status !== 'pending') {
        setExpenses((prev) => prev.filter((e) => e.id !== payload.id));
      }
    };

    socket.on('expense_submitted', onSubmitted);
    socket.on('expense_updated', onUpdated);
    return () => {
      socket.off('expense_submitted', onSubmitted);
      socket.off('expense_updated', onUpdated);
    };
  }, [currentOrg?.id]);

  const approve = async (id) => {
    setBusyId(id);
    try {
      await api(`/api/orgs/${currentOrg.id}/expenses/${id}/approve`, { method: 'POST' });
      setExpenses((prev) => prev.filter((e) => e.id !== id));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const reject = async (id, note) => {
    setBusyId(id);
    try {
      await api(`/api/orgs/${currentOrg.id}/expenses/${id}/reject`, {
        method: 'POST',
        body: { rejection_note: note },
      });
      setExpenses((prev) => prev.filter((e) => e.id !== id));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  if (!isAdmin) {
    return (
      <div className="page">
        <h1>Approvals</h1>
        <div className="alert alert-error">Only admins can approve expenses.</div>
      </div>
    );
  }

  return (
    <div className="page">
      <h1>Approvals</h1>
      <p className="muted">
        Pending line items — you cannot approve your own submissions.
      </p>
      {error && <div className="alert alert-error">{error}</div>}
      {loading ? (
        <div className="loading">Loading…</div>
      ) : expenses.length === 0 ? (
        <div className="empty-state">No pending expenses. You&apos;re caught up.</div>
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Submitter</th>
              <th>Vendor / Item</th>
              <th>Amount</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {expenses.map((e) => {
              const isOwn = user?.id != null && e.submitted_by === user.id;
              const vendorItem = [e.vendor_name, e.notes].filter(Boolean).join(' · ') || '—';
              return (
                <tr key={e.id}>
                  <td><Link to={`/app/expenses/${e.id}`}>{e.date}</Link></td>
                  <td>
                    {e.submitter_email}
                    {isOwn ? <span className="muted"> (you)</span> : null}
                  </td>
                  <td>
                    {e.receipt_id ? (
                      <Link to={`/app/receipts/${e.receipt_id}`}>{vendorItem}</Link>
                    ) : (
                      vendorItem
                    )}
                  </td>
                  <td>{formatMoney(e.amount_cents)}</td>
                  <td><StatusBadge status={e.status} /></td>
                  <td>
                    {isOwn ? (
                      <span className="muted" title="Cannot approve your own expense">
                        Own expense
                      </span>
                    ) : (
                      <ApproveRejectButtons
                        isAdmin={isAdmin}
                        status={e.status}
                        onApprove={() => approve(e.id)}
                        onReject={(note) => reject(e.id, note)}
                        busy={busyId === e.id}
                      />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
