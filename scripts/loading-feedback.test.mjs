import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('the shared loading indicator cycles all three designs and respects reduced motion', () => {
  const css = read('src/styles/screen-loading.css');
  const markup = read('src/components/ScreenLoading.jsx');
  const motion = css.split('@media (prefers-reduced-motion: no-preference) {')[1].split('@keyframes')[0];
  for (const scene of ['blind','curtain','roller']) {
    assert.ok(motion.includes('animation:lusso-' + scene + '-scene 3.6s linear infinite'));
  }
  assert.match(css, /\.lusso-load-curtain,\.lusso-load-roller \{ opacity:0; \}/);
  assert.match(markup, /role="status"/);
  assert.match(markup, /aria-hidden="true"/);
});

test('nav feedback stays through a chunk fallback and clears on either readiness or failure', () => {
  const layout = read('src/components/Layout.jsx');
  assert.match(layout, /<Suspense fallback=\{<ScreenLoading stage destination=\{screenDestination/);
  assert.match(layout, /<Outlet \/>[\s\S]+<RouteReady routeKey=\{location.key\}/);
  assert.match(layout, /<RouteErrorBoundary onError=\{\(\) => onRouteReady\(location.key\)\}>/);
  assert.match(layout, /setTarget\(\{ to, label, fromKey: location.key \}\);\s*navigate\(to\);/);
});
