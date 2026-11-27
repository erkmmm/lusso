import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const layers = read('src/styles/app-popup-layers.css');
const layout = read('src/components/Layout.jsx');
const workspace = read('src/styles/workspace-mail.css');
const tier = name => Number(layers.match(new RegExp('--lusso-layer-' + name + ':\\s*(\\d+)'))[1]);

test('the notification layer stays above page controls and passive prompts but below dialogs', () => {
  assert.ok(20 < tier('passive-prompt') && tier('passive-prompt') < tier('page-popover'));
  assert.ok(tier('page-popover') < tier('shell-popover') && 40 < tier('shell-popover') && tier('shell-popover') < 50);
  assert.match(layers, /\.app-mobile-topbar\[data-popover-open="true"\]\s*\{ z-index:var\(--lusso-layer-shell-popover\)/);
  assert.match(layout, /data-popover-open=\{notifOpen && !sidebarOpen && !mobileNewOpen && !searchOpen\}/);
  assert.doesNotMatch(workspace.match(/\.mail-workspace-header \{[^}]+\}/)[0], /z-index/);
  assert.match(workspace, /z-index: var\(--lusso-layer-page-popover, 35\)/);
});

test('only the visible notification trigger dismisses on an outside pointer event', () => {
  assert.match(layout, /trigger\.current\?\.getClientRects\(\)\.length/);
  assert.match(layout, /onscreen\(\) && !ref\.current\?\.contains\(e\.target\)/);
  assert.match(layout, /data-placement=\{placement\}/);
});
