import {useCalendarInvitations} from '../hooks/useCalendarInvitations';
import {calendarClock,calendarParts} from '../lib/calendarScheduling';
import { screenDestination } from '../lib/screenLoading';
import { readStartPage } from '../lib/workflowOverview';
import '../styles/app-page-width.css';
import '../styles/activity-row.css';
import ScreenLoading from './ScreenLoading';
import { useWarmFieldScreens } from '../hooks/useWarmFieldScreens';
import '../styles/app-popup-layers.css';
import GlobalSearch from './GlobalSearch';
import { useState, useEffect, useRef, useCallback, useId, Suspense } from 'react';
import { NavLink, Link, useNavigate, useLocation, Outlet } from 'react-router-dom';
import {
  Search, LayoutDashboard, Briefcase, Users,
  Menu, X, ChevronRight, Bell, Plus, HardHat, CalendarDays, Star,
  CheckCircle2, AlertTriangle, Info, Settings2, FileText,
  ChevronDown, Home, Users2, Inbox, ArrowLeft,
  Globe, Eye, MessageSquare, MailWarning, Clock, ClipboardList, XCircle, Sun, Tags, Upload, ListChecks, FileStack, Send, Gauge, Sparkles, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import {
  getNotifications, markNotificationRead, markAllNotificationsRead, notificationLink,
  getCustomers, getJobs, getQuotes, getInstallRequests,
} from '../store/data';
import { supabase } from '../lib/supabase';
import { useGoBack, recordVisit } from '../lib/navTrail';
import { getEmployeeCountSync } from '../store/profiles';
import { toast } from './ToastContainer';
import RouteErrorBoundary from './ErrorBoundary';
import PushPrompt from './PushPrompt';
import { useAuth } from '../contexts/AuthContext';
import { useProfile } from '../contexts/UserProfileContext';
import { useSidebar } from '../contexts/SidebarContext';
import { BackNavigationContext } from '../contexts/BackNavigationContext';
import { shellBackVisibility } from '../lib/backControl';
import { LogOut } from 'lucide-react';
import { formatDistanceToNow, parseISO, isSameDay } from 'date-fns';

// ── Nav structure ─────────────────────────────────────────────────────────────
const NAV_SECTIONS = [
  {
    label: 'WORKFLOW',
    items: [
      { to: '/dashboard',      label: 'Dashboard', icon: LayoutDashboard, exact: true },
      { to: '/activity',       label: 'Activity', icon: Bell },
      { to: '/today',          label: 'Today',     icon: ListChecks },
      { to: '/customers', label: 'Customers', icon: Users,     countKey: 'customers' },
      { to: '/jobs',      label: 'Projects',  icon: Briefcase, countKey: 'jobs' },
      { to: '/lusso-gpt', label: 'Lusso GPT', icon: Sparkles },
      { to: '/inbox',     label: 'Inbox',     icon: Inbox, countKey: 'inboxUnread' },
    ],
  },
  {
    label: 'OPERATIONS',
    items: [
      { to: '/installers',   label: 'Installers',    icon: HardHat },
      { to: '/accounts',     label: 'Accounts',      icon: Gauge, amOnly: true },
      { to: '/calendar',     label: 'Calendar',      icon: CalendarDays, countKey: 'todayInstalls' },
      { to: '/reviews',      label: 'Reviews',       icon: Star },
      // The price library was reachable only from a button inside Settings, so
      // nobody could find it. It's a working tool, not a setting.
      { to: '/priced-items', label: 'Price Library', icon: Tags },
      // Supplier spec sheets and install guides — the answer to "can this
      // product even do that window?", which used to live in someone's inbox.
      { to: '/product-docs', label: 'Product Docs',  icon: FileText },
      { to: '/imports',      label: 'Import',        icon: Upload },
    ],
  },
  {
    label: 'MARKETING',
    items: [
      { to: '/content', label: 'Content', icon: FileStack },
      { to: '/campaigns', label: 'Campaigns', icon: Send },
      // The capacity ceiling and the plan to grow into it. Lives under
      // Marketing because every action on its checklist is a lead-flow or
      // lead-quality decision, and because the campaign waves it schedules
      // are run from the Campaigns page next door.
      { to: '/lead-sources', label: 'Lead Sources', icon: Globe },
      { to: '/growth', label: 'Growth Plan', icon: Gauge },
    ],
  },
  {
    label: 'TEAM',
    items: [
      { to: '/employees', label: 'Team', icon: Users2, countKey: 'employees' },
    ],
  },
  {
    label: 'SYSTEM',
    items: [
      { to: '/settings', label: 'Settings', icon: Settings2 },
    ],
  },
];

// ── + New actions ─────────────────────────────────────────────────────────────
// One front door. A project is the whole piece of work for a customer; quotes,
// measure sheets and POs are created INSIDE it (pre-filled), so the customer is
// only ever entered once. There is deliberately no standalone "New Quote", and
// for the same reason no standalone note: a note belongs to the measure sheet
// or job it is about, and is written there, where it will actually be read.
const NEW_ACTIONS = [
  {
    label: 'New Project',
    sub:   'Start a job for a customer — quote, measure & order all live inside it',
    to:    '/jobs/new',
    icon:  Briefcase,
    color: 'text-amber-600',
    bg:    'bg-amber-50',
  },
  {
    label: 'New Customer',
    sub:   'Add to your contacts',
    to:    '/customers?new=1',
    icon:  Users,
    color: 'text-purple-600',
    bg:    'bg-purple-50',
  },
];

const NOTIF_ICONS = {
  install_accepted:   { icon: CheckCircle2,  color: 'text-green-500',  bg: 'bg-green-50' },
  install_declined:   { icon: AlertTriangle, color: 'text-red-500',    bg: 'bg-red-50' },
  web_enquiry:        { icon: Globe,         color: 'text-amber-600',  bg: 'bg-amber-50' },
  comm_inbound:       { icon: MessageSquare, color: 'text-violet-500', bg: 'bg-violet-50' },
  quote_first_opened: { icon: Eye,           color: 'text-sky-500',    bg: 'bg-sky-50' },
  quote_viewed:       { icon: Eye,           color: 'text-sky-400',    bg: 'bg-sky-50' },
  quote_accepted:     { icon: CheckCircle2,  color: 'text-green-500',  bg: 'bg-green-50' },
  quote_declined:     { icon: XCircle,       color: 'text-red-500',    bg: 'bg-red-50' },
  task_assigned:      { icon: ClipboardList, color: 'text-slate-500',  bg: 'bg-slate-100' },
  task_due:           { icon: Clock,         color: 'text-orange-500', bg: 'bg-orange-50' },
  needs_booking:      { icon: CalendarDays,  color: 'text-teal-600',   bg: 'bg-teal-50' },
  review_ready:       { icon: Star,          color: 'text-yellow-500', bg: 'bg-yellow-50' },
  morning_brief:      { icon: Sun,           color: 'text-amber-500',  bg: 'bg-amber-50' },
  // A message that never arrived. Red, like a declined quote: it is a
  // thing that has gone wrong and needs someone to act, not an FYI.
  comms_undelivered:  { icon: MailWarning,   color: 'text-red-500',    bg: 'bg-red-50' },
  default:            { icon: Info,          color: 'text-blue-500',   bg: 'bg-blue-50' },
};

// ── Live counts ───────────────────────────────────────────────────────────────
function computeCounts() {
  const today = new Date();
  return {
    customers: getCustomers().length,
    jobs:      getJobs().length,
    quotes:    getQuotes().length,
    employees:    getEmployeeCountSync(),
    todayInstalls: getInstallRequests().filter(
      r => r.proposedDate && isSameDay(parseISO(r.proposedDate), today)
    ).length,
  };
}

// ── Build marker ──────────────────────────────────────────────────────────────
// Which build is this browser actually running? The values are inlined at build
// time (vite.config.js `define`), so this reports the running bundle rather than
// whatever version.json the server happens to serve — meaning a stale cached
// bundle shows up as an old marker instead of being masked by a fresh fetch.
// A trailing "+" on the SHA means the build had uncommitted changes.
function BuildMarker() {
  const built = new Date(__BUILT_AT__);
  const when = isNaN(built)
    ? ''
    : built.toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

  return (
    <div
      className="mt-3 pt-2.5 border-t border-sidebar-border/60 flex items-center gap-1.5 text-[10px] text-sidebar-text opacity-40 select-text"
      title={`Build ${__BUILD_SHA__} — ${isNaN(built) ? __BUILT_AT__ : built.toISOString()}`}
    >
      <span className="font-mono">{__BUILD_SHA__}</span>
      {when && <><span aria-hidden="true">·</span><span>{when}</span></>}
    </div>
  );
}

// ── Nav count badge ───────────────────────────────────────────────────────────
function CountBadge({ n, active }) {
  if (!n || n === 0) return null;
  return (
    <span className={`text-[10px] font-bold rounded-full px-1.5 py-0.5 min-w-[20px] text-center leading-none ${
      active ? 'bg-white/20 text-white' : 'bg-white/10 text-sidebar-text'
    }`}>
      {n > 99 ? '99+' : n}
    </span>
  );
}

/**
 * The notification bell and its panel.
 *
 * Extracted so it can sit in the sidebar on a laptop and in the mobile top bar,
 * without two copies of the panel drifting apart. `placement` only moves the
 * panel: from the sidebar it flies out to the right, since there is no room
 * below a control that already sits at the bottom of the screen.
 */
function NotificationBell({ open, setOpen, unread, notifications, onMarkAllRead, onNotifClick, placement = 'below' }) {
  const ref = useRef(null);
  const trigger = useRef(null);
  const panelId = useId();
  useEffect(() => {
    if (!open) return;
    // The desktop and phone triggers share state, but only the visible
    // instance may handle dismissal. A hidden trigger treated a tap inside
    // the other instance as an outside click and tore it down before click.
    const onscreen = () => Boolean(trigger.current?.getClientRects().length);
    const onDown = (e) => { if (onscreen() && !ref.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || !onscreen()) return;
      setOpen(false);
      if (ref.current?.contains(document.activeElement)) trigger.current?.focus();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, setOpen]);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button" ref={trigger}
        aria-expanded={open} aria-controls={open ? panelId : undefined}
        onClick={() => setOpen(!open)}
        aria-label={unread > 0 ? `Notifications (${unread} unread)` : 'Notifications'}
        title="Notifications"
        className={`relative p-1.5 rounded-lg transition-colors ${
          placement === 'side'
            ? 'text-sidebar-text hover:text-white hover:bg-sidebar-hover'
            : 'text-slate-400 hover:text-slate-600 hover:bg-slate-100'
        }`}
      >
        <Bell size={18} />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 w-4 h-4 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div id={panelId} role="region" aria-label="Notifications" data-placement={placement}
          className={`app-notification-panel absolute bg-white rounded-xl border border-slate-200 shadow-xl z-50 overflow-hidden ${
          placement === 'side' ? 'left-full bottom-0 ml-2' : 'right-0 top-full mt-2'
        }`}>
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
            <span className="font-semibold text-slate-800 text-sm">Notifications</span>
            {unread > 0 && (
              <button onClick={onMarkAllRead} className="text-xs text-amber-600 hover:underline">Mark all read</button>
            )}
          </div>
          <div className="app-notification-list lusso-row-stack max-h-80 overflow-y-auto">
            {!notifications.some(n => !n.isRead && n.type !== 'quote_viewed') ? (
              <p className="text-center text-slate-400 text-sm py-8">You’re caught up</p>
            ) : (
              notifications.filter(n => !n.isRead && n.type !== 'quote_viewed').slice(0, 12).map(n => {
                const { icon: NIcon, color, bg } = NOTIF_ICONS[n.type] || NOTIF_ICONS.default;
                return (
                  <button key={n.id} onClick={() => onNotifClick(n)}
                    className="lusso-row-hit flex w-full items-start gap-3 px-3 py-2.5 text-left">
                    <div className={`w-7 h-7 rounded-full ${bg} flex items-center justify-center flex-shrink-0 mt-0.5`}>
                      <NIcon size={13} className={color} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="lusso-row-primary text-sm">{n.title}</p>
                      <p className="lusso-row-muted mt-0.5 line-clamp-1">{n.message}</p>
                      <p className="text-xs text-slate-400 mt-1">{formatDistanceToNow(parseISO(n.createdAt), { addSuffix: true })}</p>
                    </div>
                    {!n.isRead && <div className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-600" role="img" aria-label="Unread" />}
                  </button>
                );
              })
            )}
          </div>
          <Link to="/activity" onClick={() => setOpen(false)}
            className="block border-t border-slate-100 px-4 py-3 text-center text-sm font-semibold text-amber-800 hover:bg-amber-50">
            View all activity
          </Link>
        </div>
      )}
    </div>
  );
}

/**
 * The sidebar footer's identity block, made clickable: Settings and the way
 * out live behind it rather than beside it as a lone icon nobody reads.
 *
 * Holds its own `open` state rather than taking it from Layout. The rail and
 * expanded copies are never mounted at once, but the sidebar is also a drawer
 * below `lg`, so two instances can still exist; state that belongs to the
 * instance cannot open the wrong one. NotificationBell needs per-instance refs
 * for the same reason.
 *
 * The panel opens UPWARD — the trigger sits at the bottom of the screen, so
 * there is nothing below it to open into.
 */
function UserMenu({ variant = 'full', user, signOut, displayName, profile, isAM }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey  = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const name    = displayName || user?.email || 'User';
  const initial = (displayName || user?.email || 'A')[0].toUpperCase();
  const role    = profile?.employeeRole;

  const badge =
    (isAM || role === 'account_manager') ? ['bg-amber-500/20 text-amber-300', 'Account Manager']
    : role === 'installer'   ? ['bg-blue-500/20 text-blue-300',  'Installer']
    : role === 'salesperson' ? ['bg-teal-500/20 text-teal-300',  'Salesperson']
    : ['bg-slate-500/20 text-slate-300', 'Standard User'];

  const panel = (
    <div
      role="menu"
      className={`absolute w-52 bg-white rounded-xl border border-slate-200 shadow-xl z-50 overflow-hidden ${
        variant === 'rail' ? 'left-full bottom-0 ml-2' : 'left-0 bottom-full mb-2'
      }`}
    >
      {variant === 'rail' && (
        // Collapsed, the trigger is a single letter — the panel has to say who
        // that letter is.
        <div className="px-4 py-2.5 border-b border-slate-100">
          <div className="text-sm font-medium text-slate-900 truncate">{name}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">{badge[1]}</div>
        </div>
      )}

      {/* A plain Link, not a NavLink: inside the sidebar, NavLink's `active`
          class is styled as a selected nav pill, so on /settings this row
          rendered as a dark highlight inside a light popover. */}
      <Link
        to="/settings"
        role="menuitem"
        onClick={() => setOpen(false)}
        className="flex items-center gap-2.5 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50 transition-colors"
      >
        <Settings2 size={15} className="text-slate-400" />
        Settings
      </Link>

      <button
        role="menuitem"
        onClick={() => { setOpen(false); signOut(); }}
        className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50 transition-colors border-t border-slate-100"
      >
        <LogOut size={15} className="text-slate-400" />
        Sign out
      </button>
    </div>
  );

  if (variant === 'rail') {
    return (
      <div className="relative" ref={ref}>
        <button
          onClick={() => setOpen(!open)}
          aria-label="Account menu" aria-expanded={open} aria-haspopup="menu"
          title={name}
          className="w-9 h-9 rounded-full bg-amber-500 hover:bg-amber-400 flex items-center justify-center text-white text-xs font-bold transition-colors"
        >
          {initial}
        </button>
        {open && panel}
      </div>
    );
  }

  return (
    <div className="relative flex-1 min-w-0" ref={ref}>
      <button
        onClick={() => setOpen(!open)}
        aria-label="Account menu" aria-expanded={open} aria-haspopup="menu"
        className="w-full flex items-center gap-3 text-left rounded-lg px-1 py-1 -mx-1 hover:bg-sidebar-hover transition-colors"
      >
        <div className="w-8 h-8 rounded-full bg-amber-500 flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
          {initial}
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-white text-sm font-medium leading-tight truncate">{name}</div>
          <span className={`inline-flex items-center text-[10px] font-medium rounded-full px-1.5 py-0.5 mt-0.5 ${badge[0]}`}>
            {badge[1]}
          </span>
        </div>
        <ChevronDown
          size={14}
          className={`text-sidebar-text flex-shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && panel}
    </div>
  );
}

// A URL can commit while its Suspense fallback is still on screen. Clear
// the acknowledgement only when the new outlet can actually mount.
function RouteReady({ routeKey, onReady }) {
  useEffect(() => { onReady(routeKey); }, [routeKey, onReady]);
  return null;
}

export default function Layout() {
  useWarmFieldScreens();
  const [searchOpen,setSearchOpen]=useState(false);
  useEffect(()=>{
    const onKey=e=>{
      if(e.defaultPrevented || e.repeat || !(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase()!=='k')return;
      const modalOpen=[...document.querySelectorAll('dialog[open], [role="dialog"][aria-modal="true"]')].some(dialog=>dialog.getClientRects().length);
      if(modalOpen && !searchOpen)return;
      e.preventDefault();setSearchOpen(v=>!v);
    };
    window.addEventListener('keydown',onKey);
    return()=>window.removeEventListener('keydown',onKey);
  },[searchOpen]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { rail, toggle: toggleRail } = useSidebar();
  const [notifOpen, setNotifOpen]     = useState(false);
  const [sideNewOpen, setSideNewOpen]   = useState(false); // sidebar "New" dropdown
  const [mobileNewOpen, setMobileNewOpen] = useState(false); // mobile bottom sheet
  const [notifications, setNotifs]    = useState(getNotifications);
  const [counts, setCounts]           = useState(computeCounts);
  const sideNewRef    = useRef(null); // wraps sidebar + New section
  const mobileSheetRef = useRef(null); // mobile action sheet
  const navigate      = useNavigate();
  const location      = useLocation();
  const [pendingTarget, setTarget] = useState(null);
  const [visibleTarget, setVisibleTarget] = useState(null);
  const onRouteReady = useCallback(key => {
    setTarget(current => current && current.fromKey !== key ? null : current);
  }, []);
  useEffect(() => {
    if (!pendingTarget) return;
    const timer = window.setTimeout(() => setVisibleTarget(pendingTarget), 200);
    return () => window.clearTimeout(timer);
  }, [pendingTarget]);
  const acknowledgeNav = (event, to, label) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
    setSidebarOpen(false);
    if (to === location.pathname && !location.search && !location.hash) return;
    event.preventDefault();
    setTarget({ to, label, fromKey: location.key });
    navigate(to);
  };

  const { user, signOut } = useAuth();
  const homeDestination = readStartPage(user?.id) === 'today' ? 'Today' : 'Dashboard';

  // Shell Back is the fallback when the current view does not own its own.
  // See navTrail for the history behavior when the shell is responsible.
  const [backClaims, setBackClaims] = useState([]);
  const claimBack = useCallback(scope => {
    const claim = { scope };
    setBackClaims(current => [...current, claim]);
    return () => setBackClaims(current => current.filter(item => item !== claim));
  }, []);
  const isDashboard = ['/', '/dashboard'].includes(location.pathname);
  const goBack = useGoBack('/');
  const shellBack = shellBackVisibility(isDashboard, backClaims.map(claim => claim.scope));

  // Content scrolls inside <main>, not the window, so React Router can't reset
  // it. Scroll the page to the top on every route change (incl. back/forward)
  // so you always land at the top of the page you arrive on.
  const mainRef = useRef(null);
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0, left: 0 });
    window.scrollTo(0, 0);
  }, [location.pathname]);

  // Every page the user opens goes in the session trail, so a reload or a push
  // notification opening a deep link can still go back to the page that was
  // open last instead of landing on the dashboard.
  useEffect(() => {
    recordVisit(location.pathname + location.search);
  }, [location.pathname, location.search]);
  const { isAM, displayName, profile } = useProfile() || {};

  const {rows:calendarInvitations, act:actOnCalendarInvitation} = useCalendarInvitations(profile?.id);
  const calendarNotes = calendarInvitations.map(row => ({
    id: `calendar:${row.event_id}`, type:'calendar_invitation', eventId:row.event_id,
    title:`Confirm: ${row.title}`,
    message:`${calendarParts(row.starts_at).date} · ${calendarClock(row.starts_at)} Brisbane`,
    createdAt:row.created_at,isRead:Boolean(row.read_at),
  }));
  const bellNotes = [...calendarNotes,...notifications].sort((a,b) => new Date(b.createdAt)-new Date(a.createdAt));
  const unread = bellNotes.filter(n => !n.isRead && n.type !== 'quote_viewed').length;

  // Refresh notifications + counts on data changes instead of polling
  useEffect(() => {
    const refresh = () => {
      setNotifs(getNotifications());
      setCounts(computeCounts());
    };
    window.addEventListener('lusso:data-changed', refresh);
    return () => window.removeEventListener('lusso:data-changed', refresh);
  }, []);

  // The inbox count is the one number on the nav that changes what you do
  // next, and it is the only one not already in local storage — conversations
  // are read straight from Supabase by the Inbox itself. Two count-only
  // queries (`head: true`), so this asks for a number and not for rows: the
  // nav must not become a reason the database is busy.
  //
  // Counts unread inbound messages plus leads nobody has picked up, which is
  // what the Inbox's own badge adds up. One known difference: a lead who
  // submits the form twice before anyone answers is one conversation there and
  // two rows here, so the nav can read one high on a resubmission.
  useEffect(() => {
    if (!supabase) return undefined;
    let cancelled = false;
    const load = async () => {
      try {
        const [msgs, leads] = await Promise.all([
          supabase.from('communications').select('id', { count: 'exact', head: true })
            .eq('direction', 'inbound').is('read_at', null),
          supabase.from('web_enquiries').select('id', { count: 'exact', head: true })
            .eq('status', 'new'),
        ]);
        if (!cancelled) {
          setCounts(c => ({ ...c, inboxUnread: (msgs.count || 0) + (leads.count || 0) }));
        }
      } catch { /* a nav badge is never worth surfacing an error for */ }
    };
    load();
    window.addEventListener('lusso:data-changed', load);
    return () => { cancelled = true; window.removeEventListener('lusso:data-changed', load); };
  }, []);

  // Never let a full-storage save fail silently — warn the user prominently so
  // they can free space / go online (the record is still pushed to the cloud).
  useEffect(() => {
    let last = 0;
    const onFull = () => {
      const now = Date.now();
      if (now - last < 60000) return; // don't spam
      last = now;
      toast('Device storage is full — saved to the cloud but not this device. Free up space or sync soon.', 'error', { duration: 10000 });
    };
    window.addEventListener('lusso:storage-full', onFull);
    return () => window.removeEventListener('lusso:storage-full', onFull);
  }, []);

  // Tapping a push notification focuses the open app and posts the target
  // route back to it — route it through the router so it doesn't hard-reload.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (e) => {
      if (e.data?.type !== 'lusso:navigate' || !e.data.url) return;
      let target;
      try { target = new URL(e.data.url, window.location.origin); } catch { return; }
      if (target.origin !== window.location.origin) return;
      const message = target.searchParams.get('message');
      // An installed phone may post the old project-panel link before its
      // worker has finished updating. Keep that tap in the Inbox as well.
      navigate(message && /^\/jobs\/[^/]+$/.test(target.pathname) && target.searchParams.get('panel') === 'comms'
        ? `/inbox?message=${encodeURIComponent(message)}` : target.pathname + target.search + target.hash);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [navigate]);

  // Close popups on outside click
  useEffect(() => {
    const handler = (e) => {
      if (sideNewRef.current && !sideNewRef.current.contains(e.target)) setSideNewOpen(false);
      if (mobileSheetRef.current && !mobileSheetRef.current.contains(e.target)) setMobileNewOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const handleNotifClick = (n) => {
    if (n.type === 'calendar_invitation') {
      actOnCalendarInvitation(n.eventId);
      setNotifOpen(false);
      navigate(`/calendar?event=${encodeURIComponent(n.eventId)}`);
      return;
    }
    markNotificationRead(n.id);
    setNotifs(getNotifications());
    setNotifOpen(false);
    const key = n.dedupeKey || '';
    const message = n.type === 'comm_inbound' && key.startsWith('comm:') ? key.slice(5)
      : n.type === 'comms_undelivered' ? key.split(':')[1] : '';
    const lead = n.type === 'web_enquiry' && key.startsWith('web_enquiry:') ? key.slice(12) : '';
    navigate(message ? `/inbox?message=${encodeURIComponent(message)}` : lead ? `/inbox?lead=${encodeURIComponent(lead)}` : notificationLink(n));
  };

  const handleMarkAllRead = async () => {
    setNotifs(getNotifications().map(n => (n.isRead ? n : { ...n, isRead: true }))); // clears the badge now
    const results = await Promise.all([markAllNotificationsRead(), calendarNotes.some(n => !n.isRead) ? actOnCalendarInvitation(null) : true]);
    const [res, calendarRead] = results;
    setNotifs(getNotifications());
    // Say so rather than letting them come back on the next device — the old
    // silent failure is exactly why this looked like it did nothing.
    if ((res && res.ok === false) || !calendarRead) {
      toast('Marked read on this device, but we couldn\u2019t reach the server — they may come back.', 'error');
    }
  };

  // Close both menus and navigate
  const handleNew = (to) => {
    setSideNewOpen(false);
    setMobileNewOpen(false);
    setSidebarOpen(false);
    navigate(to);
  };

  return (
    <div className="app-shell flex h-screen overflow-hidden bg-slate-50">

      {/* ── Mobile sidebar overlay ─────────────────────────────────────────── */}
      {/* Layering on mobile: bottom nav z-20 < this scrim z-30 < sidebar z-40 <
          modals z-50, so an open drawer covers the nav instead of being clipped
          by it. */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      {/* Mobile + New sheet overlay is co-located with the sheet below ── */}

      {/* ── Sidebar ───────────────────────────────────────────────────────── */}
      {/* Width is the only thing that animates — the contents swap instantly, so
          nothing is caught mid-fade while the rail is settling.

          `lg:translate-none`, NOT `lg:translate-x-0`. Tailwind v4 compiles these
          to the `translate` CSS property, and ANY value other than `none` —
          including a zero one — makes the element a stacking context. On desktop
          this aside is otherwise static/z-auto, so a translate of 0px trapped
          everything inside it in its own stacking context: the notification and
          "New" panels are absolutely positioned with z-50, but the sidebar paints
          before <main> in DOM order, so dashboard cards drew straight over the
          top of them however high that z-index went. `none` creates no stacking
          context, and the desktop sidebar never needed a translate anyway — it
          only exists to cancel the mobile drawer's -translate-x-full. */}
      <aside className={`app-sidebar fixed inset-y-0 left-0 z-40 bg-sidebar flex flex-col transition-[width,translate] duration-200 lg:translate-none lg:static lg:z-auto ${
        rail ? 'w-64 lg:w-16' : 'w-64'
      } ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>

        {/* Logo */}
        <div className={`flex items-center border-b border-sidebar-border ${rail ? 'justify-center px-2 py-4' : 'gap-3 px-6 py-5'}`}>
          {rail ? (
            <button
              onClick={toggleRail}
              title="Expand navigation (⌘\\)"
              aria-label="Expand navigation"
              className="w-10 h-10 rounded-lg flex items-center justify-center hover:bg-sidebar-hover transition-colors group"
            >
              {/* The mark, swapping to the expand affordance on hover — the rail
                  has no room for both, and the logo is the obvious thing to aim
                  at when you want your navigation back. */}
              <img src="/icon-192.png" alt="Lusso" className="h-6 w-6 rounded group-hover:hidden" />
              <PanelLeftOpen size={18} className="text-white hidden group-hover:block" />
            </button>
          ) : (
            <>
              <div>
                {/* The pair, not the white one on its own: this sat in a
                    dark header until Glass Light, where a white wordmark on a
                    pale bar is a smudge. */}
                <img src="/brand/lusso-black.png" alt="Lusso" className="brand-logo-light h-6 w-auto" />
                <img src="/brand/lusso-white.png" alt="" aria-hidden="true" className="brand-logo-dark h-6 w-auto" />
                <div className="text-slate-400 text-xs mt-1">Job Management</div>
              </div>
              <button
                onClick={toggleRail}
                title="Collapse navigation (⌘\\)"
                aria-label="Collapse navigation"
                className="ml-auto hidden lg:block text-slate-400 hover:text-white p-1 rounded transition-colors"
              >
                <PanelLeftClose size={17} />
              </button>
              <button aria-label="Close sidebar" className="ml-auto lg:hidden text-slate-400 hover:text-white" onClick={() => setSidebarOpen(false)}>
                <X size={18} />
              </button>
            </>
          )}
        </div>

        {/* Back — desktop only; the mobile bar still carries its own. */}
        {shellBack.desktop && (
          <div className={`hidden lg:block ${rail ? 'px-2 pt-3' : 'px-4 pt-4'}`}>
            <button
              onClick={goBack}
              aria-label="Back"
              title="Back"
              className={`flex items-center rounded-lg text-sidebar-text hover:bg-sidebar-hover hover:text-white transition-colors ${
                rail ? 'w-10 h-10 mx-auto justify-center' : 'w-full gap-2 px-3 py-2 text-sm'
              }`}
            >
              <ArrowLeft size={17} />
              {!rail && <span className="font-medium">Back</span>}
            </button>
          </div>
        )}

        <div className={rail?'px-2 pt-3':'px-4 pt-3'}><button aria-label="Search the app" title="Search (Ctrl/Cmd+K)" onClick={()=>{setSearchOpen(true);setSidebarOpen(false);}} className={`flex items-center rounded-lg text-sidebar-text hover:bg-sidebar-hover ${rail?'w-10 h-10 justify-center':'w-full gap-2 px-3 py-2 text-sm'}`}><Search size={17}/>{!rail && <><span className="flex-1 text-left">Search</span><span className="text-[10px] opacity-60">⌘ / Ctrl K</span></>}</button></div>
        {/* + New dropdown */}
        <div className={`${rail ? 'px-2 py-3' : 'px-4 py-4'} relative`} ref={sideNewRef}>
          <button
            onClick={() => setSideNewOpen(v => !v)}
            title={rail ? 'New' : undefined}
            aria-label="New"
            className={`bg-amber-500 hover:bg-amber-400 text-white text-sm font-medium rounded-lg transition-colors flex items-center ${
              rail ? 'w-10 h-10 mx-auto justify-center' : 'w-full gap-2 px-4 py-2.5'
            }`}
          >
            <Plus size={16} />
            {!rail && (
              <>
                <span className="flex-1 text-left">New</span>
                <ChevronDown size={14} className={`transition-transform duration-200 ${sideNewOpen ? 'rotate-180' : ''}`} />
              </>
            )}
          </button>

          {sideNewOpen && (
            <div className={`bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden z-50 ${
              // In the rail the menu can't sit under a 40px button — it flies out
              // beside it instead, which is also where a rail user expects it.
              rail ? 'absolute left-full top-2 ml-2 w-64' : 'mt-1.5 relative'
            }`}>
              {NEW_ACTIONS.map(({ label, sub, to, icon: Icon, color, bg }) => (
                <button
                  key={to}
                  onClick={() => handleNew(to)}
                  className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-slate-50 transition-colors text-left border-b border-slate-50 last:border-0"
                >
                  <div className={`w-8 h-8 rounded-lg ${bg} flex items-center justify-center flex-shrink-0`}>
                    <Icon size={14} className={color} />
                  </div>
                  <div>
                    <div className="text-sm font-medium text-slate-800">{label}</div>
                    <div className="text-xs text-slate-400">{sub}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Grouped nav */}
        <nav className={`flex-1 pb-4 overflow-y-auto overflow-x-visible ${rail ? 'px-2 space-y-2' : 'px-3 space-y-4'}`}>
          {NAV_SECTIONS.map(section => (
            <div key={section.label}>
              {rail ? (
                // A hairline stands in for the section heading, so the grouping
                // survives without the words.
                <div className="h-px bg-sidebar-border/60 mx-2 mb-2 first:hidden" aria-hidden="true" />
              ) : (
                <p className="px-3 mb-1 text-[10px] font-semibold tracking-widest uppercase text-sidebar-text opacity-40 select-none">
                  {section.label}
                </p>
              )}
              <div className="space-y-0.5">
                {section.items.map(({ to, label, icon: Icon, exact, countKey, amOnly }) => {
                  if (amOnly && !isAM) return null;
                  const count = countKey ? counts[countKey] : null;
                  return (
                    <NavLink
                      key={to}
                      to={to}
                      end={exact}
                      onClick={event => acknowledgeNav(event, to, label)}
                      data-route-pending={pendingTarget?.to === to || undefined}
                      title={rail ? label : undefined}
                      aria-label={rail ? label : undefined}
                      className={({ isActive }) =>
                        `flex items-center rounded-lg text-sm transition-colors relative ${
                          rail ? 'justify-center w-10 h-10 mx-auto' : 'gap-3 px-3 py-2.5'
                        } ${
                          isActive
                            ? 'bg-sidebar-active text-white font-medium'
                            : 'text-sidebar-text hover:bg-sidebar-hover hover:text-white'
                        }`
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <Icon size={17} />
                          {rail ? (
                            // No room for the number, but "there is something
                            // waiting" still has to survive the collapse.
                            count > 0 && (
                              <span
                                className="absolute top-1 right-1 w-2 h-2 rounded-full bg-amber-400 ring-2 ring-sidebar"
                                aria-label={`${count} waiting`}
                              />
                            )
                          ) : (
                            <>
                              <span className="flex-1">{label}</span>
                              <CountBadge n={count} active={isActive} />
                            </>
                          )}
                        </>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* User footer */}
        <div className={`border-t border-sidebar-border ${rail ? 'px-2 py-3' : 'px-4 py-4'}`}>
          {rail ? (
            // Who you are and the way out — the two things worth 40px each.
            <div className="flex flex-col items-center gap-2">
              <div className="hidden lg:block">
                <NotificationBell
                  open={notifOpen} setOpen={setNotifOpen}
                  unread={unread} notifications={bellNotes}
                  onMarkAllRead={handleMarkAllRead} onNotifClick={handleNotifClick}
                  placement="side"
                />
              </div>
              <UserMenu
                variant="rail"
                user={user} signOut={signOut}
                displayName={displayName} profile={profile} isAM={isAM}
              />
            </div>
          ) : (
            <>
              <div className="flex items-center gap-3">
                <UserMenu
                  variant="full"
                  user={user} signOut={signOut}
                  displayName={displayName} profile={profile} isAM={isAM}
                />
                <div className="hidden lg:block -ml-1 flex-shrink-0">
                  <NotificationBell
                    open={notifOpen} setOpen={setNotifOpen}
                    unread={unread} notifications={bellNotes}
                    onMarkAllRead={handleMarkAllRead} onNotifClick={handleNotifClick}
                    placement="side"
                  />
                </div>
              </div>

              <BuildMarker />
            </>
          )}
        </div>

      </aside>

      {/* ── Main content ──────────────────────────────────────────────────── */}
      <div className="app-work-area relative flex-1 flex flex-col min-w-0 overflow-hidden">

        {/* Top bar — MOBILE ONLY.
            On a laptop the sidebar is already on screen, so this row was
            spending ~53px of every page on a logo the sidebar repeats, a
            breadcrumb chevron pointing at nothing, and two controls that fit
            perfectly well in the sidebar itself. Back and the bell moved there;
            below `lg` the sidebar is a drawer, so the bar still earns its keep. */}
        <header className="app-mobile-topbar lg:hidden bg-white border-b border-slate-200 px-4 py-3 flex items-center gap-3 flex-shrink-0 relative"
          data-popover-open={notifOpen && !sidebarOpen && !mobileNewOpen && !searchOpen}>
          <button aria-label="Open navigation" className="lg:hidden text-slate-500 hover:text-slate-800" onClick={() => { setNotifOpen(false); setSidebarOpen(true); }}>
            <Menu size={20} />
          </button>
          {shellBack.tablet && (
            <button aria-label="Back" onClick={goBack}
              className={`${shellBack.phone ? 'flex' : 'hidden sm:flex'} items-center gap-1 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg px-2 py-1.5 transition-colors flex-shrink-0`}>
              <ArrowLeft size={18} />
              <span className="hidden sm:inline text-sm font-medium">Back</span>
            </button>
          )}
          <div className="flex items-center gap-1.5 text-sm text-slate-500 min-w-0">
            <img src="/brand/lusso-black.png" alt="Lusso" className="brand-logo-light h-4 w-auto" />
            <img src="/brand/lusso-white.png" alt="Lusso" className="brand-logo-dark h-4 w-auto" />
            <ChevronRight size={14} />
          </div>
          <div className="flex-1" />
          <button aria-label="Search the app" onClick={()=>setSearchOpen(true)} className="p-2 text-slate-500"><Search size={19}/></button>
          <NotificationBell
            open={notifOpen} setOpen={setNotifOpen}
            unread={unread} notifications={bellNotes}
            onMarkAllRead={handleMarkAllRead} onNotifClick={handleNotifClick}
          />
        </header>

        {/* Page content — extra bottom padding on mobile for bottom nav */}
        <main ref={mainRef} className="app-main flex-1 overflow-y-auto overflow-x-hidden pb-[calc(4rem+env(safe-area-inset-bottom))] lg:pb-0">
          {/* `key` on the route is what replays the Glass theme's card
              entrance on every navigation: React throws the subtree away and
              remounts it, so the CSS animations start over. Keyed on pathname
              only (not search) deliberately — a filter change is not a new
              page, and replaying the whole entrance on every keystroke in a
              search box would be unusable.

              The wrapper is `display: contents` (see glass.css §11), so it
              adds no box and cannot affect layout in any theme. Do not give it
              a background, padding or an animation — a real box here breaks
              both `h-full` pages and the cards' backdrop-filter. */}
          <div className="app-page-stage glass-stage" key={location.pathname}>
            <RouteErrorBoundary onError={() => onRouteReady(location.key)}>
              <BackNavigationContext.Provider value={claimBack}>
                <Suspense fallback={<ScreenLoading stage destination={screenDestination(location.pathname, homeDestination)} />}>
                  <Outlet />
                  <RouteReady routeKey={location.key} onReady={onRouteReady} />
                </Suspense>
              </BackNavigationContext.Provider>
              {searchOpen && <GlobalSearch open onClose={()=>setSearchOpen(false)}/>}
            </RouteErrorBoundary>
          </div>
        </main>
        {pendingTarget?.fromKey === location.key && visibleTarget === pendingTarget && (
          <div className="app-nav-status">
            <ScreenLoading compact destination={pendingTarget.to === '/' ? homeDestination : pendingTarget.label}
              className="whitespace-nowrap rounded-full border border-slate-200 bg-white shadow-lg" />
          </div>
        )}
      </div>

      {/* ── Mobile bottom nav ─────────────────────────────────────────────── */}
      {/* h-16 plus the home-indicator inset. On a phone that inset is ~34px of
          untouchable screen; without it the tab row's own labels sit under the
          indicator and every bottom clearance in the app is short by that much. */}
      <nav className="app-bottom-nav lg:hidden fixed bottom-0 inset-x-0 z-20 bg-white border-t border-slate-100 flex items-stretch h-16 pb-[env(safe-area-inset-bottom)] box-content shadow-[0_-4px_12px_rgba(0,0,0,0.06)] no-print">
        {/* The four places work actually happens, in the order you move
            through a day: what's on, what's due, who's asking, what's live.
            Calendar and Contacts came off the bar and stay in the menu —
            they were destinations you visit, not ones you check. */}
        {/* Home */}
        <NavLink to="/" onClick={event => acknowledgeNav(event, "/", "Home")} data-route-pending={pendingTarget?.to === "/" || undefined} end className={({ isActive }) =>
          `flex-1 flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${isActive ? 'text-amber-600' : 'text-slate-400 hover:text-slate-700'}`}>
          <Home size={20} />
          <span>Home</span>
        </NavLink>

        {/* Today */}
        <NavLink to="/today" onClick={event => acknowledgeNav(event, "/today", "Today")} data-route-pending={pendingTarget?.to === "/today" || undefined} className={({ isActive }) =>
          `flex-1 flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${isActive ? 'text-amber-600' : 'text-slate-400 hover:text-slate-700'}`}>
          <ListChecks size={20} />
          <span>Today</span>
        </NavLink>

        {/* + New — centre pill */}
        <div className="flex-1 flex items-center justify-center">
          <button
            onClick={() => setMobileNewOpen(v => !v)}
            aria-label="Create new"
            className="w-12 h-12 rounded-2xl bg-amber-500 hover:bg-amber-400 flex items-center justify-center shadow-lg transition-colors -mt-4"
          >
            <Plus size={22} className="text-white" />
          </button>
        </div>

        {/* Inbox — the one tab whose number means something has to happen.
            "3702 projects" was a fact about the database; three unread
            messages is a thing waiting on you. */}
        <NavLink to="/inbox" onClick={event => acknowledgeNav(event, "/inbox", "Inbox")} data-route-pending={pendingTarget?.to === "/inbox" || undefined} className={({ isActive }) =>
          `flex-1 flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors relative ${isActive ? 'text-amber-600' : 'text-slate-400 hover:text-slate-700'}`}>
          {({ isActive }) => (
            <>
              <div className="relative">
                <Inbox size={20} />
                {counts.inboxUnread > 0 && (
                  <span className={`absolute -top-1 -right-2 text-[9px] font-bold rounded-full px-1 leading-tight ${isActive ? 'bg-amber-500 text-white' : 'bg-amber-500 text-white'}`}>
                    {counts.inboxUnread > 99 ? '99+' : counts.inboxUnread}
                  </span>
                )}
              </div>
              <span>Inbox</span>
            </>
          )}
        </NavLink>

        {/* Projects */}
        <NavLink to="/jobs" onClick={event => acknowledgeNav(event, "/jobs", "Projects")} data-route-pending={pendingTarget?.to === "/jobs" || undefined} className={({ isActive }) =>
          `flex-1 flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${isActive ? 'text-amber-600' : 'text-slate-400 hover:text-slate-700'}`}>
          <Briefcase size={20} />
          <span>Projects</span>
        </NavLink>
      </nav>

      {/* ── Mobile + New action sheet ─────────────────────────────────────── */}
      {mobileNewOpen && (
        <>
          {/* Backdrop — onClick (not onPointerDown) so sheet item clicks fire first */}
          <div
            className="lg:hidden fixed inset-0 z-40"
            aria-hidden="true"
            onClick={() => setMobileNewOpen(false)}
          />
          {/* Sheet — z-50, ref excludes it from mousedown outside-click handler */}
          <div
            ref={mobileSheetRef}
            className="lg:hidden fixed bottom-20 left-3 right-3 z-50 bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden no-print"
          >
            <div className="px-4 py-3 border-b border-slate-100">
              <p className="text-xs font-semibold text-slate-400 uppercase tracking-widest">Create New</p>
            </div>
            {NEW_ACTIONS.map(({ label, sub, to, icon: Icon, color, bg }) => (
              <button
                key={to}
                type="button"
                onClick={() => { setMobileNewOpen(false); navigate(to); }}
                className="w-full flex items-center gap-3 px-4 py-3.5 hover:bg-slate-50 active:bg-slate-100 transition-colors border-b border-slate-50 last:border-0 text-left"
              >
                <div className={`w-10 h-10 rounded-xl ${bg} flex items-center justify-center flex-shrink-0`}>
                  <Icon size={18} className={color} />
                </div>
                <div>
                  <div className="text-sm font-semibold text-slate-800">{label}</div>
                  <div className="text-xs text-slate-400">{sub}</div>
                </div>
              </button>
            ))}
          </div>
        </>
      )}

      <PushPrompt />

    </div>
  );
}
