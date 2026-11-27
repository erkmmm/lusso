import {readStartPage} from './lib/workflowOverview';
import ProjectWorkspace from './pages/ProjectWorkspace';
import ProjectRouteRedirect from './components/project/ProjectRouteRedirect';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useEffect, useState, useRef } from 'react';
import { initStore } from './store/data';
import { hydrateFromSupabase, flushPending, dedupeLocalCaches } from './store/db';
import { initDurableStore } from './store/storage';
import { supabase } from './lib/supabase';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { UserProfileProvider } from './contexts/UserProfileContext';
import { RealtimeProvider } from './contexts/RealtimeContext';
import { SidebarProvider } from './contexts/SidebarContext';
import { useVersionCheck } from './hooks/useVersionCheck';
import ToastContainer from './components/ToastContainer';
// Users page merged into Employees (Team) — import kept for redirect only
import Login from './pages/Login';
import ForgotPassword from './pages/ForgotPassword';
import ResetPassword from './pages/ResetPassword';
import Layout from './components/Layout';
import ThemeBackground from './components/ThemeBackground';
import Dashboard from './pages/Dashboard';
import Activity from './pages/Activity';
import Today from './pages/Today';
import Jobs from './pages/Jobs';
import JobTakeoff from './pages/JobTakeoff';
import ContentQueue from './pages/ContentQueue';
import Content from './pages/Content';
import Campaigns from './pages/Campaigns';
import GrowthPlan from './pages/GrowthPlan';
import InstallView from './pages/InstallView';
import Customers from './pages/Customers';
import MissingContactDetails from './pages/MissingContactDetails';
import DuplicateCustomers from './pages/DuplicateCustomers';
import CustomerProfile from './pages/CustomerProfile';
import MeasureSheets from './pages/MeasureSheets';
import NewMeasureSheet from './pages/NewMeasureSheet';
import MeasureSheetView from './pages/MeasureSheetView';
import PurchaseOrder from './pages/PurchaseOrder';
import PurchaseOrderView from './pages/PurchaseOrderView';
import PurchaseOrders from './pages/PurchaseOrders';
import ImportMeasureSheet from './pages/ImportMeasureSheet';
import Installers from './pages/Installers';
import InstallerProfile from './pages/InstallerProfile';
import InstallationCalendar from './pages/InstallationCalendar';
import InstallResponse from './pages/InstallResponse';
import Settings from './pages/Settings';
import ImportQuotes from './pages/ImportQuotes';
import QuoteBuilder from './pages/QuoteBuilder';
import QuoteView from './pages/QuoteView';
import CustomerQuotePage from './pages/CustomerQuotePage';
import GlassBackground from './components/GlassBackground';
import ImportContacts from './pages/ImportContacts';
import ImportHistory from './pages/ImportHistory';
import PricedItems from './pages/PricedItems';
import ProductDocs from './pages/ProductDocs';
import SheetRecovery from './pages/SheetRecovery';

/**
 * `/measure-sheets/new` and `/measure-sheets/:id/edit` used to render the SAME
 * component. React then reconciles the two routes as one element, reuses the
 * instance, and — verified with a diagnostic — keeps serving the OLD route
 * match: after navigating to /edit, useParams().id was still undefined and the
 * page went on rendering the previous sheet. An existing measure sheet showed
 * as one blank line. A sheet that LOOKS lost is how a house gets re-measured.
 *
 * Two defences, because this one is expensive to get wrong:
 *   1. the two routes are DISTINCT component types, so React must unmount one
 *      and mount the other rather than reusing an instance across the change;
 *   2. the sheet id is read from useLocation() — which is always current — and
 *      passed down explicitly, so the page never depends on a route match that
 *      might be stale, and the key forces a real remount when it changes.
 */
function useSheetRoute() {
  const { pathname, search } = useLocation();
  const m = pathname.match(/^\/measure-sheets\/([^/]+)\/edit\/?$/);
  const sheetId = m && m[1] !== 'new' ? m[1] : null;
  return { sheetId, search, key: sheetId ? `edit:${sheetId}` : `new:${search}` };
}

function EditMeasureSheetRoute() {
  const { sheetId, search, key } = useSheetRoute();
  return <NewMeasureSheet key={key} routeSheetId={sheetId} routeSearch={search} />;
}

function NewMeasureSheetRoute() {
  const { sheetId, search, key } = useSheetRoute();
  return <NewMeasureSheet key={key} routeSheetId={sheetId} routeSearch={search} />;
}

import ImportSupplierPDF from './pages/ImportSupplierPDF';
import ImportTrackPrices from './pages/ImportTrackPrices';
import ImportHub from './pages/ImportHub';
import Employees from './pages/Employees';
import EmployeeProfile from './pages/EmployeeProfile';
import QuoteFromJob from './pages/QuoteFromJob';
import QuoteAssistant from './pages/QuoteAssistant';
import OpeningReview from './pages/OpeningReview';
import NewJob from './pages/NewJob';
import PendingApproval from './pages/PendingApproval';
import EmployeeOnboarding from './pages/EmployeeOnboarding';
import Inbox from './pages/Inbox';
import Reviews from './pages/Reviews';
import { useProfile } from './contexts/UserProfileContext';

// Data keys cleared on version change — excludes UI prefs like theme/schema.
// NOTE: lusso_user_profiles is deliberately NOT wiped — it's the signed-in
// user's own profile cache. Wiping it meant that if the post-deploy profile
// re-fetch ever hiccuped, the app fabricated a fresh (pending) profile and
// locked a real account manager out onto the approval screen.
/** Fetch the stamped build version from /version.json */
async function fetchBuildVersion() {
  try {
    const r = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return null;
    const d = await r.json();
    return d?.v ? String(d.v) : null;
  } catch { return null; }
}

// Full hydration pulls every table, so it's the heaviest thing a client does.
// Throttle it: at most one full hydrate per this window, no matter how many
// triggers fire (tab focus, reconnect, poll). Without this, app-switching /
// screen-unlocking on mobile fires a full re-hydrate every time, which was a
// major driver of the database's disk-IO exhaustion.
const MIN_HYDRATE_GAP_MS = 90_000;

function AppRoutes() {
  const { user } = useAuth();
  const { profile, needsOnboarding } = useProfile() || {};
  const [hydrating, setHydrating] = useState(false);
  const lastHydrateRef = useRef(0); // epoch ms of the last full hydrate

  /**
   * Stop the wheel changing a focused number field.
   *
   * Browsers treat a scroll over a focused <input type="number"> as a spinner
   * nudge, so scrolling a measure sheet past a width you had just tapped
   * silently retyped it — a wrong millimetre that looks exactly like a right
   * one, all the way to the supplier. There are 49 number inputs in this app
   * and every one of them is a measurement, a price or a quantity.
   *
   * Blur rather than preventDefault: preventing the event would stop the page
   * scrolling too, so the pointer passing over an input would snag the scroll.
   * Blurring loses the spinner's claim on the wheel and nothing else — and
   * losing focus is what you meant by scrolling away.
   *
   * Capture + passive: capture so it runs before the input sees the event,
   * passive so it can never introduce scroll jank.
   */
  useEffect(() => {
    const onWheel = () => {
      const el = document.activeElement;
      if (el instanceof HTMLInputElement && el.type === 'number') el.blur();
    };
    document.addEventListener('wheel', onWheel, { passive: true, capture: true });
    return () => document.removeEventListener('wheel', onWheel, { capture: true });
  }, []);

  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      // FIRST: restore anything the browser evicted from localStorage from the
      // durable IndexedDB backup, and request persistent (non-evictable)
      // storage. This must run BEFORE initStore(), whose initIfEmpty/schema
      // migration would otherwise write empty defaults over evicted keys and
      // defeat the restore. Timeout-guarded so it can never hang startup.
      await Promise.race([
        initDurableStore(),
        new Promise((res) => setTimeout(res, 3000)),
      ]);
      if (cancelled) return;
      initStore();

      // Collapse any duplicate ids an older build left in the cache, BEFORE a
      // page reads it. A table holding one id twice rendered that record twice
      // and hid another, and React warned about the repeated key.
      const deduped = dedupeLocalCaches();
      if (deduped.removed > 0) window.dispatchEvent(new CustomEvent('lusso:data-changed'));

      if (!user) return;

      // Do we already have cached data on this device (after the restore)? If so,
      // render the app instantly from cache and refresh in the background — NEVER
      // block behind the syncing screen. Only a first-ever login (empty) waits.
      const hasLocalData = ['lusso_customers', 'lusso_jobs', 'lusso_quotes']
        .some(k => (localStorage.getItem(k) || '').length > 20);

      // Track the deployed build for reference. We intentionally do NOT wipe
      // local data on a new build: hydrateFromSupabase() already pulls a fresh,
      // authoritative copy (and keeps newer local edits), so wiping only risked
      // flashing an empty app if the re-download was slow on a mobile connection.
      const deployedVersion = await fetchBuildVersion();
      if (deployedVersion) localStorage.setItem('lusso_last_version', deployedVersion);

      if (!hasLocalData) {
        // First load / empty cache: fully hydrate before showing the app so we
        // never flash an empty Jobs/Customers list. Generous timeout (slow
        // mobile + thousands of rows); SlowLoadRetry is the escape hatch.
        setHydrating(true);
        await Promise.race([
          hydrateFromSupabase(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('hydration timed out')), 45000)),
        ]);
      } else {
        // Have cache: the app is already rendered from it. Refresh in the
        // background, but don't let a hung request block — fall through to
        // cached data after 20s and let the visibility/poll catch up.
        await Promise.race([
          hydrateFromSupabase(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('hydration timed out')), 20000)),
        ]);
      }
      // Fresh data is in localStorage now — nudge pages to re-render with it.
      lastHydrateRef.current = Date.now();
      window.dispatchEvent(new CustomEvent('lusso:data-changed'));
    };

    // Never strand the user on the syncing screen: any hydration failure or
    // timeout (network, storage quota, stuck session) logs and falls through to
    // the app with whatever local data exists. The visibility/poll re-hydrates.
    run()
      .catch(e => console.error('[app] hydration failed — continuing with local data:', e))
      .finally(() => { if (!cancelled) setHydrating(false); });

    return () => { cancelled = true; };
  // Depend on user.id only — NOT the user object (onAuthStateChange gives a
  // fresh object on every token refresh).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Re-hydrate when the tab becomes visible again (catches changes made on
  // other devices while this tab was in the background or screen was off).
  useEffect(() => {
    if (!user) return;
    const handleVisible = () => {
      if (document.visibilityState !== 'visible') return;
      // Throttle: don't re-pull every table on every tab focus / screen unlock.
      if (Date.now() - lastHydrateRef.current < MIN_HYDRATE_GAP_MS) return;
      lastHydrateRef.current = Date.now();
      hydrateFromSupabase().then(() => {
        window.dispatchEvent(new CustomEvent('lusso:data-changed'));
      });
    };
    // On reconnect, immediately push anything queued while offline (on-site work)
    // so it reaches the server before the next refresh could touch it. A reconnect
    // is worth a hydrate even inside the throttle window.
    const handleOnline = () => {
      flushPending()
        .then(() => { lastHydrateRef.current = Date.now(); return hydrateFromSupabase(); })
        .then(() => window.dispatchEvent(new CustomEvent('lusso:data-changed')))
        .catch(() => {});
    };
    document.addEventListener('visibilitychange', handleVisible);
    window.addEventListener('online', handleOnline);
    return () => {
      document.removeEventListener('visibilitychange', handleVisible);
      window.removeEventListener('online', handleOnline);
    };
  }, [user]);

  // ── Polling fallback ──────────────────────────────────────────────────
  // Realtime already delivers live changes; this poll is only a safety net for
  // environments where the WebSocket is dropped. It is deliberately LIGHT: a
  // long interval, few tables, and exponential backoff on failure — an earlier
  // 4-second/7-table version was overloading the database on a busy day.
  const lastSeenRef = useRef(null);
  useEffect(() => {
    if (!user || !supabase) return;

    const BASE_MS = 60000;   // normal cadence (lengthened to ease DB load)
    const MAX_MS  = 300000;  // back off up to 5 min after repeated failures
    let delay = BASE_MS;
    let timer = null;
    let stopped = false;

    const poll = async () => {
      if (stopped) return;
      if (document.visibilityState !== 'visible') { timer = setTimeout(poll, delay); return; }
      try {
        // Retry any writes still queued from a flaky connection (no-op if none).
        await flushPending();
        // Probe max(updated_at) on a few core tables only (single row each).
        // `notifications` is watched on created_at: it has no updated_at column,
        // and its rows are inserted by the server (quote opened/accepted, inbound
        // comms, installer responses). Nothing local changes when one lands, so
        // while this list was jobs/quotes/customers only, a new notification
        // never triggered a re-hydrate and the bell sat still until a full
        // reload — or until something unrelated happened to change too.
        const POLL_TABLES = [
          { table: 'jobs',          col: 'updated_at' },
          { table: 'quotes',        col: 'updated_at' },
          { table: 'customers',     col: 'updated_at' },
          { table: 'notifications', col: 'created_at' },
        ];
        const results = await Promise.all(
          POLL_TABLES.map(({ table, col }) =>
            supabase.from(table).select(col).order(col, { ascending: false }).limit(1).maybeSingle()
              .then(r => ({ ...r, col }))
          )
        );
        const latest = results.map(r => r.data?.[r.col]).filter(Boolean).sort().pop() ?? null;

        if (!lastSeenRef.current) {
          lastSeenRef.current = latest; // baseline only
        } else if (latest && latest !== lastSeenRef.current) {
          // Something changed elsewhere. Respect the hydrate throttle; if we're
          // inside the window, leave lastSeenRef so the next cycle retries.
          if (Date.now() - lastHydrateRef.current >= MIN_HYDRATE_GAP_MS) {
            lastSeenRef.current = latest;
            lastHydrateRef.current = Date.now();
            await hydrateFromSupabase();
            window.dispatchEvent(new CustomEvent('lusso:data-changed'));
          }
        }
        delay = BASE_MS; // success — reset cadence
      } catch {
        delay = Math.min(MAX_MS, delay * 2); // failure — back off, don't pile on
      } finally {
        if (!stopped) timer = setTimeout(poll, delay);
      }
    };

    // Start polling after a delay so mount hydration completes first
    const start = setTimeout(poll, 8000);

    return () => {
      stopped = true;
      clearTimeout(start);
      if (timer) clearTimeout(timer);
    };
  }, [user]);

  // Still loading auth session OR syncing from cloud
  if (user === undefined || hydrating) {
    return (
      <div className="loading-screen min-h-screen flex flex-col items-center justify-center gap-3">
        <img src="/brand/lusso-black.png" alt="Lusso" className="loading-logo-light h-9 w-auto animate-pulse" />
        <img src="/brand/lusso-white.png" alt="Lusso" className="loading-logo-dark h-9 w-auto animate-pulse" />
        {hydrating && (
          <p className="text-slate-500 text-sm font-medium animate-pulse">Syncing from cloud…</p>
        )}
        {/* Escape hatch — if loading hangs (e.g. a stale cached build), let the
            user force a fresh reload instead of being stranded here. */}
        <SlowLoadRetry />
      </div>
    );
  }

  // Not logged in — show login for all protected routes
  if (!user) {
    return (
      <Routes>
        <Route path="/install-response/:token" element={<InstallResponse />} />
        <Route path="/quotes/:id/preview"       element={<CustomerQuotePage />} />
        <Route path="/forgot-password"          element={<ForgotPassword />} />
        <Route path="/reset-password"           element={<ResetPassword />} />
        <Route path="*"                         element={<Login />} />
      </Routes>
    );
  }

  // Pending user — show waiting screen regardless of route
  if (
    profile?.accountType === 'pending_user' ||
    profile?.accountType === 'pending'      || // legacy
    profile?.role        === 'pending'      || // legacy localStorage cache
    profile?.role        === 'pending_user' || // legacy localStorage cache
    profile?.status      === 'pending'
  ) {
    return (
      <Routes>
        <Route path="/install-response/:token" element={<InstallResponse />} />
        <Route path="/quotes/:id/preview"      element={<CustomerQuotePage />} />
        <Route path="*"                        element={<PendingApproval />} />
      </Routes>
    );
  }

  // Approved employee who hasn't completed their profile yet
  if (needsOnboarding) {
    return (
      <Routes>
        <Route path="/install-response/:token" element={<InstallResponse />} />
        <Route path="/quotes/:id/preview"      element={<CustomerQuotePage />} />
        <Route path="*"                        element={<EmployeeOnboarding />} />
      </Routes>
    );
  }

  return (
    <Routes>
        {/* Public pages — no layout wrapper */}
        <Route path="/install-response/:token"  element={<InstallResponse />} />
        <Route path="/quotes/:id/preview"        element={<CustomerQuotePage />} />

        {/* Main app with layout — a layout route rendering <Outlet/>, NOT a
            descendant <Routes> under a splat. The old splat+descendant pattern
            failed to re-match the root "/" route when navigating to it from
            another page (the previous page stayed mounted until a refresh). */}
        <Route element={<Layout />}>
              <Route path="/"                           element={<StartPage />} />
              <Route path="/dashboard"                  element={<Dashboard />} />
              <Route path="/activity"                   element={<Activity />} />
              <Route path="/today"                      element={<Today />} />
              <Route path="/jobs"                       element={<Jobs />} />
              <Route path="/jobs/new"                   element={<NewJob />} />
              <Route path="/jobs/:id"                   element={<ProjectWorkspace />} />
              <Route path="/jobs/:id/takeoff"           element={<ProjectRouteRedirect kind="job"><JobTakeoff /></ProjectRouteRedirect>} />
              <Route path="/jobs/:id/install"           element={<ProjectRouteRedirect kind="job"><InstallView /></ProjectRouteRedirect>} />
              <Route path="/content"                    element={<Content />} />
              <Route path="/campaigns"                  element={<Campaigns />} />
              {/* The page was "Email" before it could also send SMS. Kept so
                  existing bookmarks and links don't 404. */}
              <Route path="/email"                      element={<Campaigns />} />
              <Route path="/content/queue"              element={<ContentQueue />} />
              <Route path="/customers"                  element={<Customers />} />
              <Route path="/customers/missing-details" element={<MissingContactDetails />} />
              <Route path="/customers/duplicates"      element={<DuplicateCustomers />} />
              <Route path="/customers/:id"              element={<CustomerProfile />} />
              <Route path="/measure-sheets"             element={<MeasureSheets />} />
              <Route path="/measure-sheets/new"         element={<ProjectRouteRedirect kind="newSheet"><NewMeasureSheetRoute /></ProjectRouteRedirect>} />
              <Route path="/measure-sheets/import"      element={<ProjectRouteRedirect kind="newSheet"><ImportMeasureSheet /></ProjectRouteRedirect>} />
              <Route path="/measure-sheets/:id"         element={<ProjectRouteRedirect kind="sheet"><MeasureSheetView /></ProjectRouteRedirect>} />
              <Route path="/measure-sheets/:id/purchase-order" element={<ProjectRouteRedirect kind="sheet"><PurchaseOrder /></ProjectRouteRedirect>} />
              <Route path="/purchase-orders"            element={<PurchaseOrders />} />
              <Route path="/purchase-orders/:id"        element={<ProjectRouteRedirect kind="order"><PurchaseOrderView /></ProjectRouteRedirect>} />
              <Route path="/measure-sheets/:id/openings" element={<ProjectRouteRedirect kind="sheet"><OpeningReview /></ProjectRouteRedirect>} />
              <Route path="/measure-sheets/:id/edit"    element={<ProjectRouteRedirect kind="sheet"><EditMeasureSheetRoute /></ProjectRouteRedirect>} />
              <Route path="/measure-sheets/recover"     element={<SheetRecovery />} />
              <Route path="/installers"                 element={<Installers />} />
              <Route path="/installers/:id"             element={<InstallerProfile />} />
              <Route path="/calendar"                   element={<InstallationCalendar />} />
              <Route path="/settings"                   element={<Settings />} />
              <Route path="/import"                     element={<ImportContacts />} />
              <Route path="/import-history"             element={<ImportHistory />} />
              <Route path="/priced-items"               element={<PricedItems />} />
              <Route path="/product-docs"               element={<ProductDocs />} />
              <Route path="/priced-items/import-pdf"   element={<ImportSupplierPDF />} />
              <Route path="/imports"                    element={<ImportHub />} />
              <Route path="/curtain-rates/import"        element={<ImportTrackPrices />} />
              {/* Quotes list is merged into Projects — quotes live inside a project now. */}
              <Route path="/quotes"                     element={<Navigate to="/jobs" replace />} />
              {/* The global notes page is gone: a note belongs to the measure sheet
                  or job it is about and is read there. Old bookmarks and any push
                  written before the link fix land on Today, which lists what's due. */}
              <Route path="/notes"                      element={<Navigate to="/today" replace />} />
              <Route path="/quotes/import"                     element={<ImportQuotes />} />
              <Route path="/quotes/new"                        element={<ProjectRouteRedirect kind="quote"><QuoteBuilder /></ProjectRouteRedirect>} />
              <Route path="/jobs/:jobId/quote-assistant" element={<ProjectRouteRedirect kind="newQuote"><QuoteAssistant /></ProjectRouteRedirect>} />
              <Route path="/quotes/new-from-job/:jobId"        element={<ProjectRouteRedirect kind="newQuote"><QuoteFromJob /></ProjectRouteRedirect>} />
              <Route path="/quotes/:id"                        element={<ProjectRouteRedirect kind="quote"><QuoteView /></ProjectRouteRedirect>} />
              <Route path="/quotes/:id/edit"                   element={<ProjectRouteRedirect kind="quote"><QuoteBuilder /></ProjectRouteRedirect>} />
              <Route path="/employees"                  element={<Employees />} />
              <Route path="/employees/:id"              element={<EmployeeProfile />} />
              <Route path="/users"                      element={<Navigate to="/employees" replace />} />
              <Route path="/inbox"                      element={<Inbox />} />
              <Route path="/reviews"                    element={<Reviews />} />
              <Route path="/growth"                     element={<GrowthPlan />} />
              <Route path="*"                           element={<Dashboard />} />
        </Route>
      </Routes>
  );
}

// ── Update banner — shown when a new deployment is detected ──────────────────
// Escape hatches on the loading screen: after 12s offer a reload, and a
// full sign-out+reset so a stuck session (or wrongly-cached profile) can
// always be broken out of and re-authenticated.
function SlowLoadRetry() {
  const [slow, setSlow] = useState(false);
  const { signOut } = useAuth();
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 12000);
    return () => clearTimeout(t);
  }, []);
  if (!slow) return null;
  const hardReset = async () => {
    try { await signOut(); } catch { /* ignore */ }
    try { localStorage.removeItem('lusso_user_profiles'); localStorage.removeItem('lusso_last_version'); } catch { /* ignore */ }
    window.location.reload();
  };
  return (
    <div className="mt-3 flex flex-col items-center gap-2">
      <button
        onClick={() => window.location.reload()}
        className="text-xs font-medium text-slate-400 border border-slate-200 rounded-lg px-3 py-1.5 hover:text-slate-600 transition-colors"
      >
        Taking a while? Tap to reload
      </button>
      <button
        onClick={hardReset}
        className="text-xs font-medium text-slate-400 hover:text-slate-600 underline"
      >
        Still stuck? Sign out and start over
      </button>
    </div>
  );
}

/**
 * The customer's quote is not our app.
 *
 * This banner is mounted above the routes so it survives navigation, which
 * also means it was appearing over the one page in the product that belongs to
 * somebody outside the business. A customer reading a quotation has no build
 * to update and no idea what the message means — it reads as the document
 * being unreliable, on the page where that costs the most.
 */
const isCustomerFacing = (pathname) => /^\/quotes\/[^/]+\/preview\/?$/.test(pathname);

function UpdateBanner() {
  const { pathname } = useLocation();
  const { updateAvailable, applyUpdate } = useVersionCheck();
  if (!updateAvailable || isCustomerFacing(pathname)) return null;
  return (
    <div data-app-update data-noprint="true" className="no-print fixed bottom-20 lg:bottom-4 left-1/2 -translate-x-1/2 z-[9999] w-[calc(100%-2rem)] max-w-sm">
      <div className="bg-slate-900 text-white rounded-2xl shadow-2xl px-4 py-3 flex items-center gap-3">
        <div className="w-2 h-2 rounded-full bg-green-400 animate-pulse flex-shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold">New version available</p>
          <p className="text-xs text-slate-400">Tap to update and get the latest features.</p>
        </div>
        <button
          onClick={applyUpdate}
          className="flex-shrink-0 bg-white text-slate-900 text-xs font-bold px-3 py-1.5 rounded-lg hover:bg-slate-100 transition-colors"
        >
          Update
        </button>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <ThemeBackground />
        <GlassBackground />
        <AuthProvider>
          <UserProfileProvider>
            <RealtimeProvider>
              {/* Above the routes so a page can ask for the nav rail as it
                  mounts, and the choice survives navigating between them. */}
              <SidebarProvider>
                <AppRoutes />
                <UpdateBanner />
                <ToastContainer />
              </SidebarProvider>
            </RealtimeProvider>
          </UserProfileProvider>
        </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}

function StartPage(){const {user}=useAuth();return readStartPage(user?.id)==='today'?<Navigate to="/today" replace/>:<Dashboard/>;}
