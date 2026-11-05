import {projectReminderFilter} from '../lib/workflowOverview';
import {PROJECT_VIEWS,matchesProjectView} from '../lib/workflowOverview';
import {projectNextAction,projectWorkspaceUrl,isTestQuote} from '../lib/projectWorkspace';
import { useDataRefresh } from '../hooks/useDataRefresh';
import { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Search, Plus, Briefcase, SlidersHorizontal, X,
  Trash2, CheckSquare, Square, AlertTriangle, ChevronDown, Check,
} from 'lucide-react';
import { getInstallRequests, getCalendarEvents, getJobsFiltered, getCustomers, JOB_STATUSES, STATUS_COLORS, updateJobStatus, getActiveEmployees, bulkDeleteJobs, isStalledJob, getQuotes, getMeasureSheets, computeQuoteTotals, searchMatch } from '../store/data';
import { useProfile } from '../contexts/UserProfileContext';
import StatusBadge from '../components/StatusBadge';
import UrgencyBadge from '../components/UrgencyBadge';
import EmptyState from '../components/EmptyState';
import Card from '../components/Card';
import { format, parseISO, startOfDay, addDays } from 'date-fns';
import { effectiveSelectedIds } from '../lib/quoteSelection';

const fmt$ = (n) => `$${Math.round(Number(n) || 0).toLocaleString('en-AU')}`;
// Safe short date — tolerates missing / odd timestamps from sync.
const fmtDate = (d) => { if (!d) return null; const dt = new Date(d); return Number.isNaN(dt.getTime()) ? null : format(dt, 'd MMM yyyy'); };

// ── Inline status changer ───────────────────────────────────────────────────
// The status pill on each project row is clickable: it opens a menu to set a new
// status without leaving the list. The menu is portalled + fixed-positioned so
// it's never clipped by a row and flips up near the bottom of the screen. When
// the list is in multi-select mode it falls back to a plain (non-interactive)
// badge so the click only toggles selection.
function StatusMenu({ job, user, disabled }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos]   = useState(null);
  const btnRef  = useRef(null);
  const menuRef = useRef(null);

  const place = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const width  = 210;
    const left   = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    const below  = window.innerHeight - r.bottom;
    const openUp = below < 320 && r.top > below;
    setPos({
      left, width,
      top:    openUp ? undefined : r.bottom + 6,
      bottom: openUp ? window.innerHeight - r.top + 6 : undefined,
      maxHeight: (openUp ? r.top : below) - 16,
    });
  };

  useEffect(() => {
    if (!open) return;
    place();
    const on = () => place();
    const outside = (e) => {
      if (btnRef.current?.contains(e.target) || menuRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    window.addEventListener('scroll', on, true);
    window.addEventListener('resize', on);
    document.addEventListener('mousedown', outside);
    return () => {
      window.removeEventListener('scroll', on, true);
      window.removeEventListener('resize', on);
      document.removeEventListener('mousedown', outside);
    };
  }, [open]);

  if (disabled) return <StatusBadge status={job.status} size="sm" />;

  const color = STATUS_COLORS[job.status] || 'bg-slate-100 text-slate-600';
  const pick = (e, s) => {
    e.stopPropagation();
    if (s !== job.status) {
      updateJobStatus(job.id, s, user || 'System');
      window.dispatchEvent(new CustomEvent('lusso:data-changed'));
    }
    setOpen(false);
  };

  return (
    <>
      <button ref={btnRef} type="button" title="Change status"
        onClick={e => { e.stopPropagation(); e.preventDefault(); setOpen(o => !o); }}
        className={`inline-flex items-center gap-1 rounded-full text-xs font-medium whitespace-nowrap px-2 py-0.5 ring-1 ring-inset ring-transparent hover:ring-black/10 transition-shadow ${color}`}>
        {job.status}
        <ChevronDown size={11} className="opacity-50 -mr-0.5" />
      </button>
      {open && pos && createPortal(
        <div ref={menuRef}
          style={{ position: 'fixed', left: pos.left, top: pos.top, bottom: pos.bottom, width: pos.width, maxHeight: pos.maxHeight, zIndex: 60 }}
          className="bg-white rounded-xl border border-slate-200 shadow-xl overflow-y-auto py-1">
          <p className="px-3 pt-1.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Set status</p>
          {JOB_STATUSES.map(s => (
            <button key={s} type="button" onClick={e => pick(e, s)}
              className="w-full flex items-center gap-2 px-2.5 py-1.5 hover:bg-slate-50 text-left transition-colors">
              <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${STATUS_COLORS[s] || 'bg-slate-100 text-slate-600'}`}>{s}</span>
              {s === job.status && <Check size={13} className="ml-auto text-amber-500 flex-shrink-0" />}
            </button>
          ))}
        </div>,
        document.body
      )}
    </>
  );
}

// ── Toast ─────────────────────────────────────────────────────────────────────
function Toast({ message, onDone }) {
  useEffect(() => { const t = setTimeout(onDone, 3000); return () => clearTimeout(t); }, [onDone]);
  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-slate-900 text-white text-sm font-medium px-5 py-3 rounded-xl shadow-xl flex items-center gap-2">
      <CheckSquare size={15} className="text-green-400" /> {message}
    </div>
  );
}

// ── Delete confirmation modal ─────────────────────────────────────────────────
function DeleteModal({ count, onConfirm, onCancel }) {
  const isBulk = count > 1;
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center flex-shrink-0 mt-0.5">
            <Trash2 size={18} className="text-red-500" />
          </div>
          <div>
            <h3 className="font-bold text-slate-900 text-base">
              {isBulk ? `Delete ${count} jobs?` : 'Delete this job?'}
            </h3>
            <p className="text-sm text-slate-500 mt-1">
              {isBulk
                ? `Are you sure you want to delete ${count} jobs? This action cannot be undone.`
                : 'Are you sure you want to delete this job? This action cannot be undone.'}
            </p>
            <div className="mt-3 flex items-start gap-2 bg-yellow-50 border border-yellow-200 rounded-lg px-3 py-2">
              <AlertTriangle size={14} className="text-yellow-600 flex-shrink-0 mt-0.5" />
              <p className="text-xs text-yellow-700">
                Deleting {isBulk ? 'these jobs' : 'this job'} may affect linked measure sheets, quotes, and installations.
              </p>
            </div>
          </div>
        </div>
        <div className="flex gap-3 pt-1">
          <button onClick={onCancel}
            className="flex-1 border border-slate-200 text-slate-600 hover:bg-slate-50 text-sm font-medium py-2.5 rounded-xl transition-colors">
            Cancel
          </button>
          <button onClick={onConfirm}
            className="flex-1 bg-red-500 hover:bg-red-600 text-white text-sm font-semibold py-2.5 rounded-xl transition-colors">
            {isBulk ? `Delete ${count} Jobs` : 'Delete Job'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function Jobs() {
  useDataRefresh();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const quickView=searchParams.get('view') || '';
  const [search, setSearch]         = useState('');
  const [status, setStatus]         = useState(searchParams.get('status') || '');
  const [urgency, setUrgency]       = useState(searchParams.get('urgency') === 'urgent' ? 'High' : '');
  // "Stalled" = open job with no activity 14+ days (matches the dashboard's
  // Needs Attention tile, which links here with ?stalled=1).
  const [stalled, setStalled]       = useState(searchParams.get('stalled') === '1');
  // Dashboard's expiry tiles link here. 'past' = the quote's expiry date has
  // gone by and it is still open; 'soon' = it goes by within a fortnight.
  const [quoteExpiry, setQuoteExpiry] = useState(searchParams.get('quoteExpiry') || '');
  // Optional window for quoteExpiry=lapsed, so a period-scoped dashboard card
  // lands on the quotes it actually counted rather than every lapse on record.
  const expiryFrom = searchParams.get('from') || '';
  const expiryTo   = searchParams.get('to')   || '';
  const [staff, setStaff]           = useState('');
  const [sortBy, setSortBy]         = useState('newest');
  const [showFilters, setShowFilters] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected]     = useState(new Set());
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [toast, setToast]           = useState(null);

  const { isAM = true, displayName = '' } = useProfile() || {};
  const jobs      = getJobsFiltered(isAM, displayName);
  const customers = getCustomers();
  const staffList = getActiveEmployees();
  const requests=getInstallRequests(),events=getCalendarEvents();

  // Project value = its accepted quote total (or the latest quote's total).
  // Precomputed once per data change so sort-by-value and the card don't cost
  // an O(jobs × quotes) scan per row.
  // Recompute when quotes actually change, not just their count: a price edit
  // bumps the quote's updatedAt, so a signature of (count + newest updatedAt)
  // catches edits while staying cheap enough to skip on every keystroke.
  const quotes = getQuotes().filter(q=>!q.deletedAt && !isTestQuote(q));
  const workspaceSheets=new Map(),workspaceQuotes=new Map();
  for(const sheet of getMeasureSheets()){if(sheet.deletedAt)continue;if(!workspaceSheets.has(sheet.jobId))workspaceSheets.set(sheet.jobId,[]);workspaceSheets.get(sheet.jobId).push(sheet);}
  for(const quote of quotes){if(!workspaceQuotes.has(quote.jobId))workspaceQuotes.set(quote.jobId,[]);workspaceQuotes.get(quote.jobId).push(quote);}
  const reminderEligible=projectReminderFilter(jobs);
  const quotesSig = quotes.length + '|' + quotes.reduce((m, q) => ((q.updatedAt || '') > m ? q.updatedAt : m), '');
  // Jobs whose quote has already lapsed — the Lapsed card links here.
  const lapsedJobIds = useMemo(() => {
    const ids = new Set();
    const from = expiryFrom ? new Date(`${expiryFrom}T00:00:00`) : null;
    const to   = expiryTo   ? new Date(`${expiryTo}T23:59:59`)   : null;
    quotes.forEach(q => {
      if (!q.jobId || !reminderEligible(q) || q.status !== 'Expired') return;
      if (from || to) {
        // Same date the dashboard counts a lapse on.
        const raw = q.expiryDate || q.sentAt || q.createdAt;
        if (!raw) return;
        const d = new Date(raw);
        if (Number.isNaN(d.getTime())) return;
        if (from && d < from) return;
        if (to && d > to) return;
      }
      ids.add(q.jobId);
    });
    return ids;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quotesSig, jobs, expiryFrom, expiryTo]);

  // Open quotes on each job, keyed by job, so a project can be filtered by the
  // state of the quote sitting on it.
  const openQuoteExpiryByJob = useMemo(() => {
    const m = new Map();
    quotes.forEach(q => {
      if (!q.jobId || !reminderEligible(q)) return;
      if (!['Waiting', 'Sent', 'Viewed'].includes(q.status)) return;
      if (!q.expiryDate) return;
      let d; try { d = parseISO(q.expiryDate); } catch { return; }
      if (!d || Number.isNaN(d.getTime())) return;
      // Soonest expiry on the job is the one that matters.
      const prev = m.get(q.jobId);
      if (!prev || d < prev) m.set(q.jobId, d);
    });
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quotesSig, jobs]);

  const valueByJob = useMemo(() => {
    const byJob = new Map();
    quotes.forEach(q => {
      if (!q.jobId || q.deletedAt) return;
      const list = byJob.get(q.jobId);
      if (list) list.push(q); else byJob.set(q.jobId, [q]);
    });
    const val = new Map();
    byJob.forEach((list, jobId) => {
      const accepted = list.find(q => q.status === 'Accepted');
      const chosen = accepted || list.slice().sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))[0];
      const total = chosen
        ? (chosen.grandTotal ?? computeQuoteTotals(chosen.lineItems, chosen.depositType, chosen.depositValue, chosen.gstRate, chosen.includesGST, effectiveSelectedIds(chosen.lineItems, chosen.selectedLineItemIds), chosen.discountType, chosen.discountValue, chosen.motorisationPresets, chosen.motorisationApproval).total)
        : 0;
      val.set(jobId, total);
    });
    return val;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quotesSig, jobs.length, customers.length]);

  const filtered = (() => {
    // Map lookup — customers.find per job is O(n²) with the imported history.
    const custById = new Map(customers.map(c => [c.id, c]));
    const nameOf = (j) => custById.get(j.customerId)?.name || '';
    const madeAt  = (j) => new Date(j.createdAt || j.updatedAt || 0).getTime();
    const editAt  = (j) => new Date(j.updatedAt || j.createdAt || 0).getTime();
    const newest  = (a, b) => madeAt(b) - madeAt(a); // by date created ("Made")
    const SORTS = {
      newest,
      oldest:      (a, b) => madeAt(a) - madeAt(b),
      edited:      (a, b) => editAt(b) - editAt(a), // most recently edited first
      valueDesc:   (a, b) => (valueByJob.get(b.id) || 0) - (valueByJob.get(a.id) || 0),
      valueAsc:    (a, b) => (valueByJob.get(a.id) || 0) - (valueByJob.get(b.id) || 0),
      customer:    (a, b) => nameOf(a).localeCompare(nameOf(b)) || newest(a, b),
      salesperson: (a, b) => (a.assignedStaff || 'zzz').localeCompare(b.assignedStaff || 'zzz') || newest(a, b),
    };
    return jobs.filter(job => {
      if(!matchesProjectView(job,quickView,workspaceQuotes.get(job.id) || [],requests,events))return false;
      const customer = custById.get(job.customerId);
      // Customer identity + the job number only. Salesperson deliberately isn't
      // searchable — it has its own filter, and matching on it buried the
      // customer you were looking for under everything that rep touched.
      if (search.trim() && !searchMatch(
        [
          customer?.name, customer?.businessName,
          customer?.address, customer?.billingAddress,
          customer?.email, customer?.phone, customer?.mobile,
          job.jobNumber,
        ],
        search,
      )) return false;
      if (status && job.status !== status) return false;
      if ((urgency || quoteExpiry) && !reminderEligible({jobId:job.id})) return false;
      if (urgency) {
        if (urgency === 'High' && job.urgency !== 'High' && job.urgency !== 'Urgent') return false;
      }
      if (staff && job.assignedStaff !== staff) return false;
      if (stalled && !isStalledJob(job)) return false;
      if (quoteExpiry === 'lapsed') {
        if (!lapsedJobIds.has(job.id)) return false;
      } else if (quoteExpiry) {
        const d = openQuoteExpiryByJob.get(job.id);
        if (!d) return false;
        const today = startOfDay(new Date());
        // Mirrors the dashboard's Past expiry tile, which drops quotes sitting
        // on a delivered job. The tile links straight here, so if only one of
        // the two filtered, the count and this list would disagree.
        if (quoteExpiry === 'past' && job.status === 'Completed') return false;
        if (quoteExpiry === 'past' && !(d < today)) return false;
        if (quoteExpiry === 'soon' && !(d >= today && d <= addDays(today, 14))) return false;
      }
      return true;
    }).sort(SORTS[sortBy] || newest);
  })();

  // Render in pages of 100 — reset when filters change.
  const PAGE = 100;
  const [visibleCount, setVisibleCount] = useState(PAGE);
  const filterKey = `${quickView}|${search}|${status}|${urgency}|${staff}|${stalled}|${quoteExpiry}|${sortBy}`;
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  if (prevFilterKey !== filterKey) {
    setPrevFilterKey(filterKey);
    setVisibleCount(PAGE);
  }
  const visible = filtered.slice(0, visibleCount);

  const clearFilters = () => { setStatus(''); setUrgency(''); setStaff(''); setSearch(''); setStalled(false); setQuoteExpiry(''); setSortBy('newest'); setSearchParams({}); };
  const hasFilters = status || urgency || staff || search || quickView;
  // Count of active list controls shown as a badge on the Sort & Filter button
  // (search has its own field, so it's excluded from the in-panel count).
  const activeFilterCount = [status, urgency, staff, stalled, quoteExpiry, sortBy !== 'newest'].filter(Boolean).length;

  const exitSelectMode = () => { setSelectMode(false); setSelected(new Set()); };

  const toggleSelect = (id, e) => {
    e.stopPropagation();
    setSelected(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const allSelected = filtered.length > 0 && filtered.every(j => selected.has(j.id));
  const toggleAll   = () => setSelected(allSelected ? new Set() : new Set(filtered.map(j => j.id)));

  const targetIds = deleteTarget === 'bulk' ? [...selected] : deleteTarget ? [deleteTarget] : [];

  const handleConfirmDelete = () => {
    const count = targetIds.length;
    bulkDeleteJobs(targetIds);
    setSelected(new Set());
    setDeleteTarget(null);
    setSelectMode(false);
    setToast(count === 1 ? 'Job deleted.' : `${count} jobs deleted.`);
  };

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-5 pb-24">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Projects</h1>
          <p className="text-slate-500 text-sm mt-0.5">{filtered.length} project{filtered.length !== 1 ? 's' : ''}</p>
          {stalled && (
            <button onClick={() => setStalled(false)}
              className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 transition-colors">
              <AlertTriangle size={12} /> Stalled projects · no activity 14+ days
              <X size={12} />
            </button>
          )}
        </div>
        <div className="flex items-center gap-2 self-start">
          {jobs.length > 0 && (
            selectMode ? (
              <button onClick={exitSelectMode}
                className="text-sm font-medium px-4 py-2.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors">
                Cancel
              </button>
            ) : (
              <button onClick={() => setSelectMode(true)}
                className="text-sm font-medium px-4 py-2.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors">
                Select
              </button>
            )
          )}
          <button
            onClick={() => navigate('/jobs/new')}
            className="flex items-center gap-2 bg-amber-500 hover:bg-amber-400 text-white text-sm font-semibold rounded-lg px-4 py-2.5 transition-colors"
          >
            <Plus size={16} /> New Project
          </button>
        </div>
      </div>

      <nav aria-label="Project quick views" className="flex gap-2 overflow-x-auto pb-1">{PROJECT_VIEWS.map(([value,label])=><button key={value} aria-pressed={quickView===value} onClick={()=>{const next=new URLSearchParams();if(value)next.set('view',value);setSearchParams(next);setStatus('');setUrgency('');setStalled(false);setQuoteExpiry('');setStaff('');}} className={`shrink-0 rounded-full border px-3 py-2 text-xs font-medium ${quickView===value?'border-amber-400 bg-amber-50 text-amber-800':'border-slate-200 bg-white text-slate-600'}`}>{label}</button>)}</nav>
      {/* Search + filter bar */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search by name, business, phone, email, address…"
            className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-slate-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 focus:border-transparent"
          />
          {search && (
            <button onClick={() => setSearch('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
              <X size={14} />
            </button>
          )}
        </div>
        <button
          onClick={() => setShowFilters(!showFilters)}
          className={`flex-shrink-0 flex items-center gap-2 px-4 py-2.5 rounded-lg border text-sm font-medium transition-colors ${
            hasFilters || sortBy !== 'newest' ? 'border-amber-400 bg-amber-50 text-amber-700' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          }`}
        >
          <SlidersHorizontal size={15} />
          Sort &amp; Filter
          {activeFilterCount > 0 && <span className="bg-amber-500 text-white text-xs rounded-full w-4 h-4 flex items-center justify-center">{activeFilterCount}</span>}
        </button>
      </div>

      {/* Sort & filter panel — every list control lives here */}
      {showFilters && (
        <Card className="p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-slate-500 uppercase tracking-wide">Sort by</label>
              <select value={sortBy} onChange={e => setSortBy(e.target.value)}
                className="border border-slate-200 rounded-lg text-sm px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-amber-400">
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="edited">Last edited</option>
                <option value="valueDesc">Value: high to low</option>
                <option value="valueAsc">Value: low to high</option>
                <option value="salesperson">Salesperson A–Z</option>
                <option value="customer">Customer A–Z</option>
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-slate-500 uppercase tracking-wide">Status</label>
              <select value={status} onChange={e => setStatus(e.target.value)}
                className="border border-slate-200 rounded-lg text-sm px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-amber-400">
                <option value="">All statuses</option>
                {JOB_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-slate-500 uppercase tracking-wide">Priority</label>
              <select value={urgency} onChange={e => setUrgency(e.target.value)}
                className="border border-slate-200 rounded-lg text-sm px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-amber-400">
                <option value="">All priorities</option>
                <option value="High">High / Urgent</option>
                <option value="Normal">Normal</option>
                <option value="Low">Low</option>
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-slate-500 uppercase tracking-wide">Assigned Staff</label>
              <select value={staff} onChange={e => setStaff(e.target.value)}
                className="border border-slate-200 rounded-lg text-sm px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-amber-400">
                <option value="">All staff</option>
                {staffList.map(s => <option key={s.id} value={s.fullName}>{s.fullName}</option>)}
              </select>
            </div>
          </div>
          {(hasFilters || stalled || sortBy !== 'newest') && (
            <div className="flex items-center gap-3 mt-3 pt-3 border-t border-slate-100">
              {stalled && (
                <button onClick={() => setStalled(false)} className="text-xs font-medium px-2.5 py-1 rounded-full bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 flex items-center gap-1">
                  Stalled only <X size={12} />
                </button>
              )}
              <button onClick={clearFilters} className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800 px-3 py-1.5 rounded-lg hover:bg-slate-100 ml-auto">
                <X size={14} /> Reset all
              </button>
            </div>
          )}
        </Card>
      )}

      {/* Bulk action bar */}
      {selectMode && selected.size > 0 && (
        <div className="flex items-center gap-3 bg-slate-900 text-white px-4 py-3 rounded-xl shadow-lg">
          <span className="text-sm font-medium flex-1">
            {selected.size} job{selected.size !== 1 ? 's' : ''} selected
          </span>
          <button onClick={() => setDeleteTarget('bulk')}
            className="flex items-center gap-1.5 bg-red-500 hover:bg-red-400 text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors">
            <Trash2 size={13} /> Delete Selected
          </button>
          <button onClick={() => setSelected(new Set())}
            className="text-slate-400 hover:text-white text-xs px-2 py-1.5 rounded-lg transition-colors">
            Clear
          </button>
        </div>
      )}

      {/* Jobs list */}
      {filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={Briefcase}
            title="No projects found"
            description="Try adjusting your search or filters."
            action={hasFilters && (
              <button onClick={clearFilters} className="text-sm text-amber-600 hover:underline">Clear filters</button>
            )}
          />
        </Card>
      ) : (
        <div className="space-y-1.5">
          {/* Select all row */}
          {selectMode && filtered.length > 1 && (
            <div className="flex items-center gap-3 px-1 pb-1">
              <button onClick={toggleAll} className="flex items-center gap-2 text-xs text-slate-500 hover:text-slate-800 transition-colors">
                {allSelected
                  ? <CheckSquare size={15} className="text-amber-500" />
                  : <Square size={15} className="text-slate-300" />}
                {allSelected ? 'Deselect all' : 'Select all'}
              </button>
            </div>
          )}

          {visible.map(job => {
            const customer  = customers.find(c => c.id === job.customerId);
            const isSelected = selected.has(job.id);
            const next=projectNextAction(job,workspaceSheets.get(job.id) || [],workspaceQuotes.get(job.id) || []);
            return (
              <div key={job.id}
                className={`group bg-white rounded-xl border shadow-sm flex items-stretch hover:shadow-md transition-all ${
                  isSelected ? 'border-amber-400 bg-amber-50/30' : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                {/* Checkbox — always reserves space */}
                <button
                  onClick={e => selectMode && toggleSelect(job.id, e)}
                  className="pl-3 flex items-center flex-shrink-0"
                >
                  {selectMode
                    ? isSelected
                      ? <CheckSquare size={16} className="text-amber-500" />
                      : <Square size={16} className="text-slate-300 group-hover:text-slate-400 transition-colors" />
                    : <span className="w-3.5 block" />}
                </button>

                {/* Main content — a clickable div (not a <button>) so the
                    interactive status pill can nest inside it validly. */}
                <div
                  role="button" tabIndex={0}
                  onClick={() => selectMode ? toggleSelect(job.id, { stopPropagation: () => {} }) : navigate(`/jobs/${job.id}`)}
                  onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && !selectMode) { e.preventDefault(); navigate(`/jobs/${job.id}`); } }}
                  className="flex-1 flex items-start gap-3 py-3 pl-2.5 pr-3 text-left min-w-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 rounded-xl"
                >
                  {/* Avatar */}
                  <div className="w-9 h-9 rounded-lg bg-amber-100 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <span className="text-amber-700 font-bold text-xs">{customer?.name?.charAt(0)?.toUpperCase() || 'J'}</span>
                  </div>

                  {/* Info — three tiers: name / what+where / meta */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-semibold text-slate-900 text-sm truncate">{customer?.name || 'Unknown customer'}</span>
                      {(job.urgency === 'High' || job.urgency === 'Urgent') && <UrgencyBadge urgency={job.urgency} />}
                    </div>
                    <p className="text-xs text-slate-500 truncate mt-0.5">
                      {job.siteAddress || customer?.address || 'No installation address yet'}
                    </p>
                    <p className="mt-1 text-xs font-medium text-amber-700">{next.reason}</p>
                    <button type="button" className="mt-1 text-xs text-slate-600 underline" onClick={e=>{e.stopPropagation();navigate(projectWorkspaceUrl(job.id,{section:next.section,...(next.quoteId?{quote:next.quoteId}:{}),...(next.sheetId?{sheet:next.sheetId}:{}),...(next.ai?{ai:'1'}:{})}));}}>{next.label} →</button>
                    <div className="flex items-center gap-1.5 mt-1.5 text-[11px] text-slate-400 min-w-0">
                      <span className="font-medium text-slate-400 flex-shrink-0">{job.jobNumber}</span>
                      {job.assignedStaff && <><span className="text-slate-300">·</span><span className="truncate">{job.assignedStaff}</span></>}
                      {fmtDate(job.createdAt) && <><span className="text-slate-300 flex-shrink-0">·</span><span className="whitespace-nowrap flex-shrink-0">{fmtDate(job.createdAt)}</span></>}
                    </div>
                  </div>

                  {/* Status (top) + value (bottom), aligned right for at-a-glance pipeline state */}
                  <div className="flex flex-col items-end justify-between self-stretch flex-shrink-0 gap-2 pl-1">
                    <StatusMenu job={job} user={displayName} disabled={selectMode} />
                    {!selectMode && (
                      valueByJob.has(job.id)
                        ? <div className="text-right leading-none">
                            <p className="text-sm font-bold text-slate-900">{fmt$(valueByJob.get(job.id))}</p>
                            <p className="text-[10px] text-slate-400 mt-1">inc. GST</p>
                          </div>
                        : <p className="text-[11px] text-slate-300">No quote yet</p>
                    )}
                  </div>
                </div>

                {/* Per-row delete */}
                {selectMode && (
                  <button
                    onClick={e => { e.stopPropagation(); setDeleteTarget(job.id); }}
                    className="pr-3 flex items-center flex-shrink-0 text-slate-300 hover:text-red-500 transition-colors"
                    title="Delete job"
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            );
          })}

          {filtered.length > visibleCount && (
            <button
              onClick={() => setVisibleCount(c => c + PAGE)}
              className="w-full py-3 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-600 hover:bg-slate-50 transition-colors"
            >
              Show more ({filtered.length - visibleCount} remaining)
            </button>
          )}
        </div>
      )}

      {/* Confirmation modal */}
      {deleteTarget && (
        <DeleteModal
          count={targetIds.length}
          onConfirm={handleConfirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}

      {/* Toast */}
      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
    </div>
  );
}
