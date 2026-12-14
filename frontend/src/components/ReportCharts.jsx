import { useId, useState } from 'react';
import { formatMoney } from '../api';

// Shared palette, labels, and safe formatting/SVG helpers
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const PALETTE = ['#0d7a6c', '#1f5c52', '#4ea699', '#d48a1f', '#c95d3a', '#3c6e8f', '#7b5278', '#6e9453'];
const STATUS = { approved: '#0e7a3a', pending: '#d97706', rejected: '#b42318' };
const ROW = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' };
const pct = (n, d) => (d > 0 ? Math.round((n / d) * 100) : 0);
const pct1 = (n, d) => (d > 0 ? ((n / d) * 100).toFixed(1).replace(/\.0$/, '') : '0');
const fmtCompact = (c) => {
  const [d, s] = [Math.abs(c || 0) / 100, c < 0 ? '-' : ''];
  return d >= 1e6 ? `${s}$${+(d / 1e6).toFixed(1)}M` : d >= 1e3 ? `${s}$${+(d / 1e3).toFixed(1)}k` : `${s}$${d < 10 && d % 1 ? d.toFixed(2) : Math.round(d)}`;
};
const niceMax = (v) => {
  if (v <= 0) return 100;
  const exp = 10 ** Math.floor(Math.log10(v));
  const f = v / exp;
  return (f <= 1.2 ? 1.2 : f <= 2 ? 2 : f <= 4 ? 4 : f <= 6 ? 6 : f <= 8 ? 8 : 10) * exp;
};
const normalizeMonths = (byMonth) => {
  const map = new Map((byMonth || []).map((m) => [Number(m.month), m]));
  return MONTHS.map((label, i) => {
    const m = map.get(i + 1) || {};
    const split = m.approved_cents != null || m.pending_cents != null || m.rejected_cents != null;
    const [pending, rejected] = [Number(m.pending_cents) || 0, Number(m.rejected_cents) || 0];
    const approved = split ? Number(m.approved_cents) || 0 : Number(m.total_cents) || 0;
    return { month: i + 1, label, total: Number(m.total_cents) || approved + pending + rejected, approved, pending, rejected, count: Number(m.count) || 0 };
  });
};
const smoothPath = (pts) => pts.reduce((a, [x, y], i) => {
  if (!i) return `M${x.toFixed(1)},${y.toFixed(1)}`;
  const [px, py] = pts[i - 1];
  const mx = ((px + x) / 2).toFixed(1);
  return `${a} C${mx},${py.toFixed(1)} ${mx},${y.toFixed(1)} ${x.toFixed(1)},${y.toFixed(1)}`;
}, '');
const topCap = (x, y, w, h, r = 4) => {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
};

// Reusable internal card, legend swatch, and meter primitives
const Card = ({ title, sub, right, full, empty, children }) => (
  <section className={`chart-card${full ? ' full' : ''}`}>
    <div className="chart-head"><div><h3>{title}</h3>{sub && <p>{sub}</p>}</div>{right}</div>
    {empty ? <div className="chart-empty">{empty}</div> : children}
  </section>
);
const Swatch = ({ color, dashed, children }) => (
  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.32rem' }}>
    <span style={{ display: 'inline-block', width: dashed ? 13 : 8, height: dashed ? 0 : 8, borderRadius: dashed ? 0 : '50%', background: dashed ? 'none' : color, borderTop: dashed ? `2px dashed ${color}` : 'none' }} />
    {children}
  </span>
);
const Meter = ({ title, meta, segs, total, legend }) => (
  <div className="meter-block">
    <div className="meter-head"><span>{title}</span><span className="muted">{meta}</span></div>
    <div className="meter-bar">
      {segs.map((s) => s.val > 0 && <div key={s.label} className="meter-seg" style={{ width: `${(s.val / (total || 1)) * 100}%`, background: s.color }} title={`${s.label}: ${formatMoney(s.val)}`} />)}
    </div>
    <div className="meter-legend">{legend}</div>
  </div>
);

// KPI summary strip with 12-month sparkline and approval progress ring
export function KpiStrip({ totals, byMonth }) {
  const sparkId = `sp-${useId().replace(/:/g, '')}`;
  const t = totals || {};
  const months = normalizeMonths(byMonth);
  const [totalCents, count] = [Number(t.total_cents) || 0, Number(t.count) || 0];
  const avgCents = t.avg_cents != null ? Number(t.avg_cents) : (count > 0 ? Math.round(totalCents / count) : 0);
  const approvedCents = Number(t.approved_cents) || 0;
  const approvalPct = pct(approvedCents, approvedCents + (Number(t.pending_cents) || 0) + (Number(t.rejected_cents) || 0) || totalCents);
  const active = months.filter((m) => m.total > 0);
  const peak = active.reduce((best, m) => (!best || m.total > best.total ? m : best), null);
  const bizCents = Number(t.business_cents) || 0;
  const bizPct = pct(bizCents, bizCents + (Number(t.personal_cents) || 0));
  const maxM = Math.max(...months.map((m) => m.total), 0);
  const pts = months.map((m, i) => [4 + (i / 11) * 172, maxM > 0 ? 28 - (m.total / maxM) * 23 : 28]);
  const line = smoothPath(pts);
  const ringC = 2 * Math.PI * 14;

  return (
    <div className="kpi-grid">
      <div className="kpi-card">
        <div className="kpi-head"><span className="kpi-label">Total Spend</span></div>
        <div className="kpi-value">{formatMoney(totalCents)}</div>
        <div className="kpi-sub">{count} {count === 1 ? 'expense' : 'expenses'} · avg {formatMoney(avgCents)}</div>
        <svg className="kpi-spark" viewBox="0 0 180 34" aria-hidden="true">
          <defs><linearGradient id={sparkId} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#0d7a6c" stopOpacity="0.26" /><stop offset="100%" stopColor="#0d7a6c" stopOpacity="0" /></linearGradient></defs>
          {maxM > 0 ? (
            <>
              <path d={`${line} L176,32 L4,32 Z`} fill={`url(#${sparkId})`} />
              <path d={line} fill="none" stroke="#0d7a6c" strokeWidth="2" strokeLinecap="round" />
              {peak && <circle cx={pts[peak.month - 1][0]} cy={pts[peak.month - 1][1]} r="3" fill="#0d7a6c" stroke="#fff" strokeWidth="1.5" />}
            </>
          ) : <line x1="4" y1="28" x2="176" y2="28" stroke="#c8d6d2" strokeDasharray="3 3" strokeWidth="1.5" />}
        </svg>
      </div>
      <div className="kpi-card">
        <div className="kpi-head">
          <span className="kpi-label">Approval Rate</span>
          <svg width="34" height="34" viewBox="0 0 36 36" aria-hidden="true">
            <circle cx="18" cy="18" r="14" fill="none" stroke="#dce7e4" strokeWidth="3.5" />
            <circle cx="18" cy="18" r="14" fill="none" stroke={STATUS.approved} strokeWidth="3.5" strokeLinecap="round" strokeDasharray={ringC} strokeDashoffset={ringC * (1 - approvalPct / 100)} transform="rotate(-90 18 18)" style={{ transition: 'stroke-dashoffset 320ms ease' }} />
          </svg>
        </div>
        <div className="kpi-value">{approvalPct}%</div>
        <div className="kpi-sub">{formatMoney(approvedCents)} approved</div>
      </div>
      <div className="kpi-card">
        <div className="kpi-head"><span className="kpi-label">Peak Month</span></div>
        <div className="kpi-value">
          {peak ? <>{peak.label} <small style={{ fontSize: '0.62em', fontFamily: 'var(--font)', fontWeight: 600, color: 'var(--accent)' }}>{formatMoney(peak.total)}</small></> : '—'}
        </div>
        <div className="kpi-sub">{active.length ? `Avg ${formatMoney(Math.round(totalCents / active.length))} / active mo` : 'No active months'}</div>
      </div>
      <div className="kpi-card">
        <div className="kpi-head"><span className="kpi-label">Business &amp; Receipts</span></div>
        <div className="kpi-value">{bizPct}%</div>
        <div className="kpi-sub">{Number(t.receipt_count) || 0}/{count} with receipts</div>
      </div>
    </div>
  );
}

// Monthly spend flow chart with Stacked bars and Trend spline modes
export function MonthlyTrendChart({ byMonth }) {
  const [mode, setMode] = useState('stacked');
  const [hover, setHover] = useState(null);
  const [prevData, setPrevData] = useState(byMonth);
  if (prevData !== byMonth) {
    setPrevData(byMonth);
    if (hover !== null) setHover(null);
  }
  const gradId = `tr-${useId().replace(/:/g, '')}`;
  const months = normalizeMonths(byMonth);
  const yearTotal = months.reduce((s, m) => s + m.total, 0);
  if (yearTotal <= 0) return <Card full title="Monthly Spend Flow" sub="Monthly approval mix and annual velocity" empty="No monthly expense data recorded for this year yet." />;

  const [W, H, padL, padR, padT, padB] = [760, 250, 58, mode === 'trend' ? 58 : 20, 18, 30];
  const [plotW, plotH, baseY] = [W - padL - padR, H - padT - padB, H - padB];
  const [yMax, cumMax, avgMonth] = [niceMax(Math.max(...months.map((m) => m.total), 100)), niceMax(yearTotal), yearTotal / 12];
  const [yOf, yCum] = [(v) => baseY - (v / yMax) * plotH, (v) => baseY - (v / cumMax) * plotH];
  const cum = months.reduce((a, m) => [...a, (a.at(-1) || 0) + m.total], []);
  const [colW, barW] = [plotW / 12, Math.min(34, (plotW / 12) * 0.56)];
  const cx = (i) => padL + (i + 0.5) * colW;
  const trendPts = months.map((m, i) => [cx(i), yOf(m.total)]);
  const trendLine = smoothPath(trendPts);
  const hovered = hover !== null ? months[hover] : null;
  const tipPct = hover !== null ? (cx(hover) / W) * 100 : 50;
  const tipPos = hover !== null && hover < 6
    ? { left: `calc(${tipPct}% + 16px)`, transform: 'translateX(0)' }
    : { left: `calc(${tipPct}% - 16px)`, transform: 'translateX(-100%)' };
  const avgLabel = `Avg ${fmtCompact(avgMonth)}`;
  const avgW = avgLabel.length * 6.2 + 12;
  const avgY = Math.max(padT + 14, yOf(avgMonth) - 6);

  const tabs = (
    <div className="seg-tabs" role="tablist" aria-label="Chart mode">
      {[['stacked', 'Stacked'], ['trend', 'Trend']].map(([id, label]) => (
        <button key={id} type="button" role="tab" aria-selected={mode === id} className={mode === id ? 'active' : ''} onClick={() => setMode(id)}>{label}</button>
      ))}
    </div>
  );

  return (
    <Card full title="Monthly Spend Flow" sub={mode === 'stacked' ? 'Approved, pending, and rejected volume by month' : 'Monthly spend curve with cumulative YTD trajectory'} right={tabs}>
      <div style={{ position: 'relative' }} onMouseLeave={() => setHover(null)}>
        <svg className="chart-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Monthly spend flow chart">
          <defs><linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#0d7a6c" stopOpacity="0.28" /><stop offset="100%" stopColor="#0d7a6c" stopOpacity="0.02" /></linearGradient></defs>
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <g key={t}>
              <line x1={padL} y1={yOf(yMax * t)} x2={W - padR} y2={yOf(yMax * t)} stroke={t ? '#e2eae7' : '#c8d6d2'} strokeDasharray={t ? '4 4' : undefined} />
              <text x={padL - 8} y={yOf(yMax * t) + 3.5} textAnchor="end" fontSize="10.5" fill="#5a6e6a">{fmtCompact(yMax * t)}</text>
            </g>
          ))}
          {mode === 'trend' && [0, 0.5, 1].map((t) => <text key={t} x={W - padR + 8} y={yCum(cumMax * t) + 3.5} fontSize="10" fill="#5a6e6a">{fmtCompact(cumMax * t)}</text>)}
          {hover !== null && <rect x={padL + hover * colW} y={padT} width={colW} height={plotH} rx="6" fill="rgba(13,122,108,0.07)" />}
          <line x1={padL} y1={yOf(avgMonth)} x2={W - padR} y2={yOf(avgMonth)} stroke="#0d7a6c" strokeOpacity="0.55" strokeDasharray="5 4" strokeWidth="1.25" />

          {mode === 'stacked' ? months.map((m, i) => {
            const x = cx(i) - barW / 2;
            const segs = [['approved', m.approved], ['pending', m.pending], ['rejected', m.rejected]].filter(([, v]) => v > 0);
            const { rects } = segs.reduce((acc, [k, v], idx) => {
              const y = Math.max(padT, acc.cur - Math.max(1.5, (v / yMax) * plotH));
              const h = acc.cur - y;
              return h > 0
                ? { cur: y, rects: [...acc.rects, { k, y, h, color: STATUS[k], top: idx === segs.length - 1 }] }
                : acc;
            }, { cur: baseY, rects: [] });
            return (
              <g key={m.month} style={{ opacity: hover !== null && hover !== i ? 0.55 : 1, transition: 'opacity 140ms ease' }}>
                {rects.map((r) => r.top ? <path key={r.k} d={topCap(x, r.y, barW, r.h, 4)} fill={r.color} /> : <rect key={r.k} x={x} y={r.y} width={barW} height={r.h} fill={r.color} />)}
              </g>
            );
          }) : (
            <>
              <path d={`${trendLine} L${cx(11).toFixed(1)},${baseY} L${cx(0).toFixed(1)},${baseY} Z`} fill={`url(#${gradId})`} />
              <path d={smoothPath(cum.map((v, i) => [cx(i), yCum(v)]))} fill="none" stroke="#132a26" strokeOpacity="0.45" strokeDasharray="5 4" strokeWidth="1.75" />
              <path d={trendLine} fill="none" stroke="#0d7a6c" strokeWidth="2.5" strokeLinecap="round" />
              {hover !== null && <line x1={cx(hover)} y1={padT} x2={cx(hover)} y2={baseY} stroke="#0d7a6c" strokeOpacity="0.35" strokeDasharray="3 3" />}
              {trendPts.map(([x, y], i) => (
                <g key={months[i].month}>
                  {hover === i && <circle cx={x} cy={y} r="9" fill="#0d7a6c" fillOpacity="0.16" />}
                  <circle cx={x} cy={y} r={hover === i ? 5 : 3.2} fill="#fff" stroke="#0d7a6c" strokeWidth={hover === i ? 2.5 : 2} />
                </g>
              ))}
            </>
          )}

          <g style={{ pointerEvents: 'none' }}>
            <rect x={W - padR - avgW - 2} y={avgY - 11} width={avgW} height="15" rx="4" fill="rgba(255,255,255,0.92)" stroke="#c5dfda" strokeWidth="1" />
            <text x={W - padR - 8} y={avgY} textAnchor="end" fontSize="9.5" fontWeight="600" fill="#0d7a6c">{avgLabel}</text>
          </g>

          {months.map((m, i) => (
            <g key={m.month}>
              <text x={cx(i)} y={H - 8} textAnchor="middle" fontSize="11" fontWeight={hover === i ? '700' : '500'} fill={hover === i ? '#132a26' : '#5a6e6a'}>{m.label}</text>
              <rect x={padL + i * colW} y={padT} width={colW} height={plotH + padB} fill="transparent" tabIndex={0} style={{ cursor: 'pointer', outline: 'none' }} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} onClick={() => setHover(i)} />
            </g>
          ))}
        </svg>

        {hovered && (
          <div className="chart-tooltip" style={{ top: 6, ...tipPos }}>
            <div style={{ ...ROW, fontWeight: 700, marginBottom: '0.15rem' }}><span>{hovered.label}</span><span>{formatMoney(hovered.total)}</span></div>
            <div style={{ fontSize: '0.75rem', opacity: 0.78, marginBottom: '0.28rem' }}>{hovered.count} {hovered.count === 1 ? 'expense' : 'expenses'}{mode === 'trend' ? ` · YTD ${formatMoney(cum[hover])}` : ''}</div>
            {[['Approved', hovered.approved, STATUS.approved], ['Pending', hovered.pending, STATUS.pending], ['Rejected', hovered.rejected, STATUS.rejected]].map(([l, v, c]) => (
              <div key={l} style={ROW}><Swatch color={c}>{l}</Swatch><strong>{formatMoney(v)}</strong></div>
            ))}
          </div>
        )}
      </div>

      <div className="meter-legend">
        {mode === 'stacked' ? <><Swatch color={STATUS.approved}>Approved</Swatch><Swatch color={STATUS.pending}>Pending</Swatch><Swatch color={STATUS.rejected}>Rejected</Swatch></>
          : <><Swatch color="#0d7a6c">Monthly Spend</Swatch><Swatch color="#132a26" dashed>Cumulative YTD</Swatch></>}
        <Swatch color="#0d7a6c" dashed>Monthly Avg ({formatMoney(Math.round(avgMonth))})</Swatch>
      </div>
    </Card>
  );
}

// Interactive category donut chart with legend cross-highlighting
export function CategoryDonutChart({ byCategory, totalCents = 0, selectedCategory = null, onSelectCategory }) {
  const [hoverCat, setHoverCat] = useState(null);
  const items = (byCategory || []).filter((c) => (Number(c.total_cents) || 0) > 0).slice().sort((a, b) => Number(b.total_cents) - Number(a.total_cents));
  const sum = totalCents > 0 ? Number(totalCents) : items.reduce((s, c) => s + (Number(c.total_cents) || 0), 0);
  if (!items.length || sum <= 0) return <Card title="Category Mix" sub="Share of spend across expense categories" empty="No categorized spend recorded for this year." />;

  const [r, C] = [72, 2 * Math.PI * 72];
  const { slices } = items.reduce((acc, item, i) => {
    const val = Number(item.total_cents) || 0;
    const len = (val / sum) * C;
    const gap = items.length > 1 ? Math.min(2, len * 0.2) : 0;
    return { offset: acc.offset + len, slices: [...acc.slices, { ...item, val, color: PALETTE[i % PALETTE.length], dash: Math.max(len - gap, 1.5), offset: -acc.offset }] };
  }, { offset: 0, slices: [] });

  const focus = hoverCat ?? selectedCategory;
  const active = slices.find((s) => s.category === focus) || null;
  const label = active ? (active.category.length > 14 ? `${active.category.slice(0, 13)}…` : active.category) : 'TOTAL SPEND';
  const amount = formatMoney(active ? active.val : sum);

  return (
    <Card title="Category Mix" sub={selectedCategory ? `Inspecting ${selectedCategory} — click again to clear` : 'Hover or click a slice to inspect'}>
      <div className="donut-layout">
        <div className="donut-wrap">
          <svg className="chart-svg" viewBox="0 0 200 200" role="img" aria-label="Category spend donut chart">
            <circle cx="100" cy="100" r={r} fill="none" stroke="#e8efed" strokeWidth="22" />
            {slices.map((s) => (
              <circle key={s.category} cx="100" cy="100" r={r} fill="none" stroke={s.color} strokeWidth={focus === s.category ? 29 : 22} strokeDasharray={`${s.dash} ${C}`} strokeDashoffset={s.offset} transform="rotate(-90 100 100)" style={{ cursor: 'pointer', opacity: focus && focus !== s.category ? 0.35 : 1, transition: 'stroke-width 180ms ease, opacity 180ms ease' }} onMouseEnter={() => setHoverCat(s.category)} onMouseLeave={() => setHoverCat(null)} onClick={() => onSelectCategory?.(s.category)} />
            ))}
            <text x="100" y="86" textAnchor="middle" fontSize="10" fontWeight="600" fill="#5a6e6a" letterSpacing="0.04em">{label}</text>
            <text x="100" y="108" textAnchor="middle" fontSize={amount.length > 10 ? '14.5' : '18'} fontWeight="700" fill="#132a26" fontFamily="var(--display)">{amount}</text>
            <text x="100" y="125" textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#0d7a6c">{active ? `${pct1(active.val, sum)}% of total` : `${slices.length} ${slices.length === 1 ? 'category' : 'categories'}`}</text>
          </svg>
        </div>
        <div className="donut-legend">
          {slices.map((s) => (
            <button key={s.category} type="button" className={`donut-row${selectedCategory === s.category ? ' active' : ''}`} style={{ opacity: focus && focus !== s.category ? 0.55 : 1 }} onMouseEnter={() => setHoverCat(s.category)} onMouseLeave={() => setHoverCat(null)} onClick={() => onSelectCategory?.(s.category)}>
              <span className="donut-dot" style={{ background: s.color }} />
              <span className="donut-name">{s.category}</span>
              {s.tax_line_label && <span className="donut-tax">{s.tax_line_label}</span>}
              <span className="donut-val">{formatMoney(s.val)}</span>
              <span className="donut-pct">{pct1(s.val, sum)}%</span>
            </button>
          ))}
        </div>
      </div>
    </Card>
  );
}

// Quarterly rhythm bars with status pipeline and business split meters
export function QuarterlyStatusCard({ quarterly, byStatus, totals }) {
  const [hoverQ, setHoverQ] = useState(null);
  const t = totals || {};
  const qMap = new Map((quarterly || []).map((q) => [String(q.quarter).replace(/^Q/i, ''), q]));
  const quarters = [1, 2, 3, 4].map((n) => ({ label: qMap.get(String(n))?.label || `Q${n}`, total: Number(qMap.get(String(n))?.total_cents) || 0 }));
  const qTotal = quarters.reduce((s, q) => s + q.total, 0);
  const qMax = Math.max(...quarters.map((q) => q.total), 1);
  const peakIdx = qTotal > 0 ? quarters.reduce((bi, q, i) => (q.total > quarters[bi].total ? i : bi), 0) : -1;
  const sMap = Object.fromEntries((byStatus || []).map((s) => [s.status, s]));
  const statusSegs = [
    { label: 'Approved', val: Number(sMap.approved?.total_cents ?? t.approved_cents) || 0, color: STATUS.approved },
    { label: 'Pending', val: Number(sMap.pending?.total_cents ?? t.pending_cents) || 0, color: STATUS.pending },
    { label: 'Rejected', val: Number(sMap.rejected?.total_cents ?? t.rejected_cents) || 0, color: STATUS.rejected },
  ];
  const statusTotal = statusSegs.reduce((s, r) => s + r.val, 0);
  const [biz, pers] = [Number(t.business_cents) || 0, Number(t.personal_cents) || 0];
  const splitTotal = biz + pers;
  if (qTotal <= 0 && statusTotal <= 0 && splitTotal <= 0) return <Card title="Quarterly Rhythm & Health" sub="Quarterly cadence, approval pipeline, and tax split" empty="No quarterly or status activity for this year yet." />;

  const hq = hoverQ !== null ? quarters[hoverQ] : null;
  return (
    <Card title="Quarterly Rhythm & Health" sub={hq ? `${hq.label}: ${formatMoney(hq.total)} (${pct1(hq.total, qTotal)}% of year)` : 'Quarterly cadence, approval pipeline, and tax split'}>
      <div className="quarter-bars" onMouseLeave={() => setHoverQ(null)}>
        {quarters.map((q, i) => {
          const share = pct(q.total, qTotal);
          return (
            <div key={q.label} className="q-col" title={`${q.label}: ${formatMoney(q.total)} (${share}% of year)`} onMouseEnter={() => setHoverQ(i)}>
              <div className="q-track"><div className="q-fill" style={{ height: `${q.total > 0 ? Math.max(8, Math.round((q.total / qMax) * 100)) : 0}%`, background: hoverQ === i || (hoverQ === null && i === peakIdx) ? '#0d7a6c' : '#4ea699' }} /></div>
              <span className="q-label">{q.label}</span>
              <span className="q-val">{fmtCompact(q.total)} · {share}%</span>
            </div>
          );
        })}
      </div>
      <Meter title="Status Pipeline" meta={formatMoney(statusTotal)} segs={statusSegs} total={statusTotal} legend={statusSegs.map((s) => <Swatch key={s.label} color={s.color}>{s.label} {pct(s.val, statusTotal)}%</Swatch>)} />
      <Meter title="Business vs Personal" meta={`${pct(biz, splitTotal)}% business`} total={splitTotal} segs={[{ label: 'Business', val: biz, color: '#0d7a6c' }, { label: 'Personal', val: pers, color: '#3c6e8f' }]} legend={<><Swatch color="#0d7a6c">Business {formatMoney(biz)}</Swatch><Swatch color="#3c6e8f">Personal {formatMoney(pers)}</Swatch></>} />
    </Card>
  );
}

// Ranked horizontal lollipop-bar leaderboard for top vendors
export function VendorLeaderboard({ topVendors, totalCents = 0 }) {
  const vendors = (topVendors || []).filter((v) => (Number(v.total_cents) || 0) > 0);
  if (!vendors.length) return <Card title="Top Vendors" sub="Highest-spend merchants this year" empty="No vendor spend recorded for this year yet." />;

  const maxV = Math.max(...vendors.map((v) => Number(v.total_cents) || 0), 1);
  const denom = totalCents > 0 ? Number(totalCents) : vendors.reduce((s, v) => s + (Number(v.total_cents) || 0), 0);
  return (
    <Card title="Top Vendors" sub={`Top ${vendors.length} merchants by annual volume`}>
      <div className="vendor-list">
        {vendors.map((v, i) => {
          const [val, count] = [Number(v.total_cents) || 0, Number(v.count) || 0];
          const color = i === 0 ? '#0d7a6c' : i === 1 ? '#1f5c52' : '#4ea699';
          return (
            <div key={`${v.vendor || v.name || i}-${i}`} className="vendor-row">
              <div className="vendor-meta">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent)', minWidth: '1.3rem' }}>#{i + 1}</span>
                  <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v.vendor || v.name || 'Unknown vendor'}</strong>
                  <span className="muted" style={{ fontSize: '0.78rem', whiteSpace: 'nowrap' }}>{count} {count === 1 ? 'receipt' : 'receipts'}</span>
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: '0.45rem', whiteSpace: 'nowrap' }}>
                  <strong>{formatMoney(val)}</strong>
                  <span className="muted" style={{ fontSize: '0.78rem' }}>{pct1(val, denom)}%</span>
                </span>
              </div>
              <div className="vendor-track">
                <div className="vendor-fill" style={{ width: `${Math.max(5, (val / maxV) * 100)}%`, background: color, position: 'relative' }}>
                  <span style={{ position: 'absolute', right: -4, top: '50%', transform: 'translateY(-50%)', width: 10, height: 10, borderRadius: '50%', background: '#132a26', border: '2px solid #fff', boxShadow: '0 0 0 1px rgba(19,42,38,0.16)' }} />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
