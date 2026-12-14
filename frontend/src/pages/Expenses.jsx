import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, formatMoney } from '../api';
import { useAuth } from '../context/AuthContext';
import StatusBadge from '../components/StatusBadge';

const emptyForm = {
  amount: '',
  date: '',
  vendor: '',
  category_id: '',
  notes: '',
  classification: '',
};

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/** Shrink large phone photos before upload — big latency win for Gemini. */
async function compressReceiptForScan(file) {
  if (!file || !file.type.startsWith('image/')) return file;

  const dataUrl = await fileToDataUrl(file);
  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = reject;
    el.src = dataUrl;
  });

  const maxEdge = 1280;
  const scale = Math.min(1, maxEdge / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));

  // Already small enough and reasonably sized — skip re-encode
  if (scale === 1 && file.size < 400_000) return file;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, w, h);

  const blob = await new Promise((resolve) => {
    canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.72);
  });
  if (!blob) return file;

  const base = (file.name || 'receipt').replace(/\.[^.]+$/, '');
  return new File([blob], `${base}.jpg`, { type: 'image/jpeg' });
}

export default function Expenses() {
  const { currentOrg, canWrite } = useAuth();
  const navigate = useNavigate();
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
      fd.append('is_personal', form.classification === 'personal' ? 'true' : 'false');
      if (image) fd.append('image', image);

      await api(`/api/orgs/${currentOrg.id}/expenses`, { method: 'POST', body: fd });
      setShowModal(false);
      setForm(emptyForm);
      setImage(null);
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
    if (!file || !currentOrg) return;

    setScanning(true);
    setError('');
    try {
      // Compress first so upload + Gemini see a smaller image
      const scanFile = await compressReceiptForScan(file);

      // Build review image payload in parallel with the API call
      const imageMetaPromise = (async () => {
        const dataUrl = await fileToDataUrl(scanFile);
        return {
          name: scanFile.name,
          type: scanFile.type,
          dataUrl,
        };
      })();

      const fd = new FormData();
      fd.append('image', scanFile);
      const [scan, imageMeta] = await Promise.all([
        api(`/api/orgs/${currentOrg.id}/expenses/scan-receipt`, {
          method: 'POST',
          body: fd,
        }),
        imageMetaPromise,
      ]);

      const payload = { scan, imageMeta };
      sessionStorage.setItem('rw_receipt_review', JSON.stringify(payload));

      setShowModal(false);
      setForm(emptyForm);
      setImage(null);
      navigate('/app/expenses/receipt-review', { state: payload });
    } catch (err) {
      setError(err.message || 'Could not scan receipt — enter details manually or try again.');
    } finally {
      setScanning(false);
    }
  };

  const openModal = () => {
    setForm(emptyForm);
    setImage(null);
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
              {expenses.map((e) => {
                const isReceipt = e.type === 'receipt';
                const href = isReceipt ? `/app/receipts/${e.id}` : `/app/expenses/${e.id}`;
                const vendorLabel = e.vendor_name || (isReceipt ? 'Receipt' : '—');
                return (
                  <tr key={`${e.type || 'expense'}-${e.id}`}>
                    <td><Link to={href}>{e.date}</Link></td>
                    <td>
                      <Link to={href} className="vendor-link">
                        {vendorLabel}
                        {isReceipt ? (
                          <span className="muted"> · {e.item_count} items</span>
                        ) : null}
                      </Link>
                    </td>
                    <td>
                      {isReceipt
                        ? 'Multiple'
                        : (e.category_name || '—')}
                    </td>
                    <td>{formatMoney(e.amount_cents)}</td>
                    <td><StatusBadge status={e.status} /></td>
                    <td>{e.submitter_email}</td>
                  </tr>
                );
              })}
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
              Upload a receipt to extract line items for review, or enter a single expense manually.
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
              {scanning && (
                <div className="loading">Scanning receipt with Gemini — opening item review…</div>
              )}

              <hr className="modal-divider" />
              <p className="muted">Or enter one expense manually:</p>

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
