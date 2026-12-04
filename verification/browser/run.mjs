import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { build, preview } from 'vite';
import { snapshot } from '../snapshot.mjs';
import { calendarTitle, fixtureKey, fixtureOrigin, installFixture, project, quotePath, staffEmail, staffPassword } from './fixture.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const evidenceDir = resolve(process.env.LUSSO_EVIDENCE_DIR || '.verification/browser');
const browserChannel = process.env.LUSSO_BROWSER_CHANNEL;
const profiles = {
  desktop: { viewport: { width: 1440, height: 900 } },
  mobile: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
};
const timeout = 10000;
const staffRoutes = [
  ['customers', '/customers', 'Customers'],
  ['missing-contact-details', '/customers/missing-details', 'Missing contact details'],
  ['possible-duplicates', '/customers/duplicates', 'Possible duplicates'],
  ['new-project', '/jobs/new', 'New Project'],
  ['measure-sheets', '/measure-sheets', 'Measure Sheets'],
  ['measure-recovery', '/measure-sheets/recover', 'Recover a measure sheet'],
  ['purchase-orders', '/purchase-orders', 'Purchase Orders'],
  ['installers', '/installers', 'Installers'],
  ['settings', '/settings', 'Settings'],
  ['team', '/employees', 'Team'],
  ['price-library', '/priced-items', 'Priced Items'],
  ['product-docs', '/product-docs', 'Product Docs'],
  ['import-hub', '/imports', 'Import'],
  ['import-contacts', '/import', 'Import Contacts'],
  ['import-history', '/import-history', 'Import History'],
  ['import-supplier-pdf', '/priced-items/import-pdf', 'Import from Supplier PDF'],
  ['import-track-prices', '/curtain-rates/import', 'Update track prices'],
  ['import-quotes', '/quotes/import', 'Import Quotient Quotes'],
  ['reviews', '/reviews', 'Google Reviews'],
  ['content', '/content', 'Content'],
  ['content-queue', '/content/queue', 'Content'],
  ['campaigns', '/campaigns', 'Campaigns'],
  ['growth-plan', '/growth', 'Growth plan'],
];

async function main() {
  await mkdir(evidenceDir, { recursive: true });
  // This process never loads dotenv files or production Vite credentials.
  for (const name of Object.keys(process.env)) if (name.startsWith('VITE_')) delete process.env[name];
  process.env.VITE_SUPABASE_URL = fixtureOrigin;
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY = fixtureKey;
  const source = snapshot();
  const builtAt = new Date().toISOString();
  const buildHash = source.fingerprint.slice(0, 10);
  const outDir = await mkdtemp(resolve(tmpdir(), 'lusso-browser-'));
  let server;
  let browser;
  try {
    await build({ root, envDir: false, build: { outDir, emptyOutDir: true, reportCompressedSize: false }, logLevel: 'warn',
      define: { __BUILD_SHA__: JSON.stringify(buildHash), __BUILT_AT__: JSON.stringify(builtAt) } });
    await writeFile(resolve(outDir, 'version.json'), JSON.stringify({ v: source.fingerprint, sha: buildHash, builtAt }));
    server = await preview({ root, envDir: false, build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
    const address = server.httpServer.address();
    assert(address && typeof address === 'object', 'The local application must be listening');
    const appOrigin = `http://127.0.0.1:${address.port}`;
    browser = await chromium.launch({ channel: browserChannel, headless: true, args: [
      '--disable-background-networking', '--proxy-server=http://127.0.0.1:9', '--proxy-bypass-list=127.0.0.1',
    ] });
    const runs = await Promise.all(Object.entries(profiles).map(([name, options]) => runProfile(browser, appOrigin, name, options)));
    await writeFile(resolve(evidenceDir, 'browser-results.json'), JSON.stringify({ source, isolation: fixtureOrigin, runs }, null, 2) + '\n');
    const failures = runs.flatMap(run => run.cases.filter(test => test.error).map(test => `${run.profile}/${test.name}: ${test.error}`));
    assert.equal(failures.length, 0, failures.join('\n'));
    console.log(`Browser verification passed ${runs.reduce((sum, run) => sum + run.cases.length, 0)} cases across desktop and mobile.`);
  } finally {
    await browser?.close();
    if (server) await new Promise((done, fail) => server.httpServer.close(error => error ? fail(error) : done()));
    await rm(outDir, { recursive: true, force: true });
  }
}

async function runProfile(browser, appOrigin, profile, options) {
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'Australia/Brisbane',
    reducedMotion: 'reduce', acceptDownloads: false, ...options });
  const fixture = await installFixture(context, appOrigin);
  const page = await context.newPage();
  page.setDefaultTimeout(timeout);
  page.setDefaultNavigationTimeout(timeout);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && message.text().startsWith('[app] page render error')) errors.push(message.text());
  });
  const cases = [];
  const heading = name => page.getByRole('heading', { name, exact: typeof name === 'string' }).first();
  async function visit(path, name) {
    const response = await page.goto(new URL(path, appOrigin).href, { waitUntil: 'domcontentloaded' });
    assert(response?.ok(), `${path} returned ${response?.status()}`);
    if (name) await heading(name).waitFor();
  }
  async function signIn(password) {
    await page.locator('input[type=email]').fill(staffEmail);
    await page.locator('input[type=password]').fill(password);
    await page.locator('form').getByRole('button', { name: 'Sign in', exact: true }).click();
  }
  async function record(name, test) {
    const count = errors.length;
    const file = `${profile}-${name}.png`;
    try {
      await test();
      const layout = await page.evaluate(() => ({ width: globalThis.innerWidth, scrollWidth: globalThis.document.documentElement.scrollWidth, screenHeight: globalThis.innerHeight }));
      assert(layout.scrollWidth <= layout.width + 1, `Document overflows ${layout.width}px viewport (${layout.scrollWidth}px)`);
      assert.deepEqual(errors.slice(count), [], 'App reported uncaught or caught React render errors');
      await page.screenshot({ path: resolve(evidenceDir, file), animations: 'disabled' });
      cases.push({ name, screenshot: file, layout });
    } catch (error) {
      const failed = `failed-${file}`;
      await page.screenshot({ path: resolve(evidenceDir, failed), animations: 'disabled', timeout: 3000 }).catch(() => {});
      const message = [error.message, ...errors.slice(count)].join('\n');
      cases.push({ name, error: message, screenshot: failed });
      console.error(`${profile}/${name}: ${message}`);
    }
  }
  try {
    await record('staff-route-requires-login', () => visit('/jobs', 'Welcome back'));
    await record('incorrect-password', async () => {
      await visit('/jobs', 'Welcome back');
      await signIn('incorrect-fixture-password');
      await page.getByText('Incorrect email or password. Please try again.', { exact: true }).waitFor();
      assert.equal(await heading('Projects').count(), 0);
    });
    await record('forgot-password', () => visit('/forgot-password', 'Forgot password?'));
    await record('reset-password', () => visit('/reset-password', 'Set new password'));
    await record('invalid-installer-link', () => visit('/install-response/invalid-fixture', 'Link Not Found'));
    await record('quote-invalid-token', async () => {
      await visit(quotePath.replace(/t=.*/, 't=invalid-fixture'));
      await page.getByText('Quote not found or has been removed.', { exact: true }).waitFor();
      assert.equal(await page.getByText('Sample shade', { exact: true }).count(), 0);
    });
    await record('quote-public', async () => {
      await visit(quotePath);
      await page.getByText('Sample shade', { exact: true }).first().waitFor();
      assert(await page.getByText('QT-FIXTURE', { exact: false }).first().isVisible());
    });
    await record('quote-missing-token', async () => {
      await visit(quotePath.split('?')[0]);
      await page.getByText('Incomplete link', { exact: true }).waitFor();
      assert.equal(await page.getByText('Sample shade', { exact: true }).count(), 0);
    });
    await record('side-effects-denied', async () => {
      await visit('/jobs', 'Welcome back');
      const statuses = await page.evaluate(async synthetic => {
        const paths = ['/api/send-quote', '/api/send-purchase-order', '/api/send-installer',
          synthetic + '/functions/v1/send-communication', synthetic + '/functions/v1/xero-create-invoice',
          synthetic + '/rest/v1/customers'];
        const outcomes = await Promise.all(paths.map(async path => (await fetch(path, { method: 'POST' })).status));
        const outbound = await fetch('https://unknown-provider.invalid/operation', { method: 'POST' }).then(() => false, () => true);
        return { outcomes, outbound };
      }, fixtureOrigin);
      assert.deepEqual(statuses.outcomes, Array(6).fill(451));
      assert.equal(statuses.outbound, true);
      assert(fixture.denied.includes('POST https://unknown-provider.invalid/operation'));
    });
    await record('dashboard', async () => {
      await visit('/', 'Welcome back');
      await signIn(staffPassword);
      await heading('Dashboard').waitFor();
      await page.getByTitle('Figures hidden — tap to show').click();
      assert.equal(await page.getByTitle('Hide figures (for when clients can see the screen)').getAttribute('aria-pressed'), 'false');
      await page.reload({ waitUntil: 'domcontentloaded' });
      await heading('Dashboard').waitFor();
      assert.equal(await page.getByTitle('Figures hidden — tap to show').getAttribute('aria-pressed'), 'true');
      await page.getByTitle('Figures hidden — tap to show').click();
    });
    if (cases.at(-1).error) return { profile, cases, requests: fixture.requests, denied: fixture.denied };
    await record('today', async () => {
      await visit('/today', 'Today');
      const start = page.getByLabel('App starting page');
      await start.selectOption('today');
      await visit('/', 'Today');
      await start.selectOption('dashboard');
    });
    await record('projects', async () => {
      await visit('/jobs', 'Projects');
      const search = page.getByPlaceholder('Search by name, business, phone, email, address…');
      await search.fill('no-fixture-matches');
      await page.getByText('No projects found', { exact: true }).waitFor();
      await search.fill('Fictional Customer');
      await page.getByRole('button', { name: /Fictional Customer/ }).click();
      await heading('Fictional Customer').waitFor();
      assert.equal(new URL(page.url()).pathname, `/jobs/${project.id}`);
      await visit('/jobs', 'Projects');
    });
    await record('project-workspace', async () => {
      await visit(`/jobs/${project.id}`, 'Fictional Customer');
      const section = page.getByRole('navigation', { name: 'Project sections' }).getByRole('button', { name: 'Measurements' });
      await section.click();
      assert.equal(new URL(page.url()).searchParams.get('section'), 'measurements');
      await page.reload({ waitUntil: 'domcontentloaded' });
      assert.equal(await section.getAttribute('aria-current'), 'page');
      await page.getByRole('button', { name: 'Documents', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Documents' });
      await dialog.getByText('Plans and customer documents from this project’s quotes.').waitFor();
      assert.equal(new URL(page.url()).searchParams.get('panel'), 'documents');
    });
    const calendarForm = () => page.getByRole('heading', { name: 'New Calendar Entry', exact: true }).locator('../..');
    await record('calendar', async () => {
      await visit('/calendar', 'Calendar');
      await page.getByRole('button', { name: 'Week', exact: true }).click();
      await page.getByRole('button', { name: 'New Entry', exact: true }).click();
      await calendarForm().getByRole('button', { name: 'Cancel', exact: true }).click();
      await calendarForm().waitFor({ state: 'hidden' });
    });
    await record('calendar-save', async () => {
      await visit('/calendar', 'Calendar');
      await page.getByRole('button', { name: 'New Entry', exact: true }).click();
      const dialog = calendarForm();
      await dialog.getByRole('button', { name: /Check Measure/ }).click();
      await dialog.locator('input[type=text]').first().fill(calendarTitle);
      await dialog.locator('select').filter({ has: page.getByRole('option', { name: 'Fictional Customer', exact: true }) }).selectOption('fixture-customer');
      await dialog.locator('select').filter({ has: page.getByRole('option', { name: project.job_number, exact: true }) }).selectOption(project.id);
      const date = await dialog.locator('input[type=date]').inputValue();
      await dialog.locator('input[type=time]').nth(0).fill('15:00');
      await dialog.locator('input[type=time]').nth(1).fill('15:30');
      const saved = page.waitForResponse(response => response.url().startsWith(fixtureOrigin + '/rest/v1/calendar_events?')
        && response.request().method() === 'POST');
      await dialog.getByRole('button', { name: 'Create Entry', exact: true }).click();
      assert.equal((await saved).status(), 201);
      await dialog.waitFor({ state: 'hidden' });
      const [event] = fixture.calendarEvents();
      assert.equal(fixture.calendarEvents().length, 1);
      assert.equal(event.start_at, `${date}T15:00:00`);
      assert.equal(event.end_at, `${date}T15:30:00`);
      await visit('/calendar', 'Calendar');
      await page.getByRole('button', { name: 'List', exact: true }).click();
      await page.getByText(calendarTitle, { exact: true }).first().click();
      await heading(calendarTitle).waitFor();
    });
    await record('inbox', async () => {
      await visit('/inbox', 'Inbox');
      await page.getByTitle('New message').click();
      await heading('New message').waitFor();
    });
    for (const [name, path, title] of staffRoutes) await record(name, () => visit(path, title));
    await record('legacy-route-targets', async () => {
      for (const [path, target, title] of [
        ['/quotes', '/jobs', 'Projects'], ['/notes', '/today', 'Today'], ['/users', '/employees', 'Team'],
      ]) {
        await visit(path, title);
        assert.equal(new URL(page.url()).pathname, target);
      }
      await visit('/email', 'Campaigns');
    });
    await record('staff-awaiting-approval', async () => {
      fixture.staffProfile({ role: 'pending', status: 'pending' });
      await visit('/jobs', /Awaiting approval/);
      assert.equal(await heading('Projects').count(), 0);
      await visit(quotePath);
      await page.getByText('Supply only.', { exact: true }).waitFor();
      await visit('/jobs', /Awaiting approval/);
    });
    await record('employee-onboarding', async () => {
      fixture.staffProfile({ role: 'standard_user', status: 'active', is_employee: true, employee_profile_completed: false });
      await visit('/jobs', 'Welcome to Lusso');
      assert.equal(await heading('Projects').count(), 0);
    });
    return { profile, cases, requests: [...new Set(fixture.requests)], denied: [...new Set(fixture.denied)] };
  } finally {
    await context.close();
  }
}

await main();
