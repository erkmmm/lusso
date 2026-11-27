import ScreenLoading from '../components/ScreenLoading';
import { useEffect, useRef, useState } from 'react';
import { Bell, Check, CheckCheck, Pin, RefreshCw, Search, X } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useProfile } from '../contexts/UserProfileContext';
import { supabase } from '../lib/supabase';
import { activityDate, categories } from '../lib/activityFeed';
import { useActivityFeed } from '../hooks/useActivityFeed';
import { ActivityRow } from '../components/ActivityRows';
import { WorkspaceFilters, WorkspaceFilterOption } from '../components/WorkspaceFilters';
import '../styles/activity.css';
import { activitySubfilters, activitySubtype, isActivityUnread, READ_ALL_EVENT, splitPinned } from '../lib/activityPreferences';
import { activityViewIcons, categoryIcons } from '../lib/activityIcons';

const tabNames = { all: 'All activity', action: 'Needs action', unread: 'Unread', pinned: 'Pinned' };
const button = 'min-h-9 rounded-lg border border-slate-200 bg-white px-3 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60';
function deviceValue(name, id, fallback) {
  try { return JSON.parse(localStorage.getItem(`lusso.activity.${name}.${id}`)) ?? fallback; }
  catch { return fallback; }
}
function saveDeviceValue(name, id, value) {
  if (!id) return;
  try { localStorage.setItem(`lusso.activity.${name}.${id}`, JSON.stringify(value)); } catch { /* usable for this session */ }
}

export default function Activity() {
  const { user } = useAuth();
  return <ActivityFeed key={user?.id || 'guest'} user={user} />;
}

function ActivityFeed({ user }) {
  const { displayName } = useProfile() || {};
  const [params, setParams] = useSearchParams();
  const tab = Object.hasOwn(tabNames, params.get('tab')) ? params.get('tab') : 'all';
  const category = categories.includes(params.get('category')) ? params.get('category') : 'All';
  const subfilters = activitySubfilters[category] || [];
  const subtype = subfilters.some(([id]) => id === params.get('kind')) ? params.get('kind') : '';
  const [limit, setLimit] = useState(80);
  const [shown, setShown] = useState(40);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef(null);
  useEffect(() => { if (searchOpen) searchRef.current?.focus(); }, [searchOpen]);
  const includeRoutine = params.get('routine') === '1' || category === 'Jobs';
  const [optimisticReads, setReads] = useState(() => new Set(deviceValue('reads', user?.id, [])));
  const [localReadThrough, setLocalReadThrough] = useState(() => Number(deviceValue('readThrough', user?.id, 0)) || 0);
  const [pins, setPins] = useState(() => deviceValue('pins', user?.id, []));
  const [busy, setBusy] = useState('');
  const [feedback, setFeedback] = useState('');
  const [anchor, setAnchor] = useState(null);
  const [hiddenCount, setHiddenCount] = useState(0);
  const ref = useRef(null);
  const { rows, actions, reads, readThrough, patchAction, stateReady, loading, error, more, refresh } = useActivityFeed({ limit, userId: user?.id, pins });
  const cutoff = Math.max(localReadThrough, readThrough);
  const readIds = new Set([...reads, ...optimisticReads]);
  const isUnread = row => isActivityUnread(row, readIds, cutoff);
  const pinnedSet = new Set(pins);
  const isAction = r => r.required && !actions[r.id]?.handled_at;
  const matching = rows.filter(r => (includeRoutine || !r.routine || pinnedSet.has(r.id)) && (category === 'All' || r.category === category)
    && (!subtype || activitySubtype(r) === subtype)
    && (tab !== 'action' || isAction(r)) && (tab !== 'unread' || isUnread(r))
    && (!query.trim() || [r.title, r.titleSuffix, r.detail, r.actor, r.body].join(' ').toLowerCase().includes(query.trim().toLowerCase())));
  const { pinned: matchingPins, timeline } = splitPinned(matching, pins);
  const pinned = tab === 'all' || tab === 'pinned' ? matchingPins : [];
  const list = tab === 'pinned' ? [] : tab === 'all' ? timeline : matching;
  const missingPins = tab === 'pinned' && !loading && !error
    ? pins.filter(key => !rows.some(row => row.id === key)) : [];
  const top = rows[0]?.at;
  useEffect(() => {
    const main = ref.current?.closest('main');
    const scrolled = () => {
      const offset = Math.max(main?.scrollTop || 0, window.scrollY || 0);
      if (offset <= 100) setAnchor(null);
      else if (top) setAnchor(prev => prev ?? top);
    };
    main?.addEventListener('scroll', scrolled, { passive: true });
    window.addEventListener('scroll', scrolled, { passive: true });
    return () => {
      main?.removeEventListener('scroll', scrolled);
      window.removeEventListener('scroll', scrolled);
    };
  }, [top]);
  const hidden = anchor ? list.filter(r => Date.parse(r.at) > Date.parse(anchor)).length : 0;
  const visible = list.slice(hidden, hidden + shown);
  const grouped = new Map();
  for (const r of visible) {
    const day = activityDate(r.at);
    if (!grouped.has(day)) grouped.set(day, []);
    grouped.get(day).push(r);
  }
  const change = (key, value) => {
    const next = new URLSearchParams(params);
    if (key === 'category') next.delete('kind');
    if (!value || value === 'All' || value === 'all') next.delete(key); else next.set(key, value);
    setShown(40); setAnchor(null); setParams(next, { replace: true });
  };
  const read = async identifiers => {
    if (!user?.id || !identifiers.length) return;
    setReads(prev => {
      const next = new Set([...prev, ...identifiers]);
      saveDeviceValue('reads', user.id, [...next].slice(-2500));
      return next;
    });
    if (!stateReady) return;
    const now = new Date().toISOString();
    const { error: issue } = await supabase.from('staff_activity_reads').upsert(
      identifiers.map(event_id => ({ event_id, user_id: user.id, read_at: now })),
      { onConflict: 'user_id,event_id' },
    );
    if (issue) setFeedback('Marked read here, but couldn’t sync read status to your other devices.');
    else refresh();
  };
  const markAllRead = async () => {
    if (!user?.id) return;
    const now = Date.now();
    setLocalReadThrough(Math.max(now, cutoff));
    saveDeviceValue('readThrough', user.id, Math.max(now, cutoff));
    setFeedback('All activity marked as read.');
    if (!stateReady) return;
    const { error: issue } = await supabase.from('staff_activity_reads').upsert(
      { event_id: READ_ALL_EVENT, user_id: user.id, read_at: new Date(Math.max(now, cutoff)).toISOString() },
      { onConflict: 'user_id,event_id' },
    );
    if (issue) setFeedback('Marked read here, but couldn’t sync read status to your other devices.');
    else refresh();
  };
  const togglePin = key => {
    if (!pinnedSet.has(key) && pins.length >= 30) {
      setFeedback('You can save 30 pins. Unpin an update to make room.');
      return;
    }
    const next = pinnedSet.has(key) ? pins.filter(id => id !== key) : [key, ...pins];
    setPins(next);
    saveDeviceValue('pins', user?.id, next);
    setFeedback(pinnedSet.has(key) ? 'Activity unpinned.' : 'Activity pinned.');
  };
  const setAction = async (row, intent) => {
    const prev = actions[row.id] || {};
    const patch = intent === 'assign'
      ? { assignee: user.id, assignee_name: displayName || user.email || 'Staff' }
      : intent === 'unassign' ? { assignee: null, assignee_name: null }
      : intent === 'done' ? { handled_at: new Date().toISOString(), handled_name: displayName || user.email || 'Staff' }
      : { handled_at: null, handled_name: null };
    setBusy(row.id);
    try {
      const { data, error: issue } = await supabase.from('staff_activity_actions')
        .upsert({ event_id: row.id, ...patch, updated_at: new Date().toISOString() }, { onConflict: 'event_id' })
        .select('event_id,assignee,assignee_name,handled_at,handled_name').single();
      if (issue) throw issue;
      patchAction(data);
      setFeedback(intent === 'assign' ? 'Assigned to you.' : intent === 'unassign' ? 'Assignment removed.' : intent === 'done' ? 'Marked handled for the team.' : 'Moved back to Needs action.');
      refresh();
    } catch {
      setFeedback(prev.assignee ? 'Couldn’t update this activity. Your previous assignment is unchanged.' : 'Couldn’t update this activity. Try again.');
    } finally { setBusy(''); }
  };
  const showNew = () => {
    setHiddenCount(hidden);
    setAnchor(null);
    ref.current?.closest('main')?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  };
  const showRow = row => {
    const state = actions[row.id];
    return <ActivityRow key={row.id} row={row} unread={isUnread(row)} mailList
      onOpen={() => { if (isUnread(row)) void read([row.id]); }}
      pinned={pinnedSet.has(row.id)} onPin={() => togglePin(row.id)}>
      {stateReady && tab === 'action' && row.required && !state?.handled_at && <>
        {state?.assignee && <span className="text-slate-600">{state.assignee === user?.id ? 'Assigned to you' : `Assigned to ${state.assignee_name || 'a teammate'}`}</span>}
        {!state?.assignee && <button className={button} disabled={!!busy} onClick={() => setAction(row, 'assign')}>Assign to me</button>}
        {state?.assignee === user?.id && <button className={button} disabled={!!busy} onClick={() => setAction(row, 'unassign')}>Unassign</button>}
        <button className={button} disabled={!!busy} onClick={() => setAction(row, 'done')}>Mark handled</button>
      </>}
      {stateReady && tab !== 'action' && state?.handled_at && <span className="inline-flex items-center gap-1 text-emerald-700">
        <Check size={12} aria-hidden="true" />Handled
        {row.required && <button type="button" className="ml-1 min-h-7 rounded px-1 text-slate-700 underline" onClick={() => setAction(row, 'undo')} disabled={!!busy}>Reopen</button>}
      </span>}
    </ActivityRow>;
  };
  return <div ref={ref} className="mail-workspace mx-auto w-full max-w-4xl px-0 pb-6 sm:px-5 sm:py-5">
    <header className="mail-workspace-header rounded-none sm:rounded-xl">
      <div className="flex items-center justify-between gap-2">
        <div className="mail-header-title">
          <span className="mail-title-icon"><Bell size={18} aria-hidden="true" /></span>
          <h1 className="truncate text-2xl font-bold">Activity</h1>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button type="button" className="mail-header-button" onClick={() => setSearchOpen(v => !v)} aria-label={searchOpen ? 'Hide search' : 'Search activity'} aria-expanded={searchOpen}>
            <Search size={17} aria-hidden="true" />
          </button>
          <button type="button" className="mail-header-button" disabled={loading} onClick={() => void markAllRead()} aria-label="Mark all as read" title="Mark all as read">
            <CheckCheck size={17} aria-hidden="true" /><span className="hidden sm:inline">Mark all read</span>
          </button>
          <button type="button" className="mail-header-button" data-desktop-only onClick={refresh} aria-label="Refresh activity"><RefreshCw size={15} aria-hidden="true" /></button>
        </div>
      </div>
      {(searchOpen || query) && <label className="mail-header-search mt-3 flex min-h-9 items-center gap-2 rounded-xl px-3">
        <Search size={15} aria-hidden="true" />
        <input ref={searchRef} value={query} onChange={e => {setQuery(e.target.value);setShown(40);}} aria-label="Search loaded activity" placeholder="Search activity…" className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none" />
        {query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search"><X size={15} aria-hidden="true" /></button>}
      </label>}
      <div className="mt-3 flex min-w-0 items-center gap-2">
        <nav className="activity-filter-rail mail-segments min-w-0 flex-1 sm:flex-none" aria-label="Activity views">
          {Object.entries(tabNames).map(([k, label]) => {
            const Icon = activityViewIcons[k];
            return <button type="button" key={k} aria-pressed={tab === k} onClick={() => change('tab', k)}>
              <Icon size={14} aria-hidden="true" />{k === 'all' ? 'All' : label}
            </button>;
          })}
        </nav>
        <div className="ml-auto">
          <WorkspaceFilters active={category !== 'All'}>{close => <>
            <p className="px-2 py-1.5 text-xs font-semibold text-slate-500">Activity type</p>
            {['All', ...categories].map(c => <WorkspaceFilterOption key={c} icon={categoryIcons[c]}
              label={c === 'All' ? 'All types' : c} selected={category === c}
              onClick={() => { change('category', c); if (c === 'All') close(); }} />)}
            {subfilters.length > 0 && <div role="group" aria-label={`${category} subfilters`} className="mt-1 border-t border-slate-200 pt-1">
              <p className="px-2 py-1.5 text-xs font-semibold text-slate-500">{category}</p>
              {[['', `All ${category.toLowerCase()}`], ...subfilters].map(([id, label]) => <WorkspaceFilterOption
                key={label} label={label} selected={subtype === id} onClick={() => {change('kind', id); close();}} />)}
            </div>}
            <button type="button" className="mail-filter-option sm:hidden" onClick={() => {refresh();close();}}><RefreshCw size={16} aria-hidden="true" />Refresh activity</button>
          </>}</WorkspaceFilters>
        </div>
      </div>
    </header>
    <div className="px-2.5 sm:px-0">
      {category !== 'All' && <div className="mt-2 flex items-center gap-2">
        <button type="button" className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-900"
          onClick={() => change('category', 'All')} title="Clear activity type filter" aria-label="Clear activity type filter">
          {category}{subtype && ` · ${subfilters.find(([id]) => id === subtype)?.[1] || ''}`}<X size={13} aria-hidden="true" />
        </button>
      </div>}
      {tab === 'all' && category === 'All' && <div className="mt-2 flex justify-end">
        <button type="button" aria-pressed={includeRoutine} onClick={() => change('routine', includeRoutine ? 'All' : '1')}
          className="min-h-9 rounded-md px-2 text-xs font-medium text-slate-600 hover:bg-slate-100">
          {includeRoutine ? 'Hide routine job updates' : 'Show routine job updates'}
        </button>
      </div>}
      {tab === 'action' && !stateReady && !loading && <p className="border-b border-slate-100 px-4 py-2 text-xs text-slate-600">Open an update to handle it in its original screen. Shared assignment is not connected yet.</p>}
      {error && <p role="alert" className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">{error}</p>}
      <div role="status" aria-live="polite" className={/marked|sync|make room|Couldn’t/i.test(feedback) ? 'px-1 pt-2 text-xs text-slate-700' : 'sr-only'}>
        {feedback || (hiddenCount ? `${hiddenCount} new updates shown.` : '')}
      </div>
      {hidden > 0 && <div className="sticky top-0 z-10 flex justify-center py-2">
        <button type="button" onClick={showNew} className="rounded-full bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow">{hidden} new {hidden === 1 ? 'update' : 'updates'}</button>
      </div>}
      {pinned.length > 0 && <section aria-label="Pinned activity" className="mail-activity-section mt-3">
        <h2 className="mail-section-label flex items-center gap-1.5"><Pin size={13} aria-hidden="true" />Pinned</h2>
        <ul>{pinned.map(showRow)}</ul>
      </section>}
      {missingPins.map(key => <div key={key} className="mt-2 flex items-center justify-between rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-600">
        This pinned update is no longer available. <button type="button" className={button} onClick={() => togglePin(key)}>Remove pin</button>
      </div>)}
      {loading && !visible.length && !pinned.length ? <ScreenLoading label="Loading activity…" />
        : !visible.length && !pinned.length && !missingPins.length
        ? <div className="px-5 py-9 text-center"><Bell size={22} className="mx-auto mb-3 text-slate-400" aria-hidden="true" />
          <p className="font-semibold text-slate-900">{tab === 'pinned' ? 'No pinned updates here' : tab === 'unread' && !query ? 'You’re caught up' : tab === 'action' && !query ? 'Nothing to handle in these results' : 'No matching activity'}</p>
          <p className="mt-1 text-sm text-slate-500">{tab === 'pinned' ? 'Use the pin icon on an update to keep it handy.' : tab === 'unread' && !query ? 'New updates will appear here.' : 'Try a different filter or load older activity.'}</p>
        </div>
        : [...grouped].map(([label, entries]) => <section key={label} aria-label={label} className="mail-activity-section mt-3">
          <h2 className="mail-section-label">{label}</h2>
          <ul>{entries.map(showRow)}</ul>
        </section>)}
      {tab !== 'pinned' && !(tab === 'unread' && cutoff && !visible.length) && (shown < list.length - hidden || more) && <div className="mt-4 p-2 text-center">
        <button type="button" className={`${button} text-sm`} onClick={() => { if (shown >= list.length - hidden) setLimit(n => Math.min(n + 80, 1000)); setShown(n => n + 40); }}>Load older activity</button>
      </div>}

    </div>
  </div>;
}
