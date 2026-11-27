import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('projects, documents, prices, import history, orders and calendar mount filters in their headers', () => {
  for (const page of ['Jobs','ProductDocs','PricedItems','ImportHistory','PurchaseOrders','InstallationCalendar']) {
    const jsx = read('src/pages/' + page + '.jsx');
    const start = jsx.search(/<WorkspaceList title=|<DashboardHeader title=/);
    const header = jsx.slice(start, jsx.indexOf('HeaderFilters>', start));
    assert.match(header, /actions=\{[\s\S]+<HeaderFilters/, page);
  }
  assert.match(read('src/pages/Installers.jsx'), /views=\{<>\s*<DashboardViews label="Installer status"/);
  assert.match(read('src/pages/MissingContactDetails.jsx'), /views=\{<>\s*<nav[^>]+aria-label="Contact details scope"/);
});

test('stalled and quote expiry chips can remove their URL filters', () => {
  const jsx = read('src/pages/Jobs.jsx');
  assert.match(jsx, /next.delete\('stalled'\); setSearchParams\(next\)/);
  for (const param of ['quoteExpiry','from','to']) assert.ok(jsx.includes("next.delete('" + param + "')"));
});

test('the scroll pane gets a full-height centred loading stage and header menus are clamped to their header', () => {
  assert.match(read('src/styles/screen-loading.css'), /\.lusso-loading-stage\s*\{\s*min-block-size:100%/);
  assert.match(read('src/styles/workspace-mail.css'), /\.mail-filter-anchor-header .mail-filter-popover\s*\{[\s\S]+width:min\(19rem, calc\(100% - 1.5rem\)\)/);
});
