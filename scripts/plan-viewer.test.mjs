import test from 'node:test';
import assert from 'node:assert/strict';
import { planEntryKey, zoomAt, focusPlanEntry, hitPlanEntry, planDestination, planPreviewCrop } from '../src/lib/planViewer.js';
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

test('overlapping hit areas select the nearest window on the current level at every zoom', () => {
  const entries = [{pageNumber:10,number:1,geometry:{anchor:{u:.5,v:.5}}}, {pageNumber:11,number:1,geometry:{anchor:{u:.5,v:.5}}}, {pageNumber:11,number:2,geometry:{anchor:{u:.52,v:.5}}}];
  for (const zoom of [1,3,8]) {
    assert.equal(hitPlanEntry(entries,11,{x:0,y:0},{width:1000,height:700},.5,{zoom,x:0,y:0}).number,1);
    assert.equal(hitPlanEntry(entries,11,{x:10*zoom,y:0},{width:1000,height:700},.5,{zoom,x:0,y:0}).number,2);
  }
  assert.equal(hitPlanEntry(entries,11,{x:300,y:300},{width:1000,height:700},.5,{zoom:1,x:0,y:0}),null);
});
test('clicking a window run away from its pin still selects it', () => {
  const e={pageNumber:11,number:3,geometry:{points:[{u:.2,v:.3},{u:.4,v:.3}]}};
  assert.equal(hitPlanEntry([e],11,{x:-100,y:-70},{width:1000,height:700},.5,{zoom:1,x:0,y:0}),e);
});

test('all-page selection resolves the other level even when pin numbers repeat', () => {
  const entries=[{pageNumber:10,number:1,label:'MPR'},{pageNumber:11,number:1,label:'Imogen'}];
  const pages=[{pageNumber:10,width:1000,height:700},{pageNumber:11,width:700,height:1000}];
  assert.deepEqual(planDestination(entries,pages,'11:1'),{entry:entries[1],page:pages[1]});
  assert.deepEqual(planDestination(entries,pages,'10:1'),{entry:entries[0],page:pages[0]});
});
test('unmarked entries remain selectable without inventing geometry', () => {
  const entry={pageNumber:11,number:11,label:'Imogen B'};
  assert.equal(planDestination([entry],[{pageNumber:11}],'11:11').entry,entry);
  assert.equal(planDestination([entry],[],'11:11'),null);
});

test('quote preview fits both rows and the full width of each marked run', () => {
  const entries = [0.3, 0.46].flatMap(v => [0.32, 0.38, 0.44, 0.5].map(u => ({
    geometry: { points: [{ u, v }, { u: u + 0.06, v }], anchor: { u: u + 0.03, v } },
  })));
  const crop = planPreviewCrop(entries);
  assert.ok(crop.width < 0.5);
  assert.ok(crop.u < 0.32 && crop.u + crop.width > 0.56);
  assert.ok(crop.v < 0.3 && crop.v + crop.height > 0.46);
});

test('quote preview stays inside the page and handles plans with no marked runs', () => {
  assert.equal(planPreviewCrop([{}]), null);
  assert.deepEqual(planPreviewCrop([{ geometry: { anchor: { u: 0, v: 1 } } }]),
    { u: 0, v: 0.75, width: 0.25, height: 0.25 });
});
