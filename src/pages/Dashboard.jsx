import {reportingQuotes,quoteReference} from '../lib/quoteVersions';
import '../styles/dashboard.css';
import { activeWorkStages, upcomingWork } from '../lib/dashboardOverview';
import {projectReminderFilter} from '../lib/workflowOverview';
import { useDataRefresh } from '../hooks/useDataRefresh';
import { useMountAnimation } from '../hooks/useMountAnimation';
import { useMemo, useState, useEffect, useRef, Fragment } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  formatDistanceToNow, parseISO, isWithinInterval,
  subDays, subMonths, subYears, startOfYear,
  format, startOfDay, addDays,
} from 'date-fns';
import {
  Briefcase, ClipboardList, CheckCircle2, Clock,
  AlertTriangle, TrendingUp, TrendingDown, Users, ArrowRight, Plus,
  DollarSign, ChevronDown, BarChart2, HardHat, Percent,
  SlidersHorizontal, Eye, EyeOff, FileText, X, Mail, Target, Package,
  Pencil, Trophy, CalendarDays, CalendarX, Timer, FileDown, UserX, Loader2,
  Globe, MoreHorizontal,
} from 'lucide-react';
import {
  getJobsFiltered, getCustomersFiltered, getActivity,
  getQuotesFiltered, computeQuoteTotals, linePricing,
  getInstallRequests, getCalendarEvents, isStalledJob,
  getDismissedSchedulingIds, isJobOpen,
  getDismissedFollowUpIds, dismissQuoteFollowUp,
} from '../store/data';
import { useProfile } from '../contexts/UserProfileContext';
import StatusBadge from '../components/StatusBadge';
import Card from '../components/Card';
import CollapsibleSection from '../components/CollapsibleSection';
import useCollapsedSections from '../hooks/useCollapsedSections';
import { DonutChart, AreaChart, Sparkline } from '../components/DashboardCharts';
import { PrivacyCtx, Fig } from '../components/PrivacyFig';
import { PIPELINE_RAMP } from '../lib/chartColors';
import { deliverQuoteFollowUp } from '../lib/quoteDelivery';
import { categorizeProduct } from '../lib/productCategories';
import { withMotorisationAccessories } from '../lib/motorisationAccessories';
import { downloadDashboardReport } from '../lib/dashboardReport';
import { summariseLeadSources, sourceStyle } from '../lib/leadSource';
import { useWebLeads } from '../hooks/useWebLeads';
import { quoteSelectedIds } from '../lib/quoteSelection';

// Chart accent follows the active colour theme (Apex emerald by default).
const ACCENT = 'var(--brand-500)';
const LARP_KEY = 'lusso_larp_mode';

function loadLarp() {
  try { return localStorage.getItem(LARP_KEY) === 'true'; }
  catch { return false; }
}
function saveLarp(v) { localStorage.setItem(LARP_KEY, v ? 'true' : 'false'); }

// Quote statuses that count as "in the pipeline" (sent, not yet decided).
const PIPELINE_STATUSES = ['Draft', 'Sent', 'Viewed', 'Waiting'];

// Activity feed icons — covers every activity type the app emits.
const ACTIVITY_ICONS = {
  status_change:           { icon: TrendingUp,    color: 'text-blue-500',   bg: 'bg-blue-50' },
  job_created:             { icon: Briefcase,     color: 'text-purple-500', bg: 'bg-purple-50' },
  created:                 { icon: Plus,          color: 'text-purple-500', bg: 'bg-purple-50' },
  customer:                { icon: Users,         color: 'text-blue-500',   bg: 'bg-blue-50' },
  measure_created:         { icon: ClipboardList, color: 'text-amber-500',  bg: 'bg-amber-50' },
  quote_sent:              { icon: FileText,      color: 'text-orange-500', bg: 'bg-orange-50' },
  sent:                    { icon: FileText,      color: 'text-orange-500', bg: 'bg-orange-50' },
  po_sent:                 { icon: FileText,      color: 'text-amber-500',  bg: 'bg-amber-50' },
  viewed:                  { icon: Eye,           color: 'text-cyan-500',   bg: 'bg-cyan-50' },
  accepted:                { icon: CheckCircle2,  color: 'text-green-500',  bg: 'bg-green-50' },
  declined:                { icon: X,             color: 'text-red-500',    bg: 'bg-red-50' },
  job_completed:           { icon: CheckCircle2,  color: 'text-green-500',  bg: 'bg-green-50' },
  message:                 { icon: Mail,          color: 'text-slate-500',  bg: 'bg-slate-100' },
  install_request_created: { icon: HardHat,       color: 'text-slate-500',  bg: 'bg-slate-100' },
  install_request_sent:    { icon: HardHat,       color: 'text-blue-500',   bg: 'bg-blue-50' },
  install_accepted:        { icon: CheckCircle2,  color: 'text-green-500',  bg: 'bg-green-50' },
  install_declined:        { icon: X,             color: 'text-red-500',    bg: 'bg-red-50' },
};
const ACTIVITY_FALLBACK = { icon: Clock, color: 'text-slate-400', bg: 'bg-slate-100' };

// ─── Date range helpers ────────────────────────────────────────────────────────
function getAusFY(year) {
  return {
    start: new Date(year - 1, 6, 1, 0, 0, 0),
    end:   new Date(year, 5, 30, 23, 59, 59),
  };
}
function getCurrentAusFY(now = new Date()) {
  const year = now.getMonth() >= 6 ? now.getFullYear() + 1 : now.getFullYear();
  // An incomplete financial year must compare only the elapsed period, not
  // last year's full July–June total. Keep the exact same cutoff for both.
  return { ...getAusFY(year), end: now };
}
function getPreviousAusFY(now = new Date()) {
  const year = now.getMonth() >= 6 ? now.getFullYear() + 1 : now.getFullYear();
  return getAusFY(year - 1);
}

const DATE_RANGE_OPTIONS = [
  { value: 'today',  label: 'Today' },
  { value: '30d',    label: 'Last 30 days' },
  { value: '90d',    label: 'Last 90 days' },
  { value: '6m',     label: 'Last 6 months' },
  { value: 'ytd',    label: 'Year to date' },
  { value: 'thisfy', label: 'This financial year' },
  { value: 'prevfy', label: 'Previous financial year' },
];

// Calendar-year values look like 'yr2015' (rendered as their own optgroup).
const yearValue = (value) => /^yr(\d{4})$/.exec(value)?.[1];

function getDateRange(value, now = new Date()) {
  const yr = yearValue(value);
  if (yr) {
    const y = Number(yr);
    return { start: new Date(y, 0, 1), end: new Date(y, 11, 31, 23, 59, 59) };
  }
  switch (value) {
    case 'today':  return { start: startOfDay(now), end: now };
    case '30d':    return { start: subDays(now, 30),   end: now };
    case '90d':    return { start: subDays(now, 90),   end: now };
    case '6m':     return { start: subMonths(now, 6),  end: now };
    case 'ytd':    return { start: startOfYear(now),   end: now };
    case 'thisfy': return getCurrentAusFY(now);
    case 'prevfy': return getPreviousAusFY(now);
    default: return { start: subDays(now, 30), end: now };
  }
}

// Comparison period = the SAME window one year earlier (seasonal business —
// June should compare with last June, not with May).
function getPreviousPeriod(value, now = new Date()) {
  const yr = yearValue(value);
  if (yr) return getDateRange(`yr${Number(yr) - 1}`, now); // vs the prior calendar year
  const { start, end } = getDateRange(value, now);
  return { start: subYears(start, 1), end: subYears(end, 1) };
}

function inRange(dateStr, range) {
  if (!dateStr) return false;
  try {
    return isWithinInterval(parseISO(dateStr), { start: range.start, end: range.end });
  } catch { return false; }
}

// When a quote's outcome actually HAPPENED — used to place wins/losses in the
// right period. NEVER use updatedAt for this: it changes on every sync, edit or
// import, so a re-synced or bulk-imported historical quote would misdate its
// win/loss into the current period (this is what skewed win rate after the
// Quotient backfill). Fall back to the quote's own historical dates instead.
const wonAt        = (q) => q.acceptedAt || q.sentAt || q.createdAt;
const lostDeclinedAt = (q) => q.declinedAt || q.sentAt || q.createdAt;
const lostExpiredAt  = (q) => q.expiryDate || q.sentAt || q.createdAt;

function quoteTotal(q) {
  const { total } = computeQuoteTotals(
    q.lineItems || [], q.depositType, q.depositValue,
    q.gstRate, q.includesGST, quoteSelectedIds(q),
    q.discountType, q.discountValue, q.motorisationPresets, q.motorisationApproval
  );
  return total;
}

// Line items that actually count toward a quote's total (mirrors computeQuoteTotals).
// Derived motorisation accessories included, or the product mix would show a
// job's motors with none of the handsets that were sold alongside them.
function activeLineItems(q) {
  const selected = quoteSelectedIds(q);
  return withMotorisationAccessories(q.lineItems || [], selected, q.motorisationPresets, q.motorisationApproval).filter(li =>
    li.type === 'Required' || li.type === 'Part' ||
    ((li.type === 'Optional' || li.type === 'Multiple Choice') && selected.includes(li.id))
  );
}

// Per-line revenue — new pricing model when present, legacy fallback otherwise.
function lineItemRevenue(li) {
  if (li.unitCostPrice !== undefined) {
    const { lineTotal } = linePricing(li);
    return lineTotal;
  }
  return ((Number(li.unitPrice) || 0) + (Number(li.labourCost) || 0)) * (Number(li.quantity) || 1);
}

// ─── Monthly targets (persisted) ───────────────────────────────────────────────
const TARGETS_KEY = 'lusso_dashboard_targets';
const DEFAULT_TARGETS = { revenue: 50000, quotesWon: 10, newCustomers: 8 };
function loadTargets() {
  try { return { ...DEFAULT_TARGETS, ...JSON.parse(localStorage.getItem(TARGETS_KEY)) }; }
  catch { return DEFAULT_TARGETS; }
}
function saveTargets(t) { localStorage.setItem(TARGETS_KEY, JSON.stringify(t)); }

// Quote status pill colours (quote statuses aren't in the job StatusBadge map).
const QUOTE_STATUS_STYLE = {
  Accepted: 'bg-green-100 text-green-700',
  Declined: 'bg-red-100 text-red-600',
  Sent:     'bg-blue-100 text-blue-700',
  Viewed:   'bg-cyan-100 text-cyan-700',
  Waiting:  'bg-amber-100 text-amber-700',
  Draft:    'bg-slate-100 text-slate-600',
};

function pct(current, previous) {
  if (previous === 0) return current > 0 ? 100 : 0;
  return ((current - previous) / previous) * 100;
}

function fmt$(value) {
  return new Intl.NumberFormat('en-AU', {
    style: 'currency', currency: 'AUD', maximumFractionDigits: 0,
  }).format(value);
}

function fmtCompact(value) {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `$${(value / 1_000_000).toFixed(abs >= 10_000_000 ? 1 : 2)}M`;
  if (abs >= 1_000)     return `$${Math.round(value / 1_000)}K`;
  return fmt$(value);
}

// ─── Small shared UI ───────────────────────────────────────────────────────────
function DateRangeSelect({ value, onChange, years = [] }) {
  return (
    <div className="relative">
      <select
        value={value}
        onChange={e => onChange(e.target.value)}
        aria-label="Sales reporting period" className="appearance-none text-xs font-medium text-slate-600 bg-white hover:bg-slate-50 rounded-lg pl-3 pr-7 py-2.5 border border-slate-200 cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-400 transition-colors"
      >
        {DATE_RANGE_OPTIONS.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
        {years.length > 0 && (
          <optgroup label="Calendar years">
            {years.map(y => <option key={y} value={`yr${y}`}>{y}</option>)}
          </optgroup>
        )}
      </select>
      <ChevronDown size={12} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
    </div>
  );
}

function DeltaBadge({ current, previous, points = false }) {
  if (previous === 0 && current !== 0 && !points) return <span className="text-xs text-slate-500">No prior-period value</span>;
  const change = points ? current - previous : pct(current, previous);
  const isUp   = change >= 0;
  const Icon   = isUp ? TrendingUp : TrendingDown;
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-semibold ${change === 0 ? 'text-slate-500' : isUp ? 'text-green-600' : 'text-red-500'}`}>
      <Icon size={12} /><Fig>{change > 0 ? '+' : change < 0 ? '−' : ''}{Math.abs(change).toFixed(1)}{points ? ' pp' : '%'}</Fig>
    </span>
  );
}

// Stable figures keep the summary readable when filters or privacy change.
function StatCard({ icon: Icon, label, value, raw, format, valueTitle, delta, caption, footer, spark, sparkColor = ACCENT, onClick, delay = 0 }) {
  return (
    <button
      onClick={onClick}
      style={{ animationDelay: `${delay}ms` }}
      className="dash-stat bg-white rounded-xl border border-slate-200 p-4 sm:p-5 text-left flex flex-col min-w-0"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm text-slate-500 font-medium truncate">{label}</span>
        <span className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center flex-shrink-0">
          <Icon size={15} className="text-slate-500" />
        </span>
      </div>
      <div className="mt-2 text-2xl font-bold text-slate-900 truncate" title={valueTitle}>
        <Fig>{raw !== undefined ? (format ? format(raw) : raw) : value}</Fig>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 min-w-0 text-xs">
        {delta && <Fig>{delta}</Fig>}
        <span className="text-slate-500"><Fig>{caption}</Fig></span>
      </div>
      {/* A breakdown that needs more room than the caption line — the split of
          a total, or how it is distributed. Sits above the sparkline. */}
      {footer && <div className="mt-2.5">{footer}</div>}
      {spark && spark.length > 1 && (
        /* mt-auto bottom-aligns the sparkline in every card, so a card whose
           caption wraps to one line doesn't show a hole under the numbers */
        <div className="mt-auto pt-3 -mb-1"><Sparkline values={spark} color={sparkColor} height={34} /></div>
      )}
    </button>
  );
}

/**
 * The expanded version of a stat card.
 *
 * A card has room for one number, a delta and a sparkline, which is enough to
 * notice something and not enough to understand it. Clicking used to jump to
 * /jobs — away from the dashboard, into an unfiltered list, with the question
 * you clicked on left behind. This opens the same number with its history, its
 * parts, and a way through to the records that make it up.
 *
 * Driven by a descriptor rather than a component per card: every one of these
 * is a headline, a series over time and a short breakdown, and seven bespoke
 * panels would drift apart the way the two inbox panels did.
 */
/**
 * The panel's own background, opaque.
 *
 * This theme is glass by design — `--card` is rgba(38,34,31,0.52) and the
 * Tailwind `bg-white` it overrides lands at 52%. On a surface made of numbers
 * that is unreadable: the dashboard's figures show straight through the
 * panel's figures. Relative colour syntax takes the theme's own hue and drops
 * the alpha, so this stays correct in the light themes too (where `--card` is
 * white) without hardcoding a colour. index.css already relies on
 * `rgb(from …)`, so the support is assumed elsewhere in the app.
 */
// The `/ 1` is load-bearing: in relative colour syntax an omitted alpha
// inherits the origin's, so `rgb(from var(--card) r g b)` stays at 0.52.
const SOLID_SURFACE = { backgroundColor: 'rgb(from var(--card) r g b / 1)' };

function StatDetail({ card, onClose }) {
  const panelRef = useRef(null);
  useEffect(() => {
    if (!card) return;
    const previousFocus = document.activeElement;
    const panel = panelRef.current;
    const controls = () => [...(panel?.querySelectorAll('button:not(:disabled), a[href], select, input, [tabindex="0"]') || [])];
    (controls()[0] || panel)?.focus();
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); }
      if (e.key === 'Tab') {
        const nodes = controls(); const first = nodes[0]; const last = nodes.at(-1);
        if (!nodes.length) { e.preventDefault(); panel?.focus(); }
        else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); if (previousFocus?.isConnected) previousFocus.focus(); };
  }, [card, onClose]);

  if (!card) return null;
  const { icon: Icon, label, value, delta, caption, series, rows, action, note } = card;
  const maxRow = Math.max(1, ...(rows ?? []).filter(r => r.bar).map(r => r.bar));

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 backdrop-blur-sm p-0 sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={label}
    >
      <div ref={panelRef} tabIndex={-1}
        onClick={e => e.stopPropagation()}
        style={SOLID_SURFACE}
        className="w-full sm:max-w-3xl sm:rounded-2xl rounded-t-2xl shadow-2xl max-h-[92vh] overflow-y-auto"
      >
        {/* The header is sticky, so it needs the same solid fill — content
            scrolling beneath a translucent bar was the same problem again. */}
        <div style={SOLID_SURFACE}
          className="flex items-center gap-3 px-6 py-4 border-b border-slate-100 sticky top-0 z-10">
          <span className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center flex-shrink-0">
            <Icon size={18} className="text-slate-500" />
          </span>
          <h2 className="font-semibold text-slate-800 text-base flex-1 min-w-0 truncate">{label}</h2>
          <button onClick={onClose} aria-label="Close"
            className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100">
            <X size={16} />
          </button>
        </div>

        <div className="p-6 space-y-6">
          <div>
            <div className="text-4xl sm:text-5xl font-bold text-slate-900 tracking-tight">
              <Fig>{value}</Fig>
            </div>
            <div className="mt-1.5 flex items-center gap-2 text-sm">
              {delta}
              <span className="text-slate-400">{caption}</span>
            </div>
          </div>

          {series && series.values.length > 1 && (
            <div>
              <p className="text-[11px] font-semibold tracking-wide uppercase text-slate-400 mb-2">
                {series.label}
              </p>
              <AreaChart
                values={series.values}
                xLabels={series.xLabels}
                color={series.color}
                height={260}
                format={series.format}
              />
            </div>
          )}

          {rows?.length > 0 && (
            <div>
              <p className="text-[11px] font-semibold tracking-wide uppercase text-slate-400 mb-2">
                Breakdown
              </p>
              <div className="divide-y divide-slate-100 border-y border-slate-100">
                {rows.map(r => (
                  <div key={r.label} className="flex items-center gap-4 py-2.5">
                    <span className="text-sm text-slate-500 flex-1 min-w-0 truncate">{r.label}</span>
                    {r.bar !== undefined && (
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden w-28 sm:w-40 flex-shrink-0">
                        <div className="h-full rounded-full"
                          style={{ width: `${(r.bar / maxRow) * 100}%`, backgroundColor: r.colour || '#F59E0B' }} />
                      </div>
                    )}
                    <span className="text-base font-semibold text-slate-800 tabular-nums flex-shrink-0">
                      <Fig>{r.value}</Fig>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {note && <p className="text-sm text-slate-400 leading-relaxed">{note}</p>}

          {action && (
            <button
              onClick={() => { onClose(); action.onClick(); }}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold py-3 transition-colors"
            >
              {action.label} <ArrowRight size={15} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * How the pipeline is distributed across age bands.
 *
 * One total cannot tell live work from quotes nobody has touched in months,
 * and the recency window that keeps the number honest also hides the problem
 * it is solving. Segments are proportional to value, not count: ten small
 * fresh quotes should not outweigh one large stale one.
 */
function AgeBar({ bands, infl }) {
  const total = bands.reduce((s, b) => s + b.value, 0);
  if (total <= 0) return null;
  return (
    <div>
      <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
        {bands.map(b => b.value > 0 && (
          <span key={b.label} title={`${b.label}: ${fmt$(infl(b.value))}`}
            style={{ width: `${(b.value / total) * 100}%`, backgroundColor: b.colour }} />
        ))}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10px] text-slate-400">
        {bands.map(b => b.value > 0 && (
          <span key={b.label} className="flex items-center gap-1 whitespace-nowrap">
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: b.colour }} />
            {b.label} <Fig>{fmtCompact(infl(b.value))}</Fig>
          </span>
        ))}
      </div>
    </div>
  );
}

// ─── Needs Attention ──────────────────────────────────────────────────────────
function NeedsAttention({ jobs, quotes, customers, navigate, infl }) {
  const eligible=projectReminderFilter(jobs);
  const activeQuotes=quotes.filter(eligible);
  const stalled = jobs.filter(isStalledJob).length;
  const pendingInstalls = getInstallRequests().filter(eligible).filter(r => r.status === 'Sent').length;

  // Projects ready to install but with nothing booked yet — mirrors the
  // calendar's "needing installation scheduling" list.
  const installReqs   = getInstallRequests();
  const installEvents = getCalendarEvents().filter(e => e.eventType === 'install' && !e.deletedAt);
  const schedDismissed = getDismissedSchedulingIds();
  const needsScheduling = jobs.filter(j =>
    ['Received', 'Approved', 'Ordered'].includes(j.status) &&
    !schedDismissed.has(j.id) &&
    !installReqs.some(r => r.jobId === j.id && r.status !== 'Declined' && r.status !== 'Cancelled') &&
    !installEvents.some(e => e.jobId === j.id)
  ).length;

  // ── Quotes that have run out of time ──────────────────────────────────────
  // A quote past its expiry date but still sitting as Waiting is neither won,
  // lost, nor honestly open — and it is the one thing on this page that can be
  // acted on today. Nothing surfaced them, so they just accumulated: they are
  // also why the pipeline and Quotient's "awaiting acceptance" both read high.
  const openQuotes = activeQuotes.filter(q => ['Waiting', 'Sent', 'Viewed'].includes(q.status));
  const today = startOfDay(new Date());
  const in14  = addDays(today, 14);
  const expiryOf = (q) => { try { return q.expiryDate ? parseISO(q.expiryDate) : null; } catch { return null; } };

  // A quote sitting on a job we have already delivered is not awaiting anyone's
  // decision — the work happened and the quote status just never caught up. It
  // is also most of how this tile filled up: of the quotes found here against
  // Quotient, several were on jobs already at Completed. Chasing those is noise,
  // so a finished job drops out. Deliberately only 'Completed': 'Cancelled' and
  // 'Installed' are left in, since those are worth a second look rather than
  // silently hidden.
  const completedJobIds = new Set(jobs.filter(j => j.status === 'Completed').map(j => j.id));
  const onFinishedJob = (q) => q.jobId && completedJobIds.has(q.jobId);

  // Customers with live work we have no way of reaching. Scoped to open jobs on
  // purpose: 808 customers are missing a phone or address, but most were never
  // asked and are dormant — only the ones with work in progress cost anything.
  const openJobCustomerIds = new Set(jobs.filter(isJobOpen).map(j => j.customerId).filter(Boolean));
  const unreachable = (customers || []).filter(c =>
    !c.deletedAt && openJobCustomerIds.has(c.id) &&
    (!String(c.phone ?? '').trim() && !String(c.mobile ?? '').trim() || !String(c.address ?? '').trim())
  ).length;

  const pastExpiry = openQuotes.filter(q => { const d = expiryOf(q); return d && d < today && !onFinishedJob(q); });
  const expiringSoon = openQuotes.filter(q => { const d = expiryOf(q); return d && d >= today && d <= in14; });
  const sumOf = (list) => list.reduce((s2, q) => s2 + quoteTotal(q), 0);

  const items = [
    // Most urgent first: these have already lapsed in the customer's eyes.
    { key: 'pastExpiry', count: pastExpiry.length, label: 'Past expiry', sub: `${fmtCompact(sumOf(pastExpiry))} needs a decision`, icon: CalendarX, color: 'text-red-600', bg: 'bg-red-50', onClick: () => navigate('/jobs?quoteExpiry=past') },
    { key: 'expiring',   count: expiringSoon.length, label: 'Expiring soon', sub: `${fmtCompact(sumOf(expiringSoon))} in the next 14 days`, icon: Clock, color: 'text-orange-600', bg: 'bg-orange-50', onClick: () => navigate('/jobs?quoteExpiry=soon') },
    { key: 'unreachable', count: unreachable, label: 'Missing details', sub: 'Open work, no phone or address', icon: UserX, color: 'text-fuchsia-600', bg: 'bg-fuchsia-50', onClick: () => navigate('/customers/missing-details') },
    { key: 'stalled',    count: stalled,         label: 'Stalled projects', sub: 'No activity 14+ days',  icon: AlertTriangle, color: 'text-red-500',   bg: 'bg-red-50',   onClick: () => navigate('/jobs?stalled=1') },
    { key: 'schedule',   count: needsScheduling, label: 'Needs scheduling', sub: 'Ready, no install booked', icon: CalendarDays, color: 'text-teal-600',  bg: 'bg-teal-50',  onClick: () => navigate('/calendar') },
    { key: 'install',    count: pendingInstalls, label: 'Install requests', sub: 'Awaiting installer',    icon: HardHat,       color: 'text-blue-600',  bg: 'bg-blue-50',  onClick: () => navigate('/calendar') },
  ].filter(i => i.count > 0);

  if (items.length === 0) {
    return (
      <Card className="px-5 py-4 flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-green-50 flex items-center justify-center flex-shrink-0">
          <CheckCircle2 size={18} className="text-green-500" />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-800">You're all caught up</p>
          <p className="text-xs text-slate-400">Nothing is waiting on action right now.</p>
        </div>
      </Card>
    );
  }

  return (
    <Card className="dash-attention overflow-hidden">
      <div className="dash-card-heading"><div><h2>Needs attention</h2><p>Review the exceptions, then open the work.</p></div><span className="dash-live-label"><span/> Current</span></div>
      <div className="divide-y divide-slate-100">
        {items.map(({icon: Icon, ...i}) => <button key={i.key} onClick={i.onClick} className="dash-action-row">
          <span className={`dash-action-icon ${i.key === 'pastExpiry' ? 'dash-action-urgent' : ''}`}><Icon size={17}/></span>
          <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-slate-800">{i.label}</span><span className="block text-xs text-slate-500 mt-0.5">{['pastExpiry', 'expiring'].includes(i.key) ? <Fig>{i.sub}</Fig> : i.sub}</span></span>
          <span className="dash-action-count"><Fig>{infl(i.count)}</Fig></span><ArrowRight size={15} className="text-slate-400"/>
        </button>)}
      </div>
    </Card>
  );
}

// ─── Targets (Apex "Revenue Targets" / "Quarterly Targets") ───────────────────
function ProgressRow({ label, current, target, fmt = (v) => v, color = 'bg-amber-500' }) {
  const mounted = useMountAnimation();
  const pctDone = target > 0 ? Math.min(100, (current / target) * 100) : 0;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 mb-1.5">
        <span className="text-sm font-medium text-slate-700">{label}</span>
        <span className="text-xs text-slate-400 tabular-nums">
          <Fig><span className="text-slate-800 font-semibold">{fmt(current)}</span> / {fmt(target)}</Fig>
        </span>
      </div>
      <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
        <div
          className={`h-full rounded-full ${color}`}
          style={{ width: mounted ? `${pctDone}%` : '0%', transition: 'width 0.9s cubic-bezier(0.16, 1, 0.3, 1) 0.15s' }}
        />
      </div>
      <div className="mt-1 text-right text-xs text-slate-400 tabular-nums">{pctDone.toFixed(0)}%</div>
    </div>
  );
}

function TargetsCard({ revenue, quotesWon, newCustomers, lM, lI }) {
  const [targets, setTargets] = useState(loadTargets);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft]     = useState(targets);

  const startEdit = () => { setDraft(targets); setEditing(true); };
  const save = () => {
    const next = {
      revenue:      Math.max(0, Number(draft.revenue)      || 0),
      quotesWon:    Math.max(0, Number(draft.quotesWon)    || 0),
      newCustomers: Math.max(0, Number(draft.newCustomers) || 0),
    };
    setTargets(next); saveTargets(next); setEditing(false);
  };

  return (
    <Card className="min-w-0">
      <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
        <h2 className="font-semibold text-slate-800 text-sm flex items-center gap-2">
          <Target size={15} className="text-amber-500" /> Monthly Targets
        </h2>
        {editing ? (
          <div className="flex items-center gap-2">
            <button onClick={() => setEditing(false)} className="text-xs text-slate-400 hover:text-slate-600">Cancel</button>
            <button onClick={save} className="text-xs font-semibold text-amber-600 hover:text-amber-700">Save</button>
          </div>
        ) : (
          <button onClick={startEdit} title="Edit targets" className="text-slate-300 hover:text-slate-500 p-1 transition-colors">
            <Pencil size={13} />
          </button>
        )}
      </div>
      <div className="p-5 space-y-5">
        {editing ? (
          <>
            {[
              { key: 'revenue',      label: 'Revenue ($)' },
              { key: 'quotesWon',    label: 'Quotes won' },
              { key: 'newCustomers', label: 'New customers' },
            ].map(f => (
              <label key={f.key} className="block">
                <span className="text-xs font-medium text-slate-500">{f.label}</span>
                <input
                  type="number" min="0" value={draft[f.key]}
                  onChange={e => setDraft(d => ({ ...d, [f.key]: e.target.value }))}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
              </label>
            ))}
          </>
        ) : (
          <>
            <ProgressRow label="Revenue"       current={lM(revenue)}    target={lM(targets.revenue)} fmt={fmtCompact} color="bg-amber-500" />
            <ProgressRow label="Quotes won"    current={lI(quotesWon)}    target={lI(targets.quotesWon)}    color="bg-green-500" />
            <ProgressRow label="New customers" current={lI(newCustomers)} target={lI(targets.newCustomers)} color="bg-blue-500" />
            <p className="text-xs text-slate-400">Progress this calendar month.</p>
          </>
        )}
      </div>
    </Card>
  );
}

// ─── Top Products (Apex "Top Selling Products") ────────────────────────────────
// Category rows expand to the individual products inside them (item codes),
// each with units, average unit price and revenue.
const SUB_LIMIT = 10;
function TopProducts({ products, lM, lI }) {
  const maxRev = Math.max(1, ...products.map(p => p.revenue));
  const [expanded, setExpanded] = useState(new Set());
  const toggle = (name) => setExpanded(prev => {
    const next = new Set(prev);
    if (next.has(name)) next.delete(name); else next.add(name);
    return next;
  });
  return (
    <Card className="min-w-0 overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-100">
        <h2 className="font-semibold text-slate-800 text-sm flex items-center gap-2">
          <Package size={15} className="text-amber-500" /> Top Products
        </h2>
        <p className="text-xs text-slate-400 mt-0.5">Accepted revenue by product category</p>
      </div>
      {products.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-slate-400">No accepted quotes in this period.</p>
      ) : (
        <>
        {/* Phone: stacked rows — no sideways scrolling */}
        <div className="sm:hidden divide-y divide-slate-50">
          {products.map((p, i) => (
            <div key={p.name}>
              <button onClick={() => toggle(p.name)} className="w-full px-4 py-3 text-left hover:bg-slate-50 transition-colors">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-sm font-medium text-slate-800 truncate flex items-center gap-1.5 min-w-0">
                    <ChevronDown size={13} className={`text-slate-400 flex-shrink-0 transition-transform ${expanded.has(p.name) ? '' : '-rotate-90'}`} />
                    <span className="text-slate-400 tabular-nums">{i + 1}.</span>
                    <span className="truncate">{p.name}</span>
                  </p>
                  <span className="text-sm font-semibold text-slate-900 tabular-nums flex-shrink-0"><Fig>{fmtCompact(lM(p.revenue))}</Fig></span>
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden flex-1">
                    <div className="h-full rounded-full bg-amber-400" style={{ width: `${(p.revenue / maxRev) * 100}%` }} />
                  </div>
                  <span className="text-xs text-slate-400 tabular-nums flex-shrink-0">{lI(p.units)} unit{lI(p.units) !== 1 ? 's' : ''}</span>
                </div>
              </button>
              {expanded.has(p.name) && (
                <div className="bg-slate-50/60 divide-y divide-slate-100">
                  {p.items.slice(0, SUB_LIMIT).map(it => (
                    <div key={it.name} className="px-4 py-2 pl-9">
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="text-xs text-slate-600 truncate">{it.name}</p>
                        <span className="text-xs font-medium text-slate-800 tabular-nums flex-shrink-0"><Fig>{fmtCompact(lM(it.revenue))}</Fig></span>
                      </div>
                      <p className="text-[11px] text-slate-400 tabular-nums">
                        {lI(it.units)} unit{lI(it.units) !== 1 ? 's' : ''} · avg <Fig>{fmtCompact(lM(it.revenue / Math.max(1, it.units)))}</Fig>
                      </p>
                    </div>
                  ))}
                  {p.items.length > SUB_LIMIT && (
                    <p className="px-4 py-2 pl-9 text-[11px] text-slate-400">…and {p.items.length - SUB_LIMIT} more</p>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
        {/* Tablet/desktop: full table with expandable rows */}
        <div className="hidden sm:block overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-100 text-xs text-slate-500">
                <th className="px-5 py-2.5 text-left font-medium w-8">#</th>
                <th className="px-5 py-2.5 text-left font-medium">Product</th>
                <th className="px-5 py-2.5 text-right font-medium">Units</th>
                <th className="px-5 py-2.5 text-right font-medium">Revenue</th>
                <th className="px-5 py-2.5 text-left font-medium w-32">Share</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {products.map((p, i) => (
                <Fragment key={p.name}>
                  <tr onClick={() => toggle(p.name)} className="hover:bg-slate-50 transition-colors cursor-pointer">
                    <td className="px-5 py-3 text-slate-400 tabular-nums">{i + 1}</td>
                    <td className="px-5 py-3 font-medium text-slate-800">
                      <span className="flex items-center gap-1.5">
                        <ChevronDown size={13} className={`text-slate-400 transition-transform ${expanded.has(p.name) ? '' : '-rotate-90'}`} />
                        {p.name}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right text-slate-600 tabular-nums">{lI(p.units)}</td>
                    <td className="px-5 py-3 text-right font-medium text-slate-800 tabular-nums"><Fig>{fmtCompact(lM(p.revenue))}</Fig></td>
                    <td className="px-5 py-3">
                      <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden w-full min-w-16">
                        <div className="h-full rounded-full bg-amber-400" style={{ width: `${(p.revenue / maxRev) * 100}%` }} />
                      </div>
                    </td>
                  </tr>
                  {expanded.has(p.name) && (
                    <tr>
                      <td colSpan={5} className="p-0 bg-slate-50/60">
                        <div className="divide-y divide-slate-100">
                          {p.items.slice(0, SUB_LIMIT).map(it => (
                            <div key={it.name} className="flex items-center gap-3 pl-16 pr-5 py-2">
                              <span className="text-xs text-slate-600 truncate flex-1">{it.name}</span>
                              <span className="text-xs text-slate-400 tabular-nums flex-shrink-0 w-16 text-right">{lI(it.units)} unit{lI(it.units) !== 1 ? 's' : ''}</span>
                              <span className="text-xs text-slate-400 tabular-nums flex-shrink-0 w-20 text-right">avg <Fig>{fmtCompact(lM(it.revenue / Math.max(1, it.units)))}</Fig></span>
                              <span className="text-xs font-medium text-slate-800 tabular-nums flex-shrink-0 w-20 text-right"><Fig>{fmtCompact(lM(it.revenue))}</Fig></span>
                            </div>
                          ))}
                          {p.items.length > SUB_LIMIT && (
                            <p className="pl-16 pr-5 py-2 text-[11px] text-slate-400">…and {p.items.length - SUB_LIMIT} more</p>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </Card>
  );
}

// ─── Recent Quotes (Apex "Recent Deals") ───────────────────────────────────────
function RecentQuotes({ quotes, customers, navigate, lM }) {
  const recent = [...quotes]
    .sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt))
    .slice(0, 6);
  return (
    <Card className="min-w-0 overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
        <h2 className="font-semibold text-slate-800 text-sm flex items-center gap-2">
          <FileText size={15} className="text-amber-500" /> Recent Quotes
        </h2>
        <button onClick={() => navigate('/jobs')} className="text-xs text-amber-600 hover:underline flex items-center gap-1">
          View all <ArrowRight size={12} />
        </button>
      </div>
      {recent.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-slate-400">No quotes yet.</p>
      ) : (
        <>
        {/* Phone: stacked rows — no sideways scrolling */}
        <div className="sm:hidden divide-y divide-slate-50">
          {recent.map(q => {
            const cust = customers.find(c => c.id === q.customerId);
            return (
              <button
                key={q.id}
                onClick={() => navigate(`/quotes/${q.id}`)}
                className="w-full px-4 py-3 text-left hover:bg-slate-50 transition-colors"
              >
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-medium text-slate-800 truncate">{cust?.name || 'Customer'}</p>
                  <span className="text-sm font-semibold text-slate-900 tabular-nums flex-shrink-0"><Fig>{fmtCompact(lM(quoteTotal(q)))}</Fig></span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-400 truncate">
                    {quoteReference(q) || '—'}{(q.updatedAt || q.createdAt) ? ` · ${format(parseISO(q.updatedAt || q.createdAt), 'd MMM')}` : ''}
                  </span>
                  <span className={`text-xs font-medium px-2 py-0.5 rounded-full whitespace-nowrap flex-shrink-0 ${QUOTE_STATUS_STYLE[q.status] || 'bg-slate-100 text-slate-600'}`}>
                    {q.status}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
        {/* Tablet/desktop: full table */}
        <div className="hidden sm:block overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-100 text-xs text-slate-500">
                <th className="px-5 py-2.5 text-left font-medium whitespace-nowrap">Quote</th>
                <th className="px-5 py-2.5 text-left font-medium">Customer</th>
                <th className="px-5 py-2.5 text-right font-medium">Value</th>
                <th className="px-5 py-2.5 text-left font-medium">Stage</th>
                <th className="px-5 py-2.5 text-right font-medium whitespace-nowrap">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {recent.map(q => {
                const cust = customers.find(c => c.id === q.customerId);
                return (
                  <tr
                    key={q.id}
                    onClick={() => navigate(`/quotes/${q.id}`)}
                    className="hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <td className="px-5 py-3 text-slate-500 whitespace-nowrap">{quoteReference(q) || '—'}</td>
                    <td className="px-5 py-3 font-medium text-slate-800 truncate max-w-40">{cust?.name || 'Customer'}</td>
                    <td className="px-5 py-3 text-right font-medium text-slate-800 tabular-nums whitespace-nowrap"><Fig>{fmtCompact(lM(quoteTotal(q)))}</Fig></td>
                    <td className="px-5 py-3">
                      <span className={`text-xs font-medium px-2 py-0.5 rounded-full whitespace-nowrap ${QUOTE_STATUS_STYLE[q.status] || 'bg-slate-100 text-slate-600'}`}>
                        {q.status}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right text-slate-400 text-xs whitespace-nowrap">
                      {(q.updatedAt || q.createdAt) ? format(parseISO(q.updatedAt || q.createdAt), 'd MMM') : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      )}
    </Card>
  );
}

// ─── Top Salespeople (Apex "Top Sales Reps") ───────────────────────────────────
function TopSalesReps({ reps, lM, lI, lW }) {
  return (
    <Card className="min-w-0 overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-100">
        <h2 className="font-semibold text-slate-800 text-sm flex items-center gap-2">
          <Trophy size={15} className="text-amber-500" /> Top Salespeople
        </h2>
        <p className="text-xs text-slate-400 mt-0.5">Won revenue in period</p>
      </div>
      <div className="divide-y divide-slate-50">
        {reps.map((r, i) => (
          <div key={r.name} className="flex items-center gap-3 px-5 py-3">
            <span className="w-5 text-xs font-semibold text-slate-400 tabular-nums">{i + 1}</span>
            <div className="w-8 h-8 rounded-full bg-amber-100 flex items-center justify-center flex-shrink-0">
              <span className="text-amber-700 font-bold text-xs">
                {r.name.split(' ').map(w => w[0]).slice(0, 2).join('')}
              </span>
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-slate-800 truncate">{r.name}</p>
              <p className="text-xs text-slate-400">{lI(r.won)} won{r.winRate !== null ? <> · <Fig>{lW(r.winRate).toFixed(0)}%</Fig> win rate</> : ''}</p>
            </div>
            <span className="text-sm font-semibold text-slate-800 tabular-nums flex-shrink-0"><Fig>{fmtCompact(lM(r.revenue))}</Fig></span>
          </div>
        ))}
      </div>
    </Card>
  );
}

// Follow-up detection: open quotes from the last 90 days that the customer
// never opened (3+ days after sending) or that expire within 14 days.
//
// Two exclusions, both so the card stays a to-do list rather than a report:
// a quote that was skipped is gone for good, and one chased in the last week
// is hidden so the obvious next action isn't to chase it again tomorrow.
const FOLLOW_UP_COOLDOWN_DAYS = 7;
// Stable identity so the default prop doesn't make a new Set every render.
const EMPTY_SET = new Set();
function computeFollowUps(quotes, dismissedIds = new Set(), now = Date.now()) {
  const DAY = 86400000;
  return quotes
    .filter(q => ['Sent', 'Viewed', 'Waiting'].includes(q.status) && q.sentAt
      && (now - new Date(q.sentAt).getTime()) < 90 * DAY)
    .filter(q => !dismissedIds.has(q.id))
    .filter(q => {
      const t = q.lastFollowUpAt ? Date.parse(q.lastFollowUpAt) : NaN;
      return !Number.isFinite(t) || (now - t) >= FOLLOW_UP_COOLDOWN_DAYS * DAY;
    })
    .map(q => {
      // Imported (Quotient) quotes carry no open-tracking data — Quotient's
      // export never said whether the customer opened them — so "never opened"
      // can't be inferred for them. Only quotes actually sent through Lusso
      // have firstOpenedAt/viewedAt.
      const imported = q.source === 'Quotient Import' || (quoteReference(q) || '').startsWith('QNT-');
      const opened   = !!(q.firstOpenedAt || q.viewedAt);
      const sentDays = Math.floor((now - new Date(q.sentAt).getTime()) / DAY);
      const expDays  = q.expiryDate ? Math.ceil((new Date(q.expiryDate).getTime() - now) / DAY) : null;
      const unopened = !imported && !opened && sentDays >= 3;
      const expiring = expDays !== null && expDays >= 0 && expDays <= 14;
      return (unopened || expiring) ? { q, sentDays, expDays, unopened, expiring } : null;
    })
    .filter(Boolean)
    .sort((a, b) => b.sentDays - a.sentDays)
    .slice(0, 8);
}

// ─── Follow-ups: quotes that need chasing ──────────────────────────────────────
//
// Each row offers the two things you actually do with an unanswered quote:
// chase it, or decide it isn't worth chasing. Sending re-sends the SAME quote —
// same link, same totals, same expiry — under a follow-up subject, so there is
// nothing to review or re-approve first. Skip means stop suggesting this one.
//
// The row stays put after sending, showing "Sent", rather than disappearing
// instantly: a row that vanishes the moment you click it leaves you unsure
// whether it went.
function FollowUps({
  items, customers, navigate, lM,
  onSend = () => {}, onSkip = () => {}, busyId = null, sentIds = EMPTY_SET,
}) {
  return (
    <Card className="min-w-0 overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-100">
        <h2 className="font-semibold text-slate-800 text-sm flex items-center gap-2">
          <Mail size={15} className="text-amber-500" /> Follow-ups
        </h2>
        <p className="text-xs text-slate-400 mt-0.5">Open quotes the customer never opened, or expiring within 14 days</p>
      </div>
      {items.length === 0 ? (
        <div className="px-5 py-8 text-center">
          <CheckCircle2 size={24} className="text-green-400 mx-auto mb-2" />
          <p className="text-sm text-slate-500 font-medium">Nothing needs chasing</p>
        </div>
      ) : (
        <div className="divide-y divide-slate-50">
          {items.map(({ q, sentDays, expDays, unopened, expiring }) => {
            const cust  = customers.find(c => c.id === q.customerId);
            const busy  = busyId === q.id;
            const sent  = sentIds.has(q.id);
            const noEmail = !cust?.email;
            return (
              <div key={q.id} className="px-5 py-3">
                <button
                  onClick={() => navigate(`/quotes/${q.id}`)}
                  className="w-full text-left group"
                >
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-medium text-slate-800 truncate group-hover:text-amber-600">{cust?.name || 'Customer'}</p>
                    <span className="text-sm font-semibold text-slate-900 tabular-nums flex-shrink-0"><Fig>{fmtCompact(lM(quoteTotal(q)))}</Fig></span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-3">
                    <span className="text-xs text-slate-400 truncate">{quoteReference(q) || '—'} · sent {sentDays}d ago</span>
                    <span className="flex gap-1.5 flex-shrink-0">
                      {unopened && (
                        <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-red-100 text-red-600 flex items-center gap-1">
                          <Eye size={10} /> Not opened
                        </span>
                      )}
                      {expiring && (
                        <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">
                          Expires {expDays === 0 ? 'today' : `in ${expDays}d`}
                        </span>
                      )}
                    </span>
                  </div>
                </button>

                <div className="mt-2 flex items-center gap-2">
                  {sent ? (
                    <span className="text-xs font-semibold text-green-600 flex items-center gap-1.5">
                      <CheckCircle2 size={13} /> Follow-up sent
                    </span>
                  ) : (
                    <>
                      <button
                        onClick={() => onSend(q)}
                        disabled={busy || noEmail}
                        title={noEmail
                          ? `${cust?.name || 'This customer'} has no email address on file`
                          : 'Re-send this same quote with a follow-up message'}
                        className="text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-amber-500 text-white hover:bg-amber-600 disabled:bg-slate-100 disabled:text-slate-400 transition-colors flex items-center gap-1.5"
                      >
                        {busy ? <><Loader2 size={12} className="animate-spin" /> Sending…</> : <><Mail size={12} /> Send follow-up</>}
                      </button>
                      <button
                        onClick={() => onSkip(q)}
                        disabled={busy}
                        title="Stop suggesting a follow-up for this quote"
                        className="text-xs font-medium px-2.5 py-1.5 rounded-lg text-slate-500 hover:bg-slate-100 disabled:text-slate-300 transition-colors"
                      >
                        Skip
                      </button>
                      {noEmail && (
                        <span className="text-xs text-slate-400">no email on file</span>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

// ─── Decision Time: sent→won conversion + how long customers take ─────────────
function DecisionTime({ insights, lI }) {
  const { sentCount, wonOfSent, medianDays, decisionCount, buckets } = insights;
  const maxBucket = Math.max(1, ...buckets.map(([, n]) => n));
  return (
    <Card className="min-w-0">
      <div className="px-5 py-4 border-b border-slate-100">
        <h2 className="font-semibold text-slate-800 text-sm flex items-center gap-2">
          <Timer size={15} className="text-amber-500" /> Decision Time
        </h2>
        <p className="text-xs text-slate-400 mt-0.5">
          {lI(sentCount)} sent → {lI(wonOfSent)} won
          {medianDays !== null && <> · median <b className="text-slate-600">{medianDays}d</b> for the ones that waited on the customer</>}
        </p>
      </div>
      <div className="p-5 space-y-2.5">
        {decisionCount === 0 ? (
          <p className="text-sm text-slate-400 text-center py-4">No wins in this period.</p>
        ) : (
          buckets.map(([label, n]) => (
            <div key={label} className="flex items-center gap-3">
              <span className="text-xs text-slate-500 w-20 flex-shrink-0">{label}</span>
              <div className="h-2 rounded-full bg-slate-100 overflow-hidden flex-1">
                <div className="h-full rounded-full bg-amber-400" style={{ width: `${(n / maxBucket) * 100}%` }} />
              </div>
              <span className="text-xs text-slate-600 tabular-nums w-8 text-right">{lI(n)}</span>
            </div>
          ))
        )}
        {decisionCount > 0 && (
          <p className="text-xs text-slate-400 pt-1">
            How long wins took from sent to yes. Quotes go out after the appointment, so
            “agreed before sending” (accepted within an hour of being sent) means the job was
            already won and the paperwork followed — not a customer deciding in an hour. Those
            carry no decision time, so they sit outside the median.
          </p>
        )}
      </div>
    </Card>
  );
}

// ─── Seasonality: average accepted revenue per calendar month, all years ───────
function Seasonality({ data, lM }) {
  const max = Math.max(1, ...data.avg);
  const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
  return (
    <Card className="min-w-0">
      <div className="px-5 py-4 border-b border-slate-100">
        <h2 className="font-semibold text-slate-800 text-sm flex items-center gap-2">
          <CalendarDays size={15} className="text-amber-500" /> Seasonality
        </h2>
        <p className="text-xs text-slate-400 mt-0.5">Average accepted revenue by month across {data.years} year{data.years !== 1 ? 's' : ''}</p>
      </div>
      <div className="px-5 pt-5 pb-4">
        <div className="flex items-end gap-1.5 h-28">
          {data.avg.map((v, i) => (
            <div key={i} className="flex-1 flex flex-col items-center gap-1 min-w-0" title={fmt$(lM(v))}>
              <div className="w-full flex items-end h-full">
                <div className="w-full bg-amber-400 hover:bg-amber-500 rounded-t transition-colors" style={{ height: `${Math.max(2, (v / max) * 100)}%` }} />
              </div>
              <span className="text-[10px] text-slate-400">{MONTHS[i]}</span>
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}

// ─── Where leads come from ────────────────────────────────────────────────────
// Website enquiries, rolled up two ways: what sent them, and which page they
// came in on. The entry page is what SEO and ads actually buy, and it is only
// recorded on leads taken since the site started carrying it — so the page
// column can fall back to the page the form was on, which every lead has.
function LeadSourceRows({ rows, total, lI, onOpen, empty }) {
  if (!rows.length) return <p className="px-5 py-8 text-center text-sm text-slate-400">{empty}</p>;
  const max = Math.max(...rows.map(r => r.count));
  return (
    <div className="divide-y divide-slate-50">
      {rows.map(r => (
        <button
          key={r.key}
          onClick={onOpen}
          title={r.path || r.label}
          className="w-full flex items-center gap-3 px-5 py-2.5 text-left hover:bg-slate-50 transition-colors"
        >
          <span className="flex-1 min-w-0 text-sm text-slate-700 truncate">{r.label}</span>
          <div className="hidden sm:block w-24 h-1.5 rounded-full bg-slate-100 overflow-hidden flex-shrink-0">
            <div className={`h-full rounded-full ${r.bar || 'bg-amber-400'}`} style={{ width: `${(r.count / max) * 100}%` }} />
          </div>
          <span className="w-14 flex-shrink-0 text-right text-sm font-semibold text-slate-800 tabular-nums">
            {lI(r.count)}
          </span>
          <span className="w-16 flex-shrink-0 text-right text-xs tabular-nums text-slate-400">
            {Math.round((r.count / total) * 100)}%
          </span>
          <span
            className={`w-14 flex-shrink-0 text-right text-xs tabular-nums ${r.converted ? 'text-emerald-600' : 'text-slate-300'}`}
            title={`${r.converted} of ${r.count} became a customer`}
          >
            {lI(r.converted)} won
          </span>
        </button>
      ))}
    </div>
  );
}

function LeadSources({ summary, loading, navigate, lI }) {
  // Nothing to see in the entry-page view until the site has recorded some,
  // so open on the one that holds every lead ever taken.
  const [pageMode, setPageMode] = useState('entry');
  const effectiveMode = summary.firstTouchCount > 0 ? pageMode : 'form';
  const unknownPages = summary.entryPages.find(p => p.key === '__unknown__')?.count ?? 0;

  const sourceRows = summary.sources.map(r => ({ ...r, bar: sourceStyle(r.kind).bar }));
  const pageRows = effectiveMode === 'entry' ? summary.entryPages : summary.formPages;

  const openInbox = () => navigate('/inbox');

  return (
    <Card className="min-w-0 overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold text-slate-800 text-sm flex items-center gap-2">
            <Globe size={15} className="text-amber-500" /> Where Leads Come From
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {loading
              ? 'Loading website enquiries…'
              : `${lI(summary.total)} website enquir${summary.total === 1 ? 'y' : 'ies'} in this period`}
          </p>
        </div>
        <button
          onClick={openInbox}
          className="text-xs text-amber-600 hover:underline flex items-center gap-1 flex-shrink-0"
        >
          View leads <ArrowRight size={12} />
        </button>
      </div>

      {summary.total === 0 && !loading ? (
        <p className="px-5 py-10 text-center text-sm text-slate-400">
          No website enquiries in this period.
        </p>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 lg:divide-x divide-slate-100">
          <div className="min-w-0">
            <div className="px-5 pt-4 pb-2">
              <h3 className="text-xs font-semibold tracking-wide uppercase text-slate-400">What sent them</h3>
            </div>
            <LeadSourceRows
              rows={sourceRows} total={summary.total} lI={lI} onOpen={openInbox}
              empty="Nothing recorded yet."
            />
          </div>

          <div className="min-w-0 border-t lg:border-t-0 border-slate-100">
            <div className="px-5 pt-4 pb-2 flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold tracking-wide uppercase text-slate-400">
                {effectiveMode === 'entry' ? 'Pages that bring them in' : 'Pages they enquire from'}
              </h3>
              {summary.firstTouchCount > 0 && (
                <div className="flex gap-1 flex-shrink-0">
                  {[
                    { id: 'entry', label: 'Landed on' },
                    { id: 'form',  label: 'Enquired from' },
                  ].map(m => (
                    <button
                      key={m.id}
                      onClick={() => setPageMode(m.id)}
                      className={`text-[11px] font-medium px-2 py-0.5 rounded-md border transition-colors ${
                        effectiveMode === m.id
                          ? 'bg-slate-800 text-white border-slate-800'
                          : 'bg-white text-slate-500 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <LeadSourceRows
              rows={pageRows} total={summary.total} lI={lI} onOpen={openInbox}
              empty="Nothing recorded yet."
            />
            {effectiveMode === 'entry' && unknownPages > 0 && (
              <p className="px-5 py-3 text-xs text-slate-400">
                {unknownPages === summary.total
                  ? 'No entry pages recorded yet — this fills in as new leads arrive.'
                  : `${unknownPages} of these came in before the site recorded an entry page.`}
              </p>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

// ─── Top Customers by lifetime value ───────────────────────────────────────────
function TopCustomers({ items, navigate, lM, lI }) {
  return (
    <Card className="min-w-0">
      <div className="px-5 py-4 border-b border-slate-100">
        <h2 className="font-semibold text-slate-800 text-sm flex items-center gap-2">
          <Users size={15} className="text-amber-500" /> Top Customers
        </h2>
        <p className="text-xs text-slate-400 mt-0.5">Lifetime accepted value</p>
      </div>
      <div className="divide-y divide-slate-50">
        {items.map((c, i) => (
          <button
            key={c.customerId}
            onClick={() => navigate(`/customers/${c.customerId}`)}
            className="w-full flex items-center gap-3 px-5 py-3 text-left hover:bg-slate-50 transition-colors"
          >
            <span className="w-5 text-xs font-semibold text-slate-400 tabular-nums">{i + 1}</span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-slate-800 truncate">{c.name}</p>
              <p className="text-xs text-slate-400">{lI(c.count)} accepted quote{lI(c.count) !== 1 ? 's' : ''}</p>
            </div>
            <span className="text-sm font-semibold text-slate-800 tabular-nums flex-shrink-0"><Fig>{fmtCompact(lM(c.total))}</Fig></span>
          </button>
        ))}
        {items.length === 0 && <p className="px-5 py-8 text-center text-sm text-slate-400">No accepted quotes yet.</p>}
      </div>
    </Card>
  );
}

function ActiveWork({ work, navigate, lI }) {
  const [selected, setSelected] = useState(null);
  const stage = work.stages.find(s => s.key === selected);
  const max = Math.max(1, ...work.stages.map(s => s.jobs.length));
  return <Card className="min-w-0 overflow-hidden">
    <div className="dash-card-heading"><div><h2>Active projects</h2><p><Fig>{lI(work.total)}</Fig> in progress · completed work excluded</p></div><button className="dash-text-link" onClick={() => navigate('/jobs')}>View projects <ArrowRight size={13}/></button></div>
    <div className="px-5 py-3 space-y-1">
      {work.stages.map(s => <button key={s.key} aria-expanded={selected === s.key} onClick={() => setSelected(selected === s.key ? null : s.key)} className={`dash-stage ${selected === s.key ? 'is-selected' : ''}`}>
        <span className="text-xs text-slate-600 w-28 shrink-0 text-left">{s.label}</span><span className="h-1.5 bg-slate-100 flex-1 rounded-full overflow-hidden"><span className="block h-full rounded-full bg-amber-600" style={{width:`${s.jobs.length/max*100}%`}}/></span><span className="text-sm font-semibold text-slate-800 w-7 text-right"><Fig>{lI(s.jobs.length)}</Fig></span>
      </button>)}
    </div>
    {stage && <div className="border-t border-slate-100 px-5 py-3"><p className="dash-eyebrow mb-2">{stage.label}</p>{stage.jobs.length ? <ul className="divide-y divide-slate-100">{stage.jobs.map(j => <li key={j.id}><button className="w-full text-left flex items-center gap-2 py-2 text-xs text-slate-700" onClick={() => navigate(`/jobs/${j.id}`)}><span className="flex-1 min-w-0 truncate">{j.jobNumber} · {j.title || 'Project'}</span><ArrowRight size={12}/></button></li>)}</ul> : <p className="text-xs text-slate-500 py-2">No projects at this stage.</p>}</div>}
  </Card>;
}

function UpcomingAgenda({ items, jobs, customers, navigate }) {
  const next = items.slice(0, 4);
  return <Card className="dash-agenda min-w-0 overflow-hidden">
    <div className="dash-card-heading"><div><h2>Coming up</h2><p>Next 7 days · visible open projects</p></div><button className="dash-text-link" onClick={() => navigate('/calendar')}>Calendar <ArrowRight size={13}/></button></div>
    {next.length ? <div className="divide-y divide-slate-100">{next.map(e => {
      const job = jobs.find(j => j.id === e.jobId);
      const customer = customers.find(c => c.id === job?.customerId);
      const at = parseISO(e.at);
      return <button key={e.id} className="dash-agenda-row" onClick={() => navigate(`/jobs/${e.jobId}`)}>
        <span className="dash-date"><span>{format(at, 'MMM')}</span><strong>{format(at, 'd')}</strong></span>
        <span className="flex-1 min-w-0"><span className="block text-sm font-semibold text-slate-800 truncate">{customer?.name || job?.title || e.title}</span><span className="block text-xs text-slate-500 mt-1">{e.kind} · {e.timeUnset ? 'Time not set' : e.allDay ? 'All day' : format(at, 'h:mm a')}{e.tentative ? ' · Proposed' : ''}</span></span><ArrowRight size={14} className="text-slate-400"/>
      </button>;
    })}</div> : <div className="px-5 py-10"><CalendarDays size={22} className="text-slate-400 mb-3"/><p className="text-sm font-medium text-slate-700">No appointments in the next 7 days</p><p className="text-xs text-slate-500 mt-1">Check the calendar to plan the next visit.</p></div>}
    <div className="px-5 py-3 border-t border-slate-100 text-xs text-slate-500">{items.length > 4 ? `${items.length - 4} more in the calendar` : 'Measures and installations in one place'}</div>
  </Card>;
}

// ─── Main Dashboard ────────────────────────────────────────────────────────────
export default function Dashboard() {
  const collapse = useCollapsedSections('dashboard');
  useDataRefresh();
  const navigate  = useNavigate();
  const { isAM = true, displayName = '', isSP } = useProfile() || {};
  const [salesFilter, setSalesFilter] = useState('all');
  const [view, setView] = useState('overview');
  // Range selection persists across refreshes and navigation.
  const RANGE_KEY = 'lusso_dashboard_range';
  const [globalRange, setGlobalRangeState] = useState(() => {
    const stored = localStorage.getItem(RANGE_KEY);
    const valid = stored && (DATE_RANGE_OPTIONS.some(o => o.value === stored) || /^yr\d{4}$/.test(stored));
    return valid ? stored : 'thisfy';
  });
  const setGlobalRange = (v) => { setGlobalRangeState(v); localStorage.setItem(RANGE_KEY, v); };
  const [larpMode, setLarpMode]       = useState(loadLarp);
  // Privacy mode — blur every figure so clients on site can't read them.
  // Always starts hidden each time the dashboard opens (safest on site); the
  // salesperson taps to reveal for the current view only.
  const [privacy, setPrivacy] = useState(true);
  const updatePrivacy = (v) => setPrivacy(v);

  const customers = getCustomersFiltered(isAM, displayName);
  const activity  = getActivity();

  // Website enquiries live in Supabase rather than the local store, so they
  // come through their own cached read instead of getXFiltered().
  const { leads: webLeads, loading: leadsLoading } = useWebLeads();

  // Every salesperson seen anywhere — job assignments AND quote salespeople
  // (the imported history carries names that never appear on a job).
  const salespeople = [...new Set([
    ...getJobsFiltered(isAM, displayName).map(j => j.assignedStaff),
    ...getQuotesFiltered(isAM, displayName).map(q => (q.salesperson || '').trim()),
  ].filter(Boolean))].sort();
  const jobs   = salesFilter === 'all' ? getJobsFiltered(isAM, displayName)   : getJobsFiltered(false, salesFilter);
  const reportableQuotes = reportingQuotes(getQuotesFiltered(isAM, displayName));
  const quotes = salesFilter === 'all' ? reportableQuotes : reportableQuotes.filter(q => q.salesperson === salesFilter);

  const updateLarp = (v) => { setLarpMode(v); saveLarp(v); };

  // Inflation helpers — only active for AMs with larpMode ("presentation") on.
  const larpActive = larpMode && isAM;
  const lI  = (n) => larpActive ? Math.round((n || 0) * 87) : (n || 0);
  const lM  = (v) => larpActive ? ((v || 0) * 237)          : (v || 0);
  const lW  = (p) => (larpActive && p !== null) ? Math.min(100, p * 1.5) : p;
  const larpMul = larpActive ? 237 : 1;

  const recentJobs = useMemo(() =>
    [...jobs].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt)).slice(0, 6),
    [jobs]
  );

  const recentActivity = useMemo(() =>
    [...activity].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 7),
    [activity]
  );

  // ── Trailing 12-month series (for the hero chart + KPI sparklines) ───────────
  const monthly = useMemo(() => {
    const now = new Date();
    const months = Array.from({ length: 12 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1);
      return {
        label: format(d, 'MMM'),
        start: new Date(d.getFullYear(), d.getMonth(), 1),
        end:   new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59),
      };
    });
    return months.map(m => {
      const range = { start: m.start, end: m.end };
      const acc = quotes.filter(q => q.status === 'Accepted' && inRange(wonAt(q), range));
      const created = quotes.filter(q => inRange(q.createdAt, range));
      // Same resolution-based win rate as the KPI: outcomes that happened
      // this month (Expired = loss; open quotes excluded).
      const wins = quotes.filter(q =>
        (q.status === 'Accepted' || q.status === 'Completed') && inRange(wonAt(q), range)).length;
      const losses = quotes.filter(q =>
        (q.status === 'Declined' && inRange(lostDeclinedAt(q), range)) ||
        (q.status === 'Expired'  && inRange(lostExpiredAt(q), range))).length;
      // Gross margin % for the month (only lines with a known cost).
      let sellKnown = 0, gpKnown = 0;
      acc.forEach(q => activeLineItems(q).forEach(li => {
        const c = ((Number(li.unitCostPrice) || 0) + (Number(li.labourCost) || 0)) * (Number(li.quantity) || 1);
        if (c > 0) { const s = lineItemRevenue(li); sellKnown += s; gpKnown += s - c; }
      }));
      return {
        label: m.label,
        acceptedValue: acc.reduce((s, q) => s + quoteTotal(q), 0),
        acceptedCount: acc.length,
        newQuotes: created.length,
        winRate: wins + losses > 0 ? (wins / (wins + losses)) * 100 : 0,
        marginPct: sellKnown > 0 ? (gpKnown / sellKnown) * 100 : 0,
      };
    });
  }, [quotes]);

  const leadSummary = useMemo(() => {
    const range = getDateRange(globalRange);
    return summariseLeadSources(webLeads.filter(l => inRange(l.created_at, range)));
  }, [webLeads, globalRange]);

  // Captured once, so the age maths below is a pure function of state rather
  // than a Date.now() call during render.
  const [mountedAt] = useState(() => Date.now());

  // ── Period analytics (respond to the date-range filter) ──────────────────────
  const analytics = useMemo(() => {
    const cutoff = new Date();
    const range = getDateRange(globalRange, cutoff);
    const prev  = getPreviousPeriod(globalRange, cutoff);

    // Pipeline = open quotes sent (or created) in the SELECTED period. It used
    // to be a fixed 12 months whatever the filter said, so the card ignored the
    // date range every other card on this page obeys — which is most of why it
    // read $4.33M next to Quotient's $1.08M for the same 30 days.
    //
    // Imported history keeps its honest Waiting/Sent statuses, and the window
    // is what stops years-old undecided quotes inflating the number.
    const eligible=projectReminderFilter(jobs);
    const pipelineQuotes = quotes.filter(eligible).filter(q => {
      if (!PIPELINE_STATUSES.includes(q.status)) return false;
      const d = q.sentAt || q.createdAt;
      // A draft with no date at all can't be placed in a period; it is work in
      // hand either way, so it stays in rather than vanishing from every view.
      return d ? inRange(d, range) : true;
    });
    const pipelineValue  = pipelineQuotes.reduce((s, q) => s + quoteTotal(q), 0);

    // Out with customers vs still being written. One total hid the difference,
    // and they call for opposite actions — chase, or finish and send. It is
    // also the gap against Quotient, which only counts what has actually gone
    // out as awaiting acceptance.
    const pipelineOut   = pipelineQuotes.filter(q => q.status !== 'Draft');
    const pipelineDraft = pipelineQuotes.filter(q => q.status === 'Draft');
    const pipelineOutValue   = pipelineOut.reduce((s2, q) => s2 + quoteTotal(q), 0);
    const pipelineDraftValue = pipelineDraft.reduce((s2, q) => s2 + quoteTotal(q), 0);

    // How old the money in the pipeline is. A total says nothing about whether
    // it is live work or quotes nobody has touched in months — on the full
    // history, 642 of the waiting quotes are over a year old.
    // Age is measured as at the END of the period, or today — whichever comes
    // first. Completed historical periods use their closing date; current
    // periods must never age quotes beyond today.
    const nowMs = Math.min(range.end.getTime(), mountedAt);
    const ageOf = (q) => {
      const d = q.sentAt || q.createdAt;
      if (!d) return 0;
      const t = new Date(d).getTime();
      return Number.isFinite(t) ? (nowMs - t) / 86400000 : 0;
    };
    const pipelineAge = [
      { label: '0–30d',  colour: '#2E6E65', value: 0 },
      { label: '31–90d', colour: '#C8A24A', value: 0 },
      { label: '90d+',   colour: '#B45309', value: 0 },
    ];
    pipelineQuotes.forEach(q => {
      const a = ageOf(q);
      pipelineAge[a <= 30 ? 0 : a <= 90 ? 1 : 2].value += quoteTotal(q);
    });

    const accepted     = quotes.filter(q => q.status === 'Accepted' && inRange(wonAt(q), range));
    const acceptedPrev = quotes.filter(q => q.status === 'Accepted' && inRange(wonAt(q), prev));
    const acceptedValue     = accepted.reduce((s, q) => s + quoteTotal(q), 0);
    const acceptedValuePrev = acceptedPrev.reduce((s, q) => s + quoteTotal(q), 0);
    const acceptedAvg       = accepted.length > 0 ? acceptedValue / accepted.length : 0;

    // Win rate — resolution-based: outcomes that HAPPENED in the period,
    // whenever the quote was sent. Wins = accepted in period; losses =
    // declined or expired in period (customers rarely formally decline —
    // quotes mostly lapse, so Expired counts as a loss). Cohort-by-sent-date
    // reads 100% on short recent windows because losses lag wins.
    const resolutionsIn = (r) => {
      const wins = quotes.filter(q =>
        (q.status === 'Accepted' || q.status === 'Completed') && inRange(wonAt(q), r));
      const losses = quotes.filter(q =>
        (q.status === 'Declined' && inRange(lostDeclinedAt(q), r)) ||
        (q.status === 'Expired'  && inRange(lostExpiredAt(q), r)));
      // Split the losses: customers almost never formally decline — a quote
      // mostly just runs out of time. "Resolved" hides which of those happened,
      // and lapsing is the loss channel worth knowing about.
      const lapsed   = quotes.filter(eligible).filter(q => q.status === 'Expired'  && inRange(lostExpiredAt(q), r));
      const declined = quotes.filter(q => q.status === 'Declined' && inRange(lostDeclinedAt(q), r));
      return {
        wins: wins.length, losses: losses.length,
        lapsed: lapsed.length, declined: declined.length,
        lapsedValue: lapsed.reduce((s2, q) => s2 + quoteTotal(q), 0),
      };
    };
    const res     = resolutionsIn(range);
    const resPrev = resolutionsIn(prev);
    const decisions     = res.wins + res.losses;
    const decisionsPrev = resPrev.wins + resPrev.losses;
    const winRate     = decisions > 0     ? (res.wins / decisions) * 100         : null;
    const winRatePrev = decisionsPrev > 0 ? (resPrev.wins / decisionsPrev) * 100 : null;

    return {
      pipelineValue, pipelineCount: pipelineQuotes.length,
      pipelineOutValue, pipelineDraftValue,
      pipelineOutCount: pipelineOut.length, pipelineDraftCount: pipelineDraft.length,
      pipelineAge,
      acceptedCount: accepted.length, acceptedCountPrev: acceptedPrev.length,
      acceptedValue, acceptedValuePrev, acceptedAvg,
      winRate, winRatePrev, decisions,
      wins: res.wins, lapsed: res.lapsed, declined: res.declined,
      lapsedValue: res.lapsedValue, lapsedValuePrev: resPrev.lapsedValue,
    };
  }, [quotes, jobs, globalRange, mountedAt]);

  // ── Top categories + category split (accepted quotes in range) ──────────────
  // Grouped by product CATEGORY (keyword rules over item code + title) —
  // imported Quotient titles are unique room descriptions, so grouping by
  // name would make every line its own "product".
  const products = useMemo(() => {
    const range = getDateRange(globalRange);
    const accepted = quotes.filter(q => q.status === 'Accepted' && inRange(wonAt(q), range));
    const m = {};
    accepted.forEach(q => {
      // Inc-GST, mirroring quoteTotal() — so the category totals reconcile
      // exactly with the Total Revenue KPI for the same period. GST is applied
      // per line: only when the quote includes GST AND the line is taxable
      // (a GST-Free line contributes ex-GST, matching computeQuoteTotals).
      const quoteHasGst = q.includesGST !== false;
      const rate = (Number(q.gstRate) || 10) / 100;
      activeLineItems(q).forEach(li => {
        const name = categorizeProduct(li.productNameSnapshot || li.productType || '', li.description || '');
        if (!m[name]) m[name] = { name, units: 0, revenue: 0, items: {} };
        const qty = Number(li.quantity) || 1;
        const gstMul = (quoteHasGst && li.taxable !== false) ? 1 + rate : 1;
        const rev = lineItemRevenue(li) * gstMul;
        m[name].units   += qty;
        m[name].revenue += rev;
        // Drill-down level: the item code is the actual product ("RB 40 Block");
        // uncoded lines fall back to their title.
        const key = (li.description || '').trim() || (li.productNameSnapshot || '').trim() || 'Unspecified';
        if (!m[name].items[key]) m[name].items[key] = { name: key, units: 0, revenue: 0 };
        m[name].items[key].units   += qty;
        m[name].items[key].revenue += rev;
      });
    });
    let cats = Object.values(m)
      .map(c => ({ ...c, items: Object.values(c.items).sort((a, b) => b.revenue - a.revenue) }))
      .sort((a, b) => b.revenue - a.revenue);
    // Fold the tail into "Other" instead of dropping it, so the category
    // totals cover 100% of the period's revenue.
    if (cats.length > 8) {
      let head = cats.slice(0, 7);
      const rest = cats.slice(7);
      const existingOther = head.find(c => c.name === 'Other');
      if (existingOther) { rest.push(existingOther); head = head.filter(c => c.name !== 'Other'); }
      const other = rest.reduce((acc, c) => ({
        name: 'Other',
        units: acc.units + c.units,
        revenue: acc.revenue + c.revenue,
        items: [...acc.items, ...c.items],
      }), { name: 'Other', units: 0, revenue: 0, items: [] });
      other.items.sort((a, b) => b.revenue - a.revenue);
      cats = [...head, other].sort((a, b) => b.revenue - a.revenue);
    }
    return cats;
  }, [quotes, globalRange]);

  // ── Salesperson leaderboard (accepted/declined in range) ─────────────────────
  const reps = useMemo(() => {
    const range = getDateRange(globalRange);
    const m = {};
    quotes.forEach(q => {
      const name = (q.salesperson || '').trim();
      if (!name) return;
      if (!m[name]) m[name] = { name, won: 0, lost: 0, revenue: 0 };
      if (q.status === 'Accepted' && inRange(wonAt(q), range)) {
        m[name].won += 1; m[name].revenue += quoteTotal(q);
      } else if ((q.status === 'Declined' || q.status === 'Expired') && inRange(q.status === 'Declined' ? lostDeclinedAt(q) : lostExpiredAt(q), range)) {
        // Expired counts as a loss — same win-rate definition as the KPI.
        m[name].lost += 1;
      }
    });
    return Object.values(m)
      .filter(r => r.won + r.lost > 0)
      .map(r => ({ ...r, winRate: r.won + r.lost > 0 ? (r.won / (r.won + r.lost)) * 100 : null }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);
  }, [quotes, globalRange]);

  // ── Insight metrics: margin, decision time, sent→won, repeat business ───────
  const insights = useMemo(() => {
    const range = getDateRange(globalRange);
    const accepted = quotes.filter(q => q.status === 'Accepted' && inRange(wonAt(q), range));

    // Gross margin (ex-GST — GST isn't profit). Only lines with a known cost
    // count, and we report how much of the revenue that covers.
    let sell = 0, sellKnown = 0, gpKnown = 0;
    accepted.forEach(q => activeLineItems(q).forEach(li => {
      const s = lineItemRevenue(li);
      sell += s;
      const c = ((Number(li.unitCostPrice) || 0) + (Number(li.labourCost) || 0)) * (Number(li.quantity) || 1);
      if (c > 0) { sellKnown += s; gpKnown += s - c; }
    }));
    const marginPct  = sellKnown > 0 ? (gpKnown / sellKnown) * 100 : null;
    // Discount lines (negative, no cost) can push the ratio past 100 — cap it.
    const knownShare = sell > 0 ? Math.min(100, (sellKnown / sell) * 100) : 0;

    // Decision time: days from sent → accepted for wins in the period.
    // Wins accepted within an hour of sending are on-the-spot sales (entered
    // in one sitting after the consult) — a close-rate stat, not a customer
    // decision interval, so they're reported separately and excluded from
    // the median. Verified against the data: 375 wins share the exact same
    // send/accept second.
    // Quotes are written up and sent after the appointment, not during it — so
    // a win recorded as accepted within an hour of sending was NOT a customer
    // deciding fast. It was agreed before the quote existed, and sent and
    // accepted were ticked in one action: 384 of these share the exact same
    // second and another 146 are under a minute apart. There is no decision
    // interval in the record for them, so they are reported as what they are
    // — already agreed when sent — and kept out of the median, which would
    // otherwise be dragged toward zero by a data-entry artefact.
    const HOUR = 1 / 24;
    const daysAll = accepted
      .filter(q => q.sentAt && q.acceptedAt)
      .map(q => (new Date(q.acceptedAt) - new Date(q.sentAt)) / 86400000)
      .filter(d => d >= 0 && d < 365)
      .sort((a, b) => a - b);
    const instant    = daysAll.filter(d => d < HOUR).length;
    const considered = daysAll.filter(d => d >= HOUR);
    const medianDays = considered.length ? Math.round(considered[Math.floor(considered.length / 2)]) : null;
    // The 75th percentile, so the card can say how long the slower three
    // quarters actually take rather than only the midpoint.
    const p75Days = considered.length ? Math.round(considered[Math.floor(considered.length * 0.75)]) : null;
    const instantPct = daysAll.length ? (instant / daysAll.length) * 100 : null;
    const buckets = [['Agreed before sending', instant], ['Same week', 0], ['1–2 wks', 0], ['2–4 wks', 0], ['1–2 mths', 0], ['2 mths+', 0]];
    considered.forEach(d => { buckets[d <= 7 ? 1 : d <= 14 ? 2 : d <= 30 ? 3 : d <= 60 ? 4 : 5][1]++; });

    // Sent → won for quotes sent in the period (long-range conversion view).
    const sentIn = quotes.filter(q => q.sentAt && inRange(q.sentAt, range));
    const wonOfSent = sentIn.filter(q => q.status === 'Accepted' || q.status === 'Completed').length;

    // Repeat business: share of the period's accepted revenue from customers
    // who had already accepted an earlier quote (any time).
    const firstWin = new Map();
    quotes.forEach(q => {
      if (q.status !== 'Accepted' && q.status !== 'Completed') return;
      const t = new Date(wonAt(q)).getTime();
      if (!Number.isFinite(t)) return;
      if (!firstWin.has(q.customerId) || t < firstWin.get(q.customerId)) firstWin.set(q.customerId, t);
    });
    let repeatRev = 0, totalRev = 0;
    const repeatCusts = new Set();
    accepted.forEach(q => {
      const t = new Date(wonAt(q)).getTime();
      const v = quoteTotal(q);
      totalRev += v;
      if (firstWin.get(q.customerId) < t) { repeatRev += v; repeatCusts.add(q.customerId); }
    });
    const repeatPct = totalRev > 0 ? (repeatRev / totalRev) * 100 : null;

    return {
      marginValue: gpKnown, marginPct, knownShare,
      medianDays, p75Days, decisionCount: daysAll.length, instantPct, buckets,
      sentCount: sentIn.length, wonOfSent,
      repeatPct, repeatCount: repeatCusts.size,
    };
  }, [quotes, globalRange]);

  // ── Seasonality: average accepted revenue per calendar month, all years ─────
  const seasonality = useMemo(() => {
    const sums = Array(12).fill(0);
    const years = new Set();
    quotes.forEach(q => {
      if (q.status !== 'Accepted') return;
      const d = wonAt(q);
      if (!d) return;
      const dt = new Date(d);
      if (Number.isNaN(dt.getTime())) return;
      years.add(dt.getFullYear());
      sums[dt.getMonth()] += quoteTotal(q);
    });
    const n = Math.max(1, years.size);
    return { avg: sums.map(s => s / n), years: years.size };
  }, [quotes]);

  // ── Top customers by lifetime accepted value ─────────────────────────────────
  const topCustomers = useMemo(() => {
    const m = new Map();
    quotes.forEach(q => {
      if (q.status !== 'Accepted' && q.status !== 'Completed') return;
      if (!m.has(q.customerId)) m.set(q.customerId, { customerId: q.customerId, total: 0, count: 0 });
      const e = m.get(q.customerId);
      e.total += quoteTotal(q); e.count += 1;
    });
    return [...m.values()].sort((a, b) => b.total - a.total).slice(0, 5)
      .map(e => ({ ...e, name: customers.find(c => c.id === e.customerId)?.name || 'Customer' }));
  }, [quotes, customers]);

  // ── Follow-ups: recent open quotes never opened, or expiring soon ───────────
  // `followUpTick` is bumped after a send or a skip so the list recomputes
  // against the freshly written store, rather than the snapshot it memoised.
  const [followUpTick, setFollowUpTick] = useState(0);
  const [followUpBusy, setFollowUpBusy] = useState(null);
  const [followUpSent, setFollowUpSent] = useState(() => new Set());

  const followUps = useMemo(
    () => computeFollowUps(quotes.filter(projectReminderFilter(jobs)), getDismissedFollowUpIds(), mountedAt),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [quotes, jobs, mountedAt, followUpTick],
  );

  const sendFollowUp = async (q) => {
    if (followUpBusy) return;
    setFollowUpBusy(q.id);
    try {
      const { customer, unconfirmed } = await deliverQuoteFollowUp(q.id, { user: displayName || 'Admin' });
      setFollowUpSent(prev => new Set(prev).add(q.id));
      window.dispatchEvent(new CustomEvent('lusso:toast', { detail: {
        message: unconfirmed
          ? `Follow-up for ${quoteReference(q)} was accepted by the mail service but not confirmed.`
          : `Follow-up sent to ${customer.email}.`,
        type: unconfirmed ? 'info' : 'success',
      } }));
    } catch (err) {
      // deliverQuoteFollowUp throws messages written to be shown as-is.
      window.dispatchEvent(new CustomEvent('lusso:toast', { detail: {
        message: err?.message || 'Could not send the follow-up.', type: 'error',
      } }));
    } finally {
      setFollowUpBusy(null);
      setFollowUpTick(t => t + 1);
    }
  };

  const skipFollowUp = (q) => {
    dismissQuoteFollowUp(q.id);
    setFollowUpTick(t => t + 1);
    window.dispatchEvent(new CustomEvent('lusso:toast', { detail: {
      message: `${quoteReference(q) || 'Quote'} won't be suggested for follow-up again.`, type: 'success',
    } }));
  };

  // ── This-calendar-month progress (for targets) ───────────────────────────────
  const monthProgress = useMemo(() => {
    const now = new Date();
    const range = { start: new Date(now.getFullYear(), now.getMonth(), 1), end: now };
    const acc = quotes.filter(q => q.status === 'Accepted' && inRange(wonAt(q), range));
    return {
      revenue:      acc.reduce((s, q) => s + quoteTotal(q), 0),
      quotesWon:    acc.length,
      newCustomers: customers.filter(c => inRange(c.createdAt, range)).length,
    };
  }, [quotes, customers]);

  // Hero revenue chart + monthly/yearly toggle.
  const [revView, setRevView] = useState('monthly');
  // Which stat card is expanded, if any. Null closes the layer.
  const [detail, setDetail] = useState(null);
  const yearly = useMemo(() => {
    const cur = new Date().getMonth() >= 6 ? new Date().getFullYear() + 1 : new Date().getFullYear();
    const rows = [];
    for (let y = cur - 4; y <= cur; y++) {
      const fy  = getAusFY(y);
      const fyQ = quotes.filter(q => q.status === 'Accepted' && inRange(wonAt(q), fy));
      rows.push({ label: `FY${String(y - 1).slice(-2)}/${String(y).slice(-2)}`, value: fyQ.reduce((s, q) => s + quoteTotal(q), 0), count: fyQ.length });
    }
    return rows;
  }, [quotes]);

  const rangeLabel = yearValue(globalRange)
    || DATE_RANGE_OPTIONS.find(o => o.value === globalRange)?.label
    || '';

  // ── PDF report export — snapshots exactly what's on screen ──────────────────
  const [exporting, setExporting] = useState(false);
  const handleExportPdf = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const reportRange = getDateRange(globalRange);
      await downloadDashboardReport({
        periodLabel: rangeLabel,
        periodDates: `${format(reportRange.start, 'd MMM yyyy')} – ${format(reportRange.end, 'd MMM yyyy')}`,
        salesperson: salesFilter !== 'all' ? salesFilter : null,
        generatedAt: format(new Date(), 'd MMM yyyy, h:mm a'),
        revenue: lM(analytics.acceptedValue),
        revenueDeltaPct: analytics.acceptedValuePrev > 0
          ? ((analytics.acceptedValue - analytics.acceptedValuePrev) / analytics.acceptedValuePrev) * 100 : null,
        pipelineValue: lM(analytics.pipelineValue),
        pipelineCount: lI(analytics.pipelineCount),
        quotesWon: lI(analytics.acceptedCount),
        avgQuote: lM(analytics.acceptedAvg),
        winRate: analytics.winRate !== null ? lW(analytics.winRate) : null,
        decisions: lI(analytics.decisions),
        marginValue: insights.marginPct !== null ? lM(insights.marginValue) : null,
        marginPct: insights.marginPct,
        knownShare: insights.knownShare,
        medianDays: insights.medianDays,
        instantPct: insights.instantPct,
        repeatPct: insights.repeatPct !== null ? lW(insights.repeatPct) : null,
        repeatCount: lI(insights.repeatCount),
        buckets: insights.buckets.map(([label, n]) => [label, lI(n)]),
        categories: products.map(p => ({ name: p.name, units: lI(p.units), revenue: lM(p.revenue) })),
        topCustomers: topCustomers.map(c => ({ name: c.name, count: lI(c.count), total: lM(c.total) })),
        reps: reps.map(r => ({ name: r.name, won: lI(r.won), winRate: r.winRate !== null ? lW(r.winRate) : null, revenue: lM(r.revenue) })),
        seasonality: { avg: seasonality.avg.map(v => lM(v)), years: seasonality.years },
        followUps: followUps.map(f => ({
          customer: customers.find(c => c.id === f.q.customerId)?.name || 'Customer',
          quoteNumber: quoteReference(f.q) || '—',
          value: lM(quoteTotal(f.q)),
          sentDays: f.sentDays, expDays: f.expDays,
          unopened: f.unopened, expiring: f.expiring,
        })),
      });
    } catch (e) {
      console.error('[dashboard] PDF export failed:', e);
      window.alert(`PDF export failed: ${e.message}`);
    } finally {
      setExporting(false);
    }
  };

  // Calendar years covered by the quote history (newest first) — feeds the
  // range dropdown so imported years like 2015 are directly selectable.
  const quoteYears = useMemo(() => {
    const ys = new Set();
    quotes.forEach(q => {
      const d = q.sentAt || q.createdAt;
      if (d) ys.add(Number(d.slice(0, 4)));
    });
    return [...ys].filter(y => y >= 2000).sort((a, b) => b - a);
  }, [quotes]);

  const work = activeWorkStages(jobs);
  const agenda = upcomingWork(jobs, getCalendarEvents(), getInstallRequests());
  const comparisonRange = getDateRange(globalRange);
  const previousRange = getPreviousPeriod(globalRange);
  const periodDates = `${format(comparisonRange.start, 'd MMM yyyy')} – ${format(comparisonRange.end, 'd MMM yyyy')}`;
  const comparisonDates = `${format(previousRange.start, 'd MMM yyyy')} – ${format(previousRange.end, 'd MMM yyyy')}`;

  const revValues = revView === 'monthly'
    ? monthly.map(m => m.acceptedValue * larpMul)
    : yearly.map(y => y.value * larpMul);
  const revLabels = revView === 'monthly' ? monthly.map(m => m.label) : yearly.map(y => y.label);
  const revTotal  = revValues.reduce((s, v) => s + v, 0);

  // ── Expanded stat cards ──────────────────────────────────────────────────
  // One descriptor per card: the headline it already shows, the series behind
  // it over the period, the parts it is made of, and the way through to the
  // records. Built here because this is where analytics, monthly and insights
  // are in scope — and every figure goes through the same lM/lI/lW masking the
  // cards use, so Hidden mode stays hidden when a card is opened.
  const mLabels = monthly.map(m => m.label);

  // A month with no resolved quotes has no win rate, and one with no cost
  // prices has no margin. The charts plot a null as zero, which reads as a
  // collapse rather than an absence — so those months are dropped, labels and
  // all, instead of being drawn at the floor. Counts and revenue keep their
  // zeros: a month with no sales really did take nothing.
  const definedSeries = (pick) => {
    const pairs = monthly
      .map(m => [pick(m), m.label])
      .filter(([v]) => v !== null && v !== undefined && !Number.isNaN(v));
    return pairs.length > 1
      ? { values: pairs.map(([v]) => v), xLabels: pairs.map(([, l]) => l) }
      : null;
  };
  const winRateSeries = definedSeries(m => m.winRate);
  const marginSeries  = definedSeries(m => m.marginPct);
  const details = {
    revenue: {
      icon: DollarSign, label: 'Won revenue',
      value: fmt$(lM(analytics.acceptedValue)),
      delta: <DeltaBadge current={analytics.acceptedValue} previous={analytics.acceptedValuePrev} />,
      caption: `vs same time last year · ${rangeLabel}`,
      series: { label: 'Accepted value by month', values: monthly.map(m => lM(m.acceptedValue)), xLabels: mLabels, color: ACCENT, format: fmtCompact },
      rows: [
        { label: 'Quotes won', value: lI(analytics.acceptedCount) },
        { label: 'Average won quote', value: fmt$(lM(analytics.acceptedAvg)) },
        { label: 'Same period last year', value: fmt$(lM(analytics.acceptedValuePrev)) },
      ],
      action: { label: 'Open jobs', onClick: () => navigate('/jobs') },
    },
    pipeline: {
      icon: BarChart2, label: 'Open quote value',
      value: fmt$(lM(analytics.pipelineValue)),
      caption: `${lI(analytics.pipelineCount)} open quote${lI(analytics.pipelineCount) === 1 ? '' : 's'}`,
      series: { label: 'Quotes raised by month', values: monthly.map(m => lI(m.newQuotes)), xLabels: mLabels, color: '#2E6E65', format: (v) => Math.round(v) },
      rows: [
        { label: 'Out with the customer', value: lI(analytics.pipelineOutCount) },
        { label: 'Still in draft', value: lI(analytics.pipelineDraftCount) },
        ...analytics.pipelineAge.filter(b => b.value > 0).map(b => ({
          label: `Age ${b.label}`, value: fmt$(lM(b.value)), bar: b.value, colour: b.colour,
        })),
      ],
      note: 'Age bands are proportional to value, not count — ten small fresh quotes should not outweigh one large stale one.',
      action: { label: 'Open jobs', onClick: () => navigate('/jobs') },
    },
    won: {
      icon: CheckCircle2, label: 'Quotes Won',
      value: lI(analytics.acceptedCount),
      delta: <DeltaBadge current={analytics.acceptedCount} previous={analytics.acceptedCountPrev} />,
      caption: `accepted · ${rangeLabel}`,
      series: { label: 'Quotes won by month', values: monthly.map(m => lI(m.acceptedCount)), xLabels: mLabels, color: '#16A34A', format: (v) => Math.round(v) },
      rows: [
        { label: 'Value won', value: fmt$(lM(analytics.acceptedValue)) },
        { label: 'Average won quote', value: fmt$(lM(analytics.acceptedAvg)) },
        { label: 'Same period last year', value: lI(analytics.acceptedCountPrev) },
      ],
      action: { label: 'Open jobs', onClick: () => navigate('/jobs') },
    },
    winRate: {
      icon: Percent, label: 'Win Rate',
      value: analytics.winRate !== null ? `${lW(analytics.winRate).toFixed(0)}%` : '—',
      delta: analytics.winRate !== null && analytics.winRatePrev !== null
        ? <DeltaBadge current={analytics.winRate} previous={analytics.winRatePrev} points /> : null,
      caption: `of ${lI(analytics.decisions)} resolved quote${lI(analytics.decisions) === 1 ? '' : 's'}`,
      series: winRateSeries && {
        label: 'Win rate by month', values: winRateSeries.values.map(lW),
        xLabels: winRateSeries.xLabels, color: '#9333EA', format: (v) => `${Math.round(v)}%`,
      },
      rows: [
        { label: 'Won', value: lI(analytics.wins), bar: analytics.wins, colour: '#16A34A' },
        { label: 'Lapsed — expired unanswered', value: lI(analytics.lapsed), bar: analytics.lapsed, colour: '#F59E0B' },
        { label: 'Declined', value: lI(analytics.declined), bar: analytics.declined, colour: '#DC2626' },
      ],
      note: 'Lapsing, not declining, is how most of these are lost — a quote nobody answered counts against the rate just as a no does.',
      action: { label: 'Open jobs', onClick: () => navigate('/jobs') },
    },
    margin: {
      icon: TrendingUp, label: 'Gross profit',
      value: insights.marginPct !== null ? fmt$(lM(insights.marginValue)) : '—',
      delta: insights.marginPct !== null
        ? <span className="text-xs font-semibold text-green-600"><Fig>{insights.marginPct.toFixed(0)}%</Fig></span> : null,
      caption: insights.marginPct !== null ? 'margin on won work' : 'no cost prices in period',
      series: marginSeries && {
        label: 'Margin % by month', values: marginSeries.values,
        xLabels: marginSeries.xLabels, color: '#16A34A', format: (v) => `${Math.round(v)}%`,
      },
      rows: insights.marginPct !== null ? [
        { label: 'Revenue won', value: fmt$(lM(analytics.acceptedValue)) },
        { label: 'Margin', value: fmt$(lM(insights.marginValue)) },
        { label: 'Costs known for', value: `${insights.knownShare.toFixed(0)}% of revenue` },
      ] : [],
      note: 'Only lines with a cost price count. The lower the coverage, the more this is an estimate.',
    },
    lapsed: {
      icon: CalendarX, label: 'Lapsed',
      value: fmt$(lM(analytics.lapsedValue)),
      delta: analytics.lapsed > 0
        ? <span className="text-xs font-semibold text-red-600"><Fig>{lI(analytics.lapsed)}</Fig></span> : null,
      caption: analytics.lapsed > 0
        ? `quote${lI(analytics.lapsed) === 1 ? '' : 's'} expired unanswered · ${rangeLabel}`
        : 'nothing lapsed this period',
      rows: [
        { label: 'Quotes lapsed', value: lI(analytics.lapsed) },
        { label: 'Value lapsed', value: fmt$(lM(analytics.lapsedValue)) },
        { label: 'Won in the same period', value: lI(analytics.wins) },
      ],
      note: 'These expired without an answer either way. They are the cheapest pipeline you have — the work is already done.',
      action: {
        label: 'See these quotes',
        onClick: () => {
          const r = getDateRange(globalRange);
          navigate(`/jobs?quoteExpiry=lapsed&from=${r.start.toISOString().slice(0, 10)}&to=${r.end.toISOString().slice(0, 10)}`);
        },
      },
    },
    repeat: {
      icon: Users, label: 'Repeat Revenue',
      value: insights.repeatPct !== null ? `${lW(insights.repeatPct).toFixed(0)}%` : '—',
      caption: insights.repeatPct !== null
        ? `of won revenue came from customers you had already sold to · ${rangeLabel}`
        : 'no accepted quotes in period',
      rows: insights.repeatPct !== null ? [
        { label: 'Returning customers', value: lI(insights.repeatCount) },
        { label: 'Share of won revenue', value: `${lW(insights.repeatPct).toFixed(0)}%` },
        { label: 'Total revenue won', value: fmt$(lM(analytics.acceptedValue)) },
      ] : [],
      note: 'Work won from someone already on the books. It costs nothing to acquire, so a rising share is the cheapest growth there is.',
      action: { label: 'Open customers', onClick: () => navigate('/customers') },
    },
    daysToWin: {
      icon: Timer, label: 'Days to Win',
      value: insights.medianDays !== null ? `${insights.medianDays}d` : '—',
      caption: 'median, for the ones that waited on the customer',
      rows: (insights.buckets ?? []).map(([label, n]) => ({ label, value: lI(n), bar: n })),
      note: 'Quotes go out after the appointment, so “agreed before sending” means the job was already won and the paperwork followed. Those carry no decision time and sit outside the median.',
    },
  };

  const marginCard = (
        <StatCard
          icon={TrendingUp} label="Gross profit" delay={60}
          {...(insights.marginPct !== null
            ? { raw: lM(insights.marginValue), format: fmtCompact }
            : { value: '—' })}
          delta={insights.marginPct !== null
            ? <span className="text-xs font-semibold text-green-600"><Fig>{insights.marginPct.toFixed(0)}%</Fig></span> : null}
          caption={insights.marginPct !== null
            ? `gross margin · costs known for ${insights.knownShare.toFixed(0)}% of revenue`
            : 'no cost prices in period'}
          sparkColor="#16A34A"
          onClick={() => setDetail(details.margin)}
        />
  );

  return (
    <PrivacyCtx.Provider value={privacy}>
    <StatDetail card={detail} onClose={() => setDetail(null)} />
    <div className="lusso-dashboard p-4 sm:p-6 lg:p-8 max-w-[1440px] mx-auto space-y-6">

      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div className="min-w-0">
          <p className="dash-eyebrow">{format(new Date(), 'EEEE, d MMMM')}</p>
          <h1 className="text-[28px] sm:text-[32px] font-semibold tracking-tight text-slate-900">Dashboard</h1>
          <p className="text-slate-500 text-sm mt-0.5">
            {isSP
              ? `${displayName}, here’s your work and sales at a glance.`
              : "Your work, your pipeline, and where to focus next."}
          </p>
        </div>
        <div className="dash-header-tools flex items-center gap-2 flex-wrap flex-shrink-0">
          {isAM && salespeople.length > 0 && (
            <div className="relative">
              <select
                aria-label="Salesperson"
                value={salesFilter}
                onChange={e => setSalesFilter(e.target.value)}
                className="appearance-none text-xs font-medium text-slate-600 bg-white hover:bg-slate-50 rounded-lg pl-3 pr-7 py-2 border border-slate-200 cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-400 transition-colors"
              >
                <option value="all">All salespeople</option>
                {salespeople.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
              <ChevronDown size={12} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            </div>
          )}
          <button className="dash-primary" onClick={() => navigate('/today')}><CalendarDays size={15}/> Today’s work <ArrowRight size={14}/></button>
          <button
            onClick={() => updatePrivacy(!privacy)}
            title={privacy ? 'Figures hidden — tap to show' : 'Hide figures (for when clients can see the screen)'}
            aria-pressed={privacy}
            className={`flex items-center justify-center gap-1.5 rounded-lg p-2 sm:px-3 border transition-colors ${
              privacy ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {privacy ? <EyeOff size={15} /> : <Eye size={15} />}
            <span className="hidden sm:inline text-xs font-medium">{privacy ? 'Hidden' : 'Hide figures'}</span>
          </button>
          <details className="dash-more"><summary aria-label="Dashboard options" title="Dashboard options"><MoreHorizontal size={16}/></summary><div className="dash-more-menu">
          <button
            onClick={handleExportPdf}
            disabled={exporting}
            title="Export PDF report"
            className="flex items-center justify-center gap-1.5 rounded-lg p-2 sm:px-3 border bg-white text-slate-500 border-slate-200 hover:bg-slate-50 disabled:opacity-50 transition-colors"
          >
            <FileDown size={15} />
            <span className="text-xs font-medium">{exporting ? 'Exporting…' : 'Report'}</span>
          </button>
          {isAM && (
            <button
              onClick={() => updateLarp(!larpMode)}
              title="Presentation mode"
              className={`flex items-center justify-center rounded-lg p-2 border transition-colors ${
                larpMode ? 'bg-amber-500 text-white border-amber-500' : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <SlidersHorizontal size={15} /><span className="text-xs">Presentation mode</span>
            </button>
          )}          </div></details>
        </div>
      </div>

      {/* ── Presentation-mode banner ─────────────────────────────────────────── */}
      {larpActive && (
        <div className="flex items-center justify-between px-4 py-2 bg-amber-50 border border-amber-200 rounded-xl">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
            <span className="text-xs font-semibold text-amber-700 tracking-wide uppercase">Presentation mode</span>
          </div>
          <button onClick={() => updateLarp(false)} className="text-xs text-amber-600 hover:text-amber-800 font-medium transition-colors">
            Disable
          </button>
        </div>
      )}

      <nav className="dash-tabs" aria-label="Dashboard views">
        {[['overview', 'Overview'], ['performance', 'Sales performance'], ['customers', 'Customers & products']].map(([id, label]) => (
          <button key={id} aria-current={view === id ? 'page' : undefined} onClick={() => {setView(id);setDetail(null);}}>{label}</button>
        ))}
      </nav>

      {view !== 'customers' && <>
        <div className="dash-report-heading">
          <div><h2>{view === 'overview' ? 'Sales at a glance' : 'Sales performance'}</h2><p>{periodDates}<span className="block sm:inline"> · compared with {comparisonDates}</span></p></div>
          <div className="flex items-center gap-2 flex-wrap">          <DateRangeSelect value={globalRange} onChange={setGlobalRange} years={quoteYears} />
</div>
        </div>
      {/* ── Row 1 · KPI stat cards ───────────────────────────────────────────── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard
          icon={DollarSign} label="Won revenue"
          raw={lM(analytics.acceptedValue)} format={fmtCompact}
          valueTitle={fmt$(lM(analytics.acceptedValue))}
          delta={<DeltaBadge current={analytics.acceptedValue} previous={analytics.acceptedValuePrev} />}
          caption={`${lI(analytics.acceptedCount)} accepted quotes`}
          onClick={() => setDetail(details.revenue)}
        />
        <StatCard
          icon={BarChart2} label="Open quote value" delay={70}
          raw={lM(analytics.pipelineValue)} format={fmtCompact}
          valueTitle={fmt$(lM(analytics.pipelineValue))}
          delta={<span className="text-xs font-semibold text-blue-600"><Fig>{lI(analytics.pipelineCount)}</Fig></span>}
          caption={analytics.pipelineDraftCount > 0
            // Out vs draft: one is waiting on the customer, the other is
            // waiting on us. Opposite actions, so they shouldn't read as one.
            ? `open · ${lI(analytics.pipelineOutCount)} out, ${lI(analytics.pipelineDraftCount)} draft`
            : `open quote${lI(analytics.pipelineCount) !== 1 ? 's' : ''} · ${rangeLabel}`}
          footer={view === 'performance' ? <AgeBar bands={analytics.pipelineAge} infl={lM} /> : null}
          sparkColor="#2E6E65"
          onClick={() => setDetail(details.pipeline)}
        />
        {view === 'performance' ? (
        <StatCard
          icon={CheckCircle2} label="Quotes Won" delay={140}
          raw={lI(analytics.acceptedCount)} format={(v) => Math.round(v)}
          delta={<DeltaBadge current={analytics.acceptedCount} previous={analytics.acceptedCountPrev} />}
          caption={<>avg <Fig>{fmtCompact(lM(analytics.acceptedAvg))}</Fig></>}
          sparkColor="#16A34A"
          onClick={() => setDetail(details.won)}
        />
        ) : marginCard}
        <StatCard
          icon={Percent} label="Win Rate" delay={210}
          {...(analytics.winRate !== null
            ? { raw: lW(analytics.winRate), format: (v) => `${v.toFixed(0)}%` }
            : { value: '—' })}
          delta={analytics.winRate !== null && analytics.winRatePrev !== null
            ? <DeltaBadge current={analytics.winRate} previous={analytics.winRatePrev} points /> : null}
          caption={analytics.decisions > 0
            // Show the working. "of 14 resolved quotes" gave no way to tell a
            // good month from one where nothing was decided, and no hint that
            // lapsing — not declining — is how these are lost.
            ? [`${lI(analytics.wins)} won`,
               analytics.lapsed   ? `${lI(analytics.lapsed)} lapsed` : null,
               analytics.declined ? `${lI(analytics.declined)} declined` : null,
              ].filter(Boolean).join(' · ')
            : 'no resolved quotes yet'}
          sparkColor="#9333EA"
          onClick={() => setDetail(details.winRate)}
        />
      </div>

      {/* ── Row 1b · Insight KPIs: margin, decision speed, repeat business ────── */}
      {view === 'performance' && <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {marginCard}
        <StatCard
          icon={CalendarX} label="Lapsed" delay={100}
          raw={lM(analytics.lapsedValue)} format={fmtCompact}
          valueTitle={fmt$(lM(analytics.lapsedValue))}
          delta={analytics.lapsed > 0
            ? <span className="text-xs font-semibold text-red-600"><Fig>{lI(analytics.lapsed)}</Fig></span>
            : null}
          caption={analytics.lapsed > 0
            ? `quote${lI(analytics.lapsed) !== 1 ? 's' : ''} expired unanswered`
            : 'nothing lapsed this period'}
          // Carries the period with it, so the list you land on is the quotes
          // this card counted — not all 723 that have ever lapsed.
          onClick={() => setDetail(details.lapsed)}
        />
        <StatCard
          icon={Timer} label="Days to Win" delay={120}
          {...(insights.medianDays !== null
            ? { raw: insights.medianDays, format: (v) => `${Math.round(v)}d` }
            : { value: '—' })}
          delta={insights.instantPct !== null
            ? <span className="text-xs font-semibold text-teal-700">{insights.instantPct.toFixed(0)}% pre-agreed</span>
            : null}
          caption={insights.medianDays !== null
            // A median alone says nothing about the tail — half the point of
            // the number is knowing how long the slow ones take.
            ? (insights.p75Days !== null
                // Terse because the delta badge shares this row — "3 in 4
                // within 12 days" truncated to "3 in 4 wit…" on a narrow card.
                ? `median · 75% ≤ ${insights.p75Days}d`
                : 'median wait')
            : 'no wins with dates in period'}
          onClick={() => setDetail(details.daysToWin)}
        />
        <StatCard
          icon={Users} label="Repeat Revenue" delay={180}
          {...(insights.repeatPct !== null
            ? { raw: lW(insights.repeatPct), format: (v) => `${v.toFixed(0)}%` }
            : { value: '—' })}
          caption={insights.repeatPct !== null
            ? `from ${lI(insights.repeatCount)} returning customer${lI(insights.repeatCount) !== 1 ? 's' : ''}`
            : 'no accepted quotes in period'}
          onClick={() => setDetail(details.repeat)}
        />
      </div>}

      </>}
      {view === 'overview' && <>
        <div className="dash-section-heading"><div><h2>Keep work moving</h2><p>Current open work · independent of the sales reporting period</p></div></div>
        <div className="grid grid-cols-1 xl:grid-cols-[1.5fr_1fr] gap-5 items-start">
          <NeedsAttention jobs={jobs} quotes={quotes} customers={customers} navigate={navigate} infl={lI}/>
          <UpcomingAgenda items={agenda} jobs={jobs} customers={customers} navigate={navigate}/>
        </div>
      </>}

      {view !== 'customers' && <>
      {/* ── Row 2 · Revenue area chart + Pipeline donut ──────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 animate-fade-up" style={{ animationDelay: '200ms' }}>
        <Card className="lg:col-span-2 min-w-0">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-semibold text-slate-800 text-sm flex items-center gap-2">
                <BarChart2 size={15} className="text-amber-500" /> Won revenue
              </h2>
              <p className="text-xs text-slate-400 mt-0.5 truncate">
                {revView === 'monthly' ? 'Last 12 months · independent of reporting period' : 'Full financial years · current year to date'} · <Fig>{fmt$(revTotal)}</Fig> accepted
              </p>
            </div>
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 flex-shrink-0">
              {['monthly', 'yearly'].map(v => (
                <button
                  key={v}
                  onClick={() => setRevView(v)}
                  className={`text-xs font-medium px-2.5 py-1 rounded-md transition-colors ${
                    revView === v ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                  }`}
                >
                  {v === 'monthly' ? 'Monthly' : 'Yearly'}
                </button>
              ))}
            </div>
          </div>
          <div className="px-2 pt-4 pb-2">
            <AreaChart values={revValues} xLabels={revLabels} color={ACCENT} height={230} />
          </div>
        </Card>

        {view === 'overview' ? <ActiveWork work={work} navigate={navigate} lI={lI}/> :
          <div className="space-y-5"><TargetsCard revenue={monthProgress.revenue} quotesWon={monthProgress.quotesWon} newCustomers={monthProgress.newCustomers} lM={lM} lI={lI}/><DecisionTime insights={insights} lI={lI}/></div>}
      </div>
      </>}

      {view === 'overview' && <>
      {/* ── Row 1c · Follow-ups + Decision time ─────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-1 gap-6 animate-fade-up" style={{ animationDelay: '160ms' }}>
        <div className="lg:col-span-1 min-w-0">
          <FollowUps
            items={followUps} customers={customers} navigate={navigate} lM={lM}
            onSend={sendFollowUp} onSkip={skipFollowUp}
            busyId={followUpBusy} sentIds={followUpSent}
          />
        </div>

      </div>

      {/* ── Row 5 · Recent jobs table + Activity feed ────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start animate-fade-up" style={{ animationDelay: '440ms' }}>
        <CollapsibleSection
          className="lg:col-span-2 min-w-0 overflow-hidden"
          bodyClass=""
          id="recentjobs" collapse={collapse} title="Recent projects" defaultOpen={false}
          actions={<button onClick={() => navigate('/jobs')} className="text-xs text-amber-600 hover:underline flex items-center gap-1">View all <ArrowRight size={12} /></button>}
        >
          {/* Phone: stacked rows — no sideways scrolling */}
          <div className="sm:hidden divide-y divide-slate-50">
            {recentJobs.map(job => {
              const cust = customers.find(c => c.id === job.customerId);
              return (
                <button
                  key={job.id}
                  onClick={() => navigate(`/jobs/${job.id}`)}
                  className="w-full px-4 py-3 text-left hover:bg-slate-50 transition-colors flex items-center gap-3"
                >
                  <div className="w-8 h-8 rounded-lg bg-amber-100 flex items-center justify-center flex-shrink-0">
                    <span className="text-amber-700 font-bold text-xs">{cust?.name?.charAt(0) || 'J'}</span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-slate-800 truncate">{cust?.name || 'Customer'}</p>
                    <p className="text-xs text-slate-400 truncate">
                      {job.jobNumber}
                    </p>
                  </div>
                  <StatusBadge status={job.status} size="sm" />
                </button>
              );
            })}
            {recentJobs.length === 0 && (
              <p className="px-4 py-8 text-center text-sm text-slate-400">No jobs yet.</p>
            )}
          </div>
          {/* Tablet/desktop: full table */}
          <div className="hidden sm:block overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-100 text-xs text-slate-500">
                  <th className="px-5 py-2.5 text-left font-medium">Customer</th>
                  <th className="px-5 py-2.5 text-left font-medium whitespace-nowrap">Job</th>
                  <th className="px-5 py-2.5 text-left font-medium">Status</th>
                  <th className="px-5 py-2.5 text-right font-medium whitespace-nowrap">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {recentJobs.map(job => {
                  const cust = customers.find(c => c.id === job.customerId);
                  return (
                    <tr
                      key={job.id}
                      onClick={() => navigate(`/jobs/${job.id}`)}
                      className="hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-amber-100 flex items-center justify-center flex-shrink-0">
                            <span className="text-amber-700 font-bold text-xs">{cust?.name?.charAt(0) || 'J'}</span>
                          </div>
                          <span className="font-medium text-slate-800 truncate">{cust?.name || 'Customer'}</span>
                        </div>
                      </td>
                      <td className="px-5 py-3 text-slate-500 whitespace-nowrap">{job.jobNumber}</td>
                      <td className="px-5 py-3"><StatusBadge status={job.status} size="sm" /></td>
                      <td className="px-5 py-3 text-right text-slate-400 whitespace-nowrap text-xs">
                        {job.updatedAt ? formatDistanceToNow(parseISO(job.updatedAt), { addSuffix: true }) : '—'}
                      </td>
                    </tr>
                  );
                })}
                {recentJobs.length === 0 && (
                  <tr><td colSpan={5} className="px-5 py-8 text-center text-sm text-slate-400">No jobs yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          className="min-w-0"
          bodyClass=""
          id="activity" collapse={collapse} title="Recent activity" defaultOpen={false}
        >
          <div className="divide-y divide-slate-50">
            {recentActivity.map(act => {
              const { icon: Icon, color, bg } = ACTIVITY_ICONS[act.type] || ACTIVITY_FALLBACK;
              const job  = jobs.find(j => j.id === act.jobId);
              const cust = job ? customers.find(c => c.id === job.customerId) : null;
              return (
                <button
                  key={act.id}
                  onClick={() => act.jobId && navigate(`/jobs/${act.jobId}`)}
                  className="w-full flex items-start gap-3 px-5 py-3 hover:bg-slate-50 transition-colors text-left"
                >
                  <div className={`w-7 h-7 rounded-full ${bg} flex items-center justify-center flex-shrink-0 mt-0.5`}>
                    <Icon size={13} className={color} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm text-slate-700 line-clamp-2">{act.message}</div>
                    <div className="text-xs text-slate-400 mt-0.5 truncate">
                      {cust?.name && <span className="font-medium">{cust.name} · </span>}
                      {act.user} · {formatDistanceToNow(parseISO(act.createdAt), { addSuffix: true })}
                    </div>
                  </div>
                </button>
              );
            })}
            {recentActivity.length === 0 && (
              <p className="px-5 py-8 text-center text-sm text-slate-400">No activity yet.</p>
            )}
          </div>
        </CollapsibleSection>
      </div>
      </>}
      {view === 'performance' && <>
      {/* ── Row 4 · Recent quotes + Targets / Top salespeople ────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 animate-fade-up" style={{ animationDelay: '360ms' }}>
        <div className="lg:col-span-2 min-w-0">
          <RecentQuotes quotes={quotes} customers={customers} navigate={navigate} lM={lM} />
        </div>
        <div className="min-w-0 space-y-6">

          {reps.length > 1 && <TopSalesReps reps={reps} lM={lM} lI={lI} lW={lW} />}
        </div>
      </div>

      </>}
      {view === 'customers' && <>
        <div className="dash-report-heading"><div><h2>Customers & products</h2><p>{periodDates} · customer ranking uses lifetime value</p></div><div className="flex gap-2 flex-wrap">          <DateRangeSelect value={globalRange} onChange={setGlobalRange} years={quoteYears} />
</div></div>
      {/* ── Row 3 · Top products + Sales by category donut ───────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 animate-fade-up" style={{ animationDelay: '280ms' }}>
        <div className="lg:col-span-2 min-w-0">
          <TopProducts products={products} lM={lM} lI={lI} />
        </div>
        <CollapsibleSection
          className="min-w-0"
          bodyClass=""
          id="category" collapse={collapse} title="Sales by Category" hint="Revenue by product type"
        >
          <div className="p-5">
            <DonutChart
              data={products.map((p, i) => ({ label: p.name, value: Math.round(lM(p.revenue)), color: PIPELINE_RAMP[(i * 2) % PIPELINE_RAMP.length] }))}
              centerValue={fmtCompact(products.reduce((s, p) => s + lM(p.revenue), 0))}
              centerLabel="accepted"
              valueFmt={fmtCompact}
            />
          </div>
        </CollapsibleSection>
      </div>

      {/* ── Row 3b · Seasonality + Top customers ─────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 animate-fade-up" style={{ animationDelay: '320ms' }}>
        <div className="lg:col-span-2 min-w-0">
          <Seasonality data={seasonality} lM={lM} />
        </div>
        <TopCustomers items={topCustomers} navigate={navigate} lM={lM} lI={lI} />
      </div>

      {/* ── Row 3c · Where website leads come from ───────────────────────────── */}
      <div className="animate-fade-up" style={{ animationDelay: '340ms' }}>
        <LeadSources summary={leadSummary} loading={leadsLoading} navigate={navigate} lI={lI} />
      </div>

      </>}

    </div>
    </PrivacyCtx.Provider>
  );
}
