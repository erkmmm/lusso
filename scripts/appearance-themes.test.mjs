import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { COLOR_THEMES, normalizeColorTheme } from '../src/lib/appearanceThemes.js';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const beforePaint = read('index.html').match(/<script>\s*(\(function[\s\S]*?\}\)\(\);)/)[1];

test('theme selection and first paint agree, including retired choices', () => {
  for (const palette of [...COLOR_THEMES, 'glass', 'glass-light', 'taupe', 'apex', 'cyberpunk', 'unexpected', null]) {
    for (const mode of ['light', 'dark', 'system']) {
      const classes = new Set();
      runInNewContext(beforePaint, {
        document: { documentElement: { classList: { add: value => classes.add(value) } } },
        localStorage: { getItem: k => ({lusso_color_theme: palette, lusso_theme: mode})[k] || null },
        window: { matchMedia: () => ({matches:true}) },
        Date,
      });
      assert.deepEqual([...classes].filter(c => c.startsWith('theme-')), ['theme-' + normalizeColorTheme(palette)]);
      assert.equal(classes.has('dark'), mode !== 'light');
    }
  }
});

test('palette swatches and shared workspace headers use the same accessible gradients', () => {
  const css = read('src/styles/workspace-mail.css');
  const luminance = hex => hex.match(/../g).map(c => parseInt(c,16)/255).map(c => c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4)
    .reduce((acc,c,i)=>acc + c * [.2126,.7152,.0722][i], 0);
  const gradients = COLOR_THEMES.map(palette => {
    const section = css.split('[data-header-palette="' + palette + '"] {')[1].split('}')[0];
    const endpoints = [...section.matchAll(/--workspace-header-(?:from|to): #([0-9a-f]{6})/g)].map(m=>m[1]);
    assert.equal(endpoints.length, 2);
    for (const hex of endpoints) assert.ok(1.05/(luminance(hex)+.05) >= 4.5, palette + ' white-text contrast');
    return endpoints.join('/');
  });
  assert.equal(new Set(gradients).size, 3);
  assert.ok(css.split('linear-gradient(115deg, var(--workspace-header-from), var(--workspace-header-to))').length >= 3);
});
