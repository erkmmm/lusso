import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('full-width desktop layout only affects the page canvas and embedded quote editor', () => {
  const css = read('src/styles/app-page-width.css');
  const shell = read('src/components/Layout.jsx');
  assert.match(css, /@media screen and \(min-width: 64rem\)/);
  assert.match(css, /\.app-page-stage > :is\(\[class\*="max-w-"\], \.container\):not\(\.fixed, \[role="dialog"\]\)/);
  assert.match(css, /\.app-page-stage \.quote-builder\s*\{/);
  assert.match(css, /width: 100%;\s*max-width: none;/);
  assert.match(shell, /<main[^>]+app-main[^>]*>[\s\S]+<div className="app-page-stage glass-stage"/);
});
