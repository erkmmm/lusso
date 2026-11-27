import test from 'node:test';
import assert from 'node:assert/strict';
import { createScreenLoader, canWarmFieldScreens, screenDestination, screenLoadingCopy, LONG_SCREEN_WAIT_MS } from '../src/lib/screenLoading.js';

test('an open and a warm-up share one module request and reuse the loaded module', async () => {
  const screen = { default: () => null };
  let imports = 0;
  const load = createScreenLoader(async () => { imports++; return screen; });
  assert.equal(load(), load());
  assert.equal(await load(), screen);
  assert.equal(await load(), screen);
  assert.equal(imports, 1);
});

test('a failed warm-up is distinguishable and does not poison the later loader', async () => {
  const cause = new Error('network offline');
  let imports = 0;
  const screen = { default: () => null };
  const load = createScreenLoader(async () => { if (++imports === 1) throw cause; return screen; });
  await assert.rejects(load(), error => error.code === 'LUSSO_SCREEN_LOAD' && error.cause === cause);
  assert.equal(await load(), screen);
});

test('idle downloads do not run hidden, offline, with data saver or on 2G', () => {
  const state = { online: true, visibility: 'visible' };
  assert.equal(canWarmFieldScreens(state), true);
  assert.equal(canWarmFieldScreens({ ...state, online: false }), false);
  assert.equal(canWarmFieldScreens({ ...state, visibility: 'hidden' }), false);
  assert.equal(canWarmFieldScreens({ ...state, connection: { saveData: true } }), false);
  for (const effectiveType of ['slow-2g', '2g']) {
    assert.equal(canWarmFieldScreens({ ...state, connection: { effectiveType } }), false);
  }
});

test('loading destinations are human names, not URL details or IDs', () => {
  assert.equal(screenDestination('/'), 'Dashboard');
  assert.equal(screenDestination('/', 'Today'), 'Today');
  assert.equal(screenDestination('/jobs'), 'Projects');
  assert.equal(screenDestination('/jobs/new'), 'New project');
  assert.equal(screenDestination('/jobs/private-id'), 'Project');
  assert.equal(screenDestination('/quotes/private-id/preview'), 'Quote');
  assert.equal(screenDestination('/unrecognised'), 'Lusso');
  assert.equal(screenDestination('/constructor'), 'Lusso');
});

test('a normal wait only displays the destination, with a useful announcement', () => {
  assert.deepEqual(screenLoadingCopy({ destination:'Projects' }), {
    title:'Projects', detail:undefined, announcement:'Opening Projects',
  });
  assert.deepEqual(screenLoadingCopy({ destination:'Projects', slow:true }), {
    title:'Projects', detail:'Still opening Projects…', announcement:'Still opening Projects',
  });
  assert.equal(LONG_SCREEN_WAIT_MS, 5000);
  for (const status of ['Updating records…', 'Saving changes…']) {
    assert.deepEqual(screenLoadingCopy({ status, slow:true }), { title:status, announcement:status });
  }
});
