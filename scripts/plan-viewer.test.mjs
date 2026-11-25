import test from 'node:test';
import assert from 'node:assert/strict';
import { planEntryKey, zoomAt, focusPlanEntry } from '../src/lib/planViewer.js';
test('same pin number on different levels resolves to the correct entry', () => {
  const entries = [{ pageNumber: 10, number: 1, label: 'MPR' }, { pageNumber: 11, number: 1, label: 'Imogen' }];
  const active = planEntryKey(entries[1]);
  assert.equal(entries.find(e => planEntryKey(e) === active).label, 'Imogen');
  assert.notEqual(planEntryKey(entries[0]), active);
});
test('zoom keeps the plan point under the cursor stationary, including zoom limits', () => {
  const start = { zoom: 2, x: -60, y: 30 }, point = { x: 240, y: -100 };
  for (const requested of [0.1, 3, 12]) {
    const next = zoomAt(start, requested, point);
    assert.ok(next.zoom >= 1 && next.zoom <= 8);
    assert.equal((point.x - start.x) / start.zoom, (point.x - next.x) / next.zoom);
    assert.equal((point.y - start.y) / start.zoom, (point.y - next.y) / next.zoom);
  }
});
test('find a blind centres its real page coordinate without exposing dimensions', () => {
  const entry = { geometry: { anchor: { u: 0.8, v: 0.2 } } }, size = { width: 2600, height: 1839 }, fit = 0.4;
  const v = focusPlanEntry(entry, size, fit);
  assert.ok(Math.abs((0.8 - 0.5) * size.width * fit * v.zoom + v.x) < 1e-8);
  assert.ok(Math.abs((0.2 - 0.5) * size.height * fit * v.zoom + v.y) < 1e-8);
});
test('phone find-a-blind zooms closer than desktop while respecting maximum zoom', () => {
  const e = { geometry: { anchor: { u: 0.8, v: 0.2 }, points: [{u:0.79,v:0.2},{u:0.81,v:0.2}] } };
  const size = { width: 2600, height: 1839 };
  const phone = focusPlanEntry(e, size, 0.14), desktop = focusPlanEntry(e, size, 0.7);
  assert.equal(phone.zoom, 8);
  assert.ok(phone.zoom > desktop.zoom);
});
