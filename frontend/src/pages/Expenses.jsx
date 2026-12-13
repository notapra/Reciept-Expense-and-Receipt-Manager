import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, formatMoney } from '../api';
import { useAuth } from '../context/AuthContext';
import StatusBadge from '../components/StatusBadge';

const emptyForm = {
  amount: '',
  date: '',
  vendor: '',
  category_id: '',
  notes: '',
  // '' = unselected (after scan null); 'personal' | 'business'
  classification: '',
};

export default function Expenses() {
  const { currentOrg, canWrite } = useAuth();
  const [expenses, setExpenses] = useState([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [filters, setFilters] = useState({
    start: '', end: '', category_id: '', vendor: '', status: '',
  });
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [image, setImage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanNote, setScanNote] = useState('');

  const load = useCallback(async () => {
    if (!currentOrg) return;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ page, per_page: 15 });
      Object.entries(filters).forEach(([k, v]) => { if (v) params.set(k, v); });
      const data = await api(`/api/orgs/${currentOrg.id}/expenses?${params}`);
      setExpenses(data.expenses || []);
      setPages(data.pages || 1);
      setTotal(data.total || 0);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [currentOrg, page, filters]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!currentOrg) return;
    api(`/api/orgs/${currentOrg.id}/categories`)
      .then((d) => setCategories(d.categories || []))
      .catch(() => {});
  }, [currentOrg]);

  const submitExpense = async (e) => {
    e.preventDefault();
    const cents = Math.round(parseFloat(form.amount) * 100);
    if (!cents || cents <= 0) {
      setError('Enter a valid positive amount');
      return;
    }
    if (!form.date) {
      setError('Date is required');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('amount_cents', String(cents));
      fd.append('date', form.date);
      fd.append('vendor', form.vendor);
      if (form.category_id) fd.append('category_id', form.category_id);
      if (form.notes) fd.append('notes', form.notes);
      // Unselected classification → treat as business (false) only at submit time
      fd.append('is_personal', form.classification === 'personal' ? 'true' : 'false');
      if (image) fd.append('image', image);

      await api(`/api/orgs/${currentOrg.id}/expenses`, { method: 'POST', body: fd });
      setShowModal(false);
      setForm(emptyForm);
      setImage(null);
      setScanNote('');
      setPage(1);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const onReceiptSelected = async (file) => {
    setImage(file || null);
    setScanNote('');
    if (!file || !currentOrg) return;

    setScanning(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('image', file);
      const data = await api(`/api/orgs/${currentOrg.id}/expenses/scan-receipt`, {
        method: 'POST',
        body: fd,
      });

      // Map null → "" so controlled inputs stay blank and fully editable (no lock after scan).
      let classification = '';
      if (data.classification === 'personal' || data.classification === 'business') {
        classification = data.classification;
      } else if (data.is_personal === true) {
        classification = 'personal';
      } else if (data.is_personal === false) {
        classification = 'business';
      }

      const next = {
        amount:
          data.amount != null && data.amount !== ''
            ? String(Number(data.amount).toFixed(2))
            : '',
        date: data.date ? String(data.date) : '',
        vendor: data.vendor ? String(data.vendor) : '',
        notes: data.notes ? String(data.notes) : '',
        category_id:
          data.category_id != null && data.category_id !== ''
            ? String(data.category_id)
            : '',
        classification,
      };
      setForm(next);

      const blank = [];
      if (!next.amount) blank.push('amount');
      if (!next.date) blank.push('date');
      if (!next.vendor) blank.push('vendor');
      if (!next.category_id) blank.push('category');
      if (!next.notes) blank.push('notes');
      if (!next.classification) blank.push('Personal/Business');

      const conf = data.confidence || 'low';
      setScanNote(
        blank.length
          ? `Receipt scanned (${conf} confidence). Left blank for you to fill: ${blank.join(', ')}.`
          : `Receipt scanned (${conf} confidence). Review fields before submitting.`
      );
    } catch (err) {
      setScanNote('');
      setError(err.message || 'Could not scan receipt — enter details manually.');
    } finally {
      setScanning(false);
    }
  };

  const openModal = () => {
    setForm(emptyForm);
    setImage(null);
    setScanNote('');
    setError('');
    setShowModal(true);
  };

  if (!currentOrg) return <div className="empty-state">Select an organization.</div>;

  return (
    <div className="page">
      <div className="page-header">
        <h1>Expenses</h1>
        {canWrite && (
          <button type="button" className="btn btn-primary" onClick={openModal}>
            Add Expense
          </button>
        )}
      </div>

      <div className="filter-bar">
        <input type="date" value={filters.start} onChange={(e) => { setPage(1); setFilters({ ...filters, start: e.target.value }); }} placeholder="Start" />
        <input type="date" value={filters.end} onChange={(e) => { setPage(1); setFilters({ ...filters, end: e.target.value }); }} placeholder="End" />
        <select value={filters.category_id} onChange={(e) => { setPage(1); setFilters({ ...filters, category_id: e.target.value }); }}>
          <option value="">All categories</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <input placeholder="Vendor" value={filters.vendor} onChange={(e) => { setPage(1); setFilters({ ...filters, vendor: e.target.value }); }} />
        <select value={filters.status} onChange={(e) => { setPage(1); setFilters({ ...filters, status: e.target.value }); }}>
          <option value="">All statuses</option>
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
        </select>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {loading ? (
        <div className="loading">Loading…</div>
      ) : expenses.length === 0 ? (
        <div className="empty-state">No expenses match your filters.</div>
      ) : (
        <>
          <table className="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Vendor</th>
                <th>Category</th>
                <th>Amount</th>
                <th>Status</th>
                <th>Submitter</th>
              </tr>
            </thead>
            <tbody>
              {expenses.map((e) => (
                <tr key={e.id}>
                  <td><Link to={`/app/expenses/${e.id}`}>{e.date}</Link></td>
                  <td>{e.vendor_name || '—'}</td>
                  <td>{e.category_name || '—'}</td>
                  <td>{formatMoney(e.amount_cents)}</td>
                  <td><StatusBadge status={e.status} /></td>
                  <td>{e.submitter_email}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="pagination">
            <button type="button" className="btn btn-ghost btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Prev</button>
            <span>Page {page} of {pages} ({total} total)</span>
            <button type="button" className="btn btn-ghost btn-sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        </>
      )}

      {showModal && (
        <div className="modal-backdrop" onClick={() => !scanning && setShowModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Add Expense</h3>
            <p className="muted" style={{ marginTop: 0 }}>
              Upload a receipt first to autofill fields with Gemini Vision. You can edit anything before submitting.
            </p>
            <form onSubmit={submitExpense}>
              <label>
                Receipt image (png/jpg/webp/pdf, max 5 MB)
                <input
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp,.pdf,image/*,application/pdf"
                  disabled={scanning || busy}
                  onChange={(e) => onReceiptSelected(e.target.files?.[0] || null)}
                />
              </label>
              {scanning && <div className="loading">Scanning receipt with Gemini…</div>}
              {scanNote && <div className="alert alert-ok">{scanNote}</div>}

              <label>
                Amount (USD)
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  disabled={scanning}
                />
              </label>
              <label>
                Date
                <input
                  type="date"
                  required
                  value={form.date}
                  onChange={(e) => setForm({ ...form, date: e.target.value })}
                  disabled={scanning}
                />
              </label>
              <label>
                Vendor
                <input
                  value={form.vendor}
                  onChange={(e) => setForm({ ...form, vendor: e.target.value })}
                  disabled={scanning}
                />
              </label>
              <label>
                Category
                <select
                  value={form.category_id}
                  onChange={(e) => setForm({ ...form, category_id: e.target.value })}
                  disabled={scanning}
                >
                  <option value="">Select…</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </label>
              <label>
                Notes
                <textarea
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  rows={2}
                  disabled={scanning}
                />
              </label>
              <label>
                Personal / Business
                <select
                  value={form.classification}
                  onChange={(e) => setForm({ ...form, classification: e.target.value })}
                  disabled={scanning}
                >
                  <option value="">Select…</option>
                  <option value="personal">Personal</option>
                  <option value="business">Business</option>
                </select>
              </label>
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setShowModal(false)}
                  disabled={scanning}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={busy || scanning}>
                  {busy ? 'Saving…' : 'Submit'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
