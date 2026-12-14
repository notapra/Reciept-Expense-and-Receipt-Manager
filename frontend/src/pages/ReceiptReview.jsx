import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api, formatMoney } from '../api';
import { useAuth } from '../context/AuthContext';

const STORAGE_KEY = 'rw_receipt_review';

function loadStored() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function buildRows(scan) {
  const items = Array.isArray(scan?.items) ? scan.items : [];
  return items.map((it, idx) => ({
    key: `${idx}-${it.name || 'item'}`,
    included: true, // Yes by default
    name: it.name || '',
    price: it.price != null ? String(Number(it.price).toFixed(2)) : '',
    category_id: it.category_id != null ? String(it.category_id) : '',
    classification:
      it.classification === 'personal' || it.classification === 'business'
        ? it.classification
        : it.is_personal === true
          ? 'personal'
          : it.is_personal === false
            ? 'business'
            : '',
  }));
}

export default function ReceiptReview() {
  const { currentOrg, canWrite } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [categories, setCategories] = useState([]);
  const [vendor, setVendor] = useState('');
  const [date, setDate] = useState('');
  const [taxTotal, setTaxTotal] = useState('');
  const [rows, setRows] = useState([]);
  const [imageMeta, setImageMeta] = useState(null); // { name, type, dataUrl }
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const fromNav = location.state;
    const stored = loadStored();
    const payload = fromNav?.scan ? fromNav : stored;

    if (!payload?.scan) {
      setReady(true);
      return;
    }

    setVendor(payload.scan.vendor || '');
    setDate(payload.scan.date || '');
    setTaxTotal(
      payload.scan.tax_total != null ? String(Number(payload.scan.tax_total).toFixed(2)) : '',
    );
    setRows(buildRows(payload.scan));
    setImageMeta(payload.imageMeta || null);

    sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ scan: payload.scan, imageMeta: payload.imageMeta || null }),
    );
    setReady(true);
  }, [location.state]);

  useEffect(() => {
    if (!currentOrg) return;
    api(`/api/orgs/${currentOrg.id}/categories`)
      .then((d) => setCategories(d.categories || []))
      .catch(() => {});
  }, [currentOrg]);

  const runningTotalCents = useMemo(() => {
    return rows.reduce((sum, row) => {
      if (!row.included) return sum;
      const dollars = parseFloat(row.price);
      if (!dollars || dollars <= 0) return sum;
      return sum + Math.round(dollars * 100);
    }, 0);
  }, [rows]);

  const updateRow = (index, patch) => {
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  };

  const setIncluded = (index, included) => {
    setError('');
    updateRow(index, { included: Boolean(included) });
  };

  const dataUrlToFile = async (meta) => {
    if (!meta?.dataUrl) return null;
    const res = await fetch(meta.dataUrl);
    const blob = await res.blob();
    return new File([blob], meta.name || 'receipt.jpg', {
      type: meta.type || blob.type || 'image/jpeg',
    });
  };

  const saveApproved = async () => {
    if (!currentOrg) return;
    const approved = rows.filter((r) => r.included);
    if (!approved.length) {
      setError('Select at least one item with Yes to save.');
      return;
    }

    for (const row of approved) {
      const cents = Math.round(parseFloat(row.price) * 100);
      if (!cents || cents <= 0) {
        setError(`“${row.name || 'Item'}” needs a valid price before saving.`);
        return;
      }
    }
    if (!date) {
      setError('Receipt date is required before saving.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const file = await dataUrlToFile(imageMeta);
      const items = approved.map((row) => ({
        name: row.name || 'Item',
        amount_cents: Math.round(parseFloat(row.price) * 100),
        category_id: row.category_id || null,
        is_personal: row.classification === 'personal',
      }));

      const fd = new FormData();
      fd.append('date', date);
      fd.append('vendor', vendor);
      fd.append('items', JSON.stringify(items));
      if (taxTotal && parseFloat(taxTotal) > 0) {
        fd.append('tax_total', String(taxTotal));
      }
      if (file) fd.append('image', file);

      const receipt = await api(`/api/orgs/${currentOrg.id}/receipts`, {
        method: 'POST',
        body: fd,
      });

      sessionStorage.removeItem(STORAGE_KEY);
      navigate(`/app/receipts/${receipt.id}`);
    } catch (err) {
      setError(err.message || 'Failed to save approved items.');
    } finally {
      setBusy(false);
    }
  };

  if (!canWrite) {
    return (
      <div className="page">
        <h1>Receipt Item Review</h1>
        <div className="alert alert-error">You do not have permission to add expenses.</div>
      </div>
    );
  }

  if (!ready) return <div className="loading">Loading…</div>;

  if (!rows.length && !vendor && !date) {
    return (
      <div className="page">
        <h1>Receipt Item Review</h1>
        <div className="empty-state">
          No scanned receipt to review.{' '}
          <Link to="/app/expenses">Back to Expenses</Link> and upload a receipt.
        </div>
      </div>
    );
  }

  return (
    <div className="page receipt-review">
      <div className="page-header">
        <div>
          <p><Link to="/app/expenses">← Expenses</Link></p>
          <h1>Receipt Item Review</h1>
          <p className="muted">
            Confirm each line item. Toggle No to exclude it. Only Yes items are saved as one receipt.
          </p>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="panel receipt-meta">
        <label>
          Vendor
          <input value={vendor} onChange={(e) => setVendor(e.target.value)} />
        </label>
        <label>
          Date
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </label>
        <label>
          Tax total (optional)
          <input
            type="number"
            step="0.01"
            min="0"
            value={taxTotal}
            onChange={(e) => setTaxTotal(e.target.value)}
          />
        </label>
      </div>

      {rows.length === 0 ? (
        <div className="empty-state">
          No line items were extracted. You can still go back and add an expense manually.
        </div>
      ) : (
        <div className="receipt-item-list">
          {rows.map((row, index) => (
            <div
              key={row.key}
              className={`receipt-item-card${row.included ? '' : ' receipt-item-excluded'}`}
            >
              <div className="receipt-item-toggle">
                <span className="receipt-item-label">Include?</span>
                <div className="yes-no-toggle" role="group" aria-label={`Include ${row.name || 'item'}`}>
                  <button
                    type="button"
                    className={`btn btn-sm yes-no-btn${row.included ? ' btn-success is-active' : ' btn-ghost'}`}
                    aria-pressed={row.included}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIncluded(index, true);
                    }}
                  >
                    Yes
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm yes-no-btn${!row.included ? ' btn-danger is-active' : ' btn-ghost'}`}
                    aria-pressed={!row.included}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIncluded(index, false);
                    }}
                  >
                    No
                  </button>
                </div>
              </div>

              <label>
                Item name
                <input
                  value={row.name}
                  onChange={(e) => updateRow(index, { name: e.target.value })}
                  disabled={!row.included}
                />
              </label>
              <label>
                Price (USD)
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={row.price}
                  onChange={(e) => updateRow(index, { price: e.target.value })}
                  disabled={!row.included}
                />
              </label>
              <label>
                Category
                <select
                  value={row.category_id}
                  onChange={(e) => updateRow(index, { category_id: e.target.value })}
                  disabled={!row.included}
                >
                  <option value="">Select…</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </label>
              <label>
                Personal / Business
                <select
                  value={row.classification}
                  onChange={(e) => updateRow(index, { classification: e.target.value })}
                  disabled={!row.included}
                >
                  <option value="">Select…</option>
                  <option value="personal">Personal</option>
                  <option value="business">Business</option>
                </select>
              </label>
            </div>
          ))}
        </div>
      )}

      <div className="receipt-review-footer">
        <div className="stat">
          <span className="stat-label">Running total (Yes items)</span>
          <span className="stat-value">{formatMoney(runningTotalCents)}</span>
        </div>
        <div className="receipt-review-actions">
          <Link to="/app/expenses" className="btn btn-ghost">Cancel</Link>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !rows.some((r) => r.included)}
            onClick={saveApproved}
          >
            {busy ? 'Saving…' : 'Save Approved Items'}
          </button>
        </div>
      </div>
    </div>
  );
}
