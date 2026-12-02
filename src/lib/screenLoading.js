// Reuse a successful preload (or an import already in flight) on navigation.
// A background prefetch failure must not poison the real visit to that screen.
export function createScreenLoader(importScreen) {
  let pending;
  return () => pending ??= Promise.resolve().then(importScreen).catch(cause => {
    pending = undefined;
    const error = new Error('This screen could not be loaded.', { cause });
    error.code = 'LUSSO_SCREEN_LOAD';
    throw error;
  });
}

export function canWarmFieldScreens({ online, visibility, connection }) {
  return online && visibility === 'visible' && !connection?.saveData
    && !['slow-2g', '2g'].includes(connection?.effectiveType);
}

export const LONG_SCREEN_WAIT_MS = 5000;

// Only show product language, never an ID or a raw URL from the address bar.
const SCREEN_DESTINATIONS = [
  [/^\/quotes\/[^/]+\/preview\/?$/, 'Quote'],
  [/^\/install-response(?:\/|$)/, 'Installation request'],
  [/^\/jobs\/new\/?$/, 'New project'],
  [/^\/jobs\/[^/]+(?:\/|$)/, 'Project'],
  [/^\/customers\/missing-details(?:\/|$)/, 'Missing contact details'],
  [/^\/customers\/duplicates(?:\/|$)/, 'Possible duplicates'],
  [/^\/customers\/[^/]+(?:\/|$)/, 'Customer'],
  [/^\/measure-sheets\/recover(?:\/|$)/, 'Measure sheet recovery'],
  [/^\/measure-sheets\/import(?:\/|$)/, 'Import measure sheet'],
  [/^\/content\/queue(?:\/|$)/, 'Content queue'],
  [/^\/import-history(?:\/|$)/, 'Import history'],
  [/^\/priced-items\/import-pdf(?:\/|$)/, 'Import supplier prices'],
  [/^\/curtain-rates\/import(?:\/|$)/, 'Import track prices'],
  [/^\/forgot-password(?:\/|$)/, 'Forgot password'],
  [/^\/reset-password(?:\/|$)/, 'Reset password'],
];
const SCREEN_NAMES = {
  dashboard: 'Dashboard', today: 'Today', jobs: 'Projects', customers: 'Customers',
  inbox: 'Inbox', activity: 'Activity', calendar: 'Calendar', reviews: 'Reviews',
  installers: 'Installers', employees: 'Team', users: 'Team', settings: 'Settings',
  quotes: 'Quotes', 'purchase-orders': 'Purchase orders', 'measure-sheets': 'Measure sheets',
  'product-docs': 'Product docs', 'priced-items': 'Price library', imports: 'Import',
  import: 'Import contacts', content: 'Content', campaigns: 'Campaigns', email: 'Campaigns',
  growth: 'Growth Plan', 'lead-sources': 'Lead Sources',
};

export function screenDestination(pathname, home = 'Dashboard') {
  if (pathname === '/') return home;
  const key = pathname.split('/')[1];
  return SCREEN_DESTINATIONS.find(([pattern]) => pattern.test(pathname))?.[1]
    || (Object.hasOwn(SCREEN_NAMES, key) ? SCREEN_NAMES[key] : 'Lusso');
}

export function screenLoadingCopy({ destination = 'Lusso', status, slow = false } = {}) {
  if (status) return { title: status, announcement: status };
  const action = (slow ? 'Still opening ' : 'Opening ') + destination;
  return { title: destination, detail: slow ? action + '…' : undefined, announcement: action };
}
