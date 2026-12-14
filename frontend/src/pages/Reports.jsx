import { useEffect, useState } from 'react';
import { api, formatMoney } from '../api';
import { useAuth } from '../context/AuthContext';
import {
  KpiStrip,
  MonthlyTrendChart,
  CategoryDonutChart,
  QuarterlyStatusCard,
  VendorLeaderboard,
} from '../components/ReportCharts';
import '../reports.css';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const STATUSES = ['all', 'approved', 'pending', 'rejected'];
const [MIN_YEAR, MAX_YEAR] = [2000, 2100];

export default function Reports() {
  const { currentOrg, canExport } = useAuth();
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [yearInput, setYearInput] = useState(() => String(new Date().getFullYear()));
  const [status, setStatus] = useState('all');
  const [businessOnly, setBusinessOnly] = useState(false);
  const [showTables, setShowTables] = useState(false);
  const [selectedCat, setSelectedCat] = useState(null);
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  // Fetch filtered summary data
  useEffect(() => {
    if (!currentOrg || year < MIN_YEAR || year > MAX_YEAR) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ year: String(year) });
        if (status !== 'all') params.set('status', status);
        if (businessOnly) params.set('business_only', 'true');
        const data = await api(`/api/orgs/${currentOrg.id}/summary?${params}`);
        if (!cancelled) { setSummary(data); setSelectedCat(null); setError(''); }
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [currentOrg, year, status, businessOnly]);

  // Download annual CSV export
  const downloadCsv = async () => {
    if (!currentOrg) return;
    setError('');
    setExporting(true);
    try {
      const params = new URLSearchParams({ year: String(year) });
      if (businessOnly) params.set('business_only', 'true');
      const blob = await api(`/api/orgs/${currentOrg.id}/export.csv?${params}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `expenses_${year}${businessOnly ? '_business' : ''}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || 'Export failed — accountants, admins, and owners only.');
    } finally {
      setExporting(false);
    }
  };

  const clampYear = (v) => Math.min(MAX_YEAR, Math.max(MIN_YEAR, v || new Date().getFullYear()));
  const commitYear = (v) => {
    const next = clampYear(Number.parseInt(v, 10) || year);
    setYear(next);
    setYearInput(String(next));
  };
  const toggleCategory = (cat) => setSelectedCat((prev) => (prev === cat ? null : cat));

  const categories = summary?.by_category || [];
  const totalCents = summary?.totals?.total_cents ?? categories.reduce((a, c) => a + (c.total_cents || 0), 0);
  const activeMonths = (summary?.by_month || [])
    .filter((m) => (m.total_cents || 0) > 0 || (m.count || 0) > 0)
    .sort((a, b) => a.month - b.month);
  const statusLabel = status !== 'all' ? status[0].toUpperCase() + status.slice(1) : '';
  const subtitle = [currentOrg?.name, year, statusLabel, businessOnly && 'Business only']
    .filter(Boolean)
    .join(' · ');

  if (!currentOrg) return <div className="empty-state">No organization selected.</div>;

  return (
    <div className="reports-page">
      {/* Header & role note */}
      <header className="reports-header">
        <div>
          <h1>Reports</h1>
          <p className="muted reports-sub">{subtitle}</p>
        </div>
        {!canExport && <p className="muted reports-note">CSV export is available to owners, admins, and accountants.</p>}
      </header>

      {/* Filter & export toolbar */}
      <div className="reports-toolbar">
        <div className="year-stepper" role="group" aria-label="Report year">
          <button type="button" onClick={() => commitYear(year - 1)} disabled={year <= MIN_YEAR} aria-label="Previous year">◀</button>
          <input
            type="text"
            inputMode="numeric"
            value={yearInput}
            maxLength={4}
            aria-label="Year"
            onChange={(e) => {
              const raw = e.target.value.replace(/\D/g, '').slice(0, 4);
              setYearInput(raw);
              if (raw.length === 4) {
                const n = Number.parseInt(raw, 10);
                if (n >= MIN_YEAR && n <= MAX_YEAR) setYear(n);
              }
            }}
            onBlur={() => commitYear(yearInput)}
            onKeyDown={(e) => { if (e.key === 'Enter') commitYear(yearInput); }}
          />
          <button type="button" onClick={() => commitYear(year + 1)} disabled={year >= MAX_YEAR} aria-label="Next year">▶</button>
        </div>

        <div className="pill-group" role="group" aria-label="Status scope">
          {STATUSES.map((s) => (
            <button key={s} type="button" className={`pill${status === s ? ' active' : ''}`} aria-pressed={status === s} onClick={() => setStatus(s)}>
              {s[0].toUpperCase() + s.slice(1)}
            </button>
          ))}
        </div>

        <button type="button" className={`toggle-chip${businessOnly ? ' active' : ''}`} aria-pressed={businessOnly} onClick={() => setBusinessOnly((v) => !v)}>Business only</button>
        <button type="button" className={`toggle-chip${showTables ? ' active' : ''}`} aria-pressed={showTables} onClick={() => setShowTables((v) => !v)}>{showTables ? 'Hide tables' : 'Show tables'}</button>
        {canExport && (
          <button type="button" className="btn btn-primary toolbar-export" onClick={downloadCsv} disabled={exporting}>{exporting ? 'Exporting…' : 'Download CSV'}</button>
        )}
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {/* Visualizations & collapsible ledger */}
      {loading && !summary ? (
        <div className="loading">Loading report…</div>
      ) : summary ? (
        <div className={`reports-body${loading ? ' is-refreshing' : ''}`}>
          <KpiStrip totals={summary.totals} byMonth={summary.by_month} />
          <MonthlyTrendChart byMonth={summary.by_month} />

          <div className="charts-grid">
            <CategoryDonutChart byCategory={categories} totalCents={totalCents} selectedCategory={selectedCat} onSelectCategory={toggleCategory} />
            <QuarterlyStatusCard quarterly={summary.quarterly} byStatus={summary.by_status} totals={summary.totals} />
          </div>

          <VendorLeaderboard topVendors={summary.top_vendors} totalCents={totalCents} />

          {showTables && (
            <section className="ledger-section" aria-label="Detailed ledger tables">
              <div className="ledger-grid">
                <div className="chart-card">
                  <div className="chart-head"><div><h3 className="chart-title">By category</h3><p className="chart-sub">{categories.length} categories in {year}</p></div></div>
                  {categories.length ? (
                    <table className="data-table">
                      <thead><tr><th>Category</th><th>Tax line</th><th className="num">Count</th><th className="num">Total</th></tr></thead>
                      <tbody>
                        {categories.map((c) => (
                          <tr key={c.category} className={`clickable-row${selectedCat === c.category ? ' is-selected' : ''}`} onClick={() => toggleCategory(c.category)}>
                            <td>{c.category}</td><td className="muted">{c.tax_line_label || '—'}</td><td className="num">{c.count ?? '—'}</td><td className="num">{formatMoney(c.total_cents)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : <p className="chart-empty">No category data for {year}.</p>}
                </div>

                <div className="chart-card">
                  <div className="chart-head"><div><h3 className="chart-title">By month</h3><p className="chart-sub">{activeMonths.length} active months</p></div></div>
                  {activeMonths.length ? (
                    <table className="data-table">
                      <thead><tr><th>Month</th><th className="num">Count</th><th className="num">Total</th></tr></thead>
                      <tbody>
                        {activeMonths.map((m) => (
                          <tr key={m.month}>
                            <td>{MONTHS[m.month - 1] || m.month}</td><td className="num">{m.count ?? '—'}</td><td className="num">{formatMoney(m.total_cents)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : <p className="chart-empty">No monthly data for {year}.</p>}
                </div>
              </div>
            </section>
          )}
        </div>
      ) : null}
    </div>
  );
}
