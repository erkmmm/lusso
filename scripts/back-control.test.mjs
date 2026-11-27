import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inboxBackScope, shellBackVisibility } from '../src/lib/backControl.js';
test('Inbox thread and lead-source views choose one Back on the phone', () => {
  const claim = inboxBackScope('thread', true);
  assert.equal(claim, 'phone');
  assert.deepEqual(shellBackVisibility(false, [claim]), { desktop: true, tablet: true, phone: false });
});
test('Inbox list and unavailable details keep the ordinary Back', () => {
  assert.equal(inboxBackScope('list', true), null);
  assert.equal(inboxBackScope('thread', false), null);
  assert.deepEqual(shellBackVisibility(false, []), { desktop: true, tablet: true, phone: true });
});
test('contextual Back overrides shell at every width; dashboard has no shell Back', () => {
  assert.deepEqual(shellBackVisibility(false, ['phone','all']), { desktop: false, tablet: false, phone: false });
  assert.deepEqual(shellBackVisibility(true, []), { desktop: false, tablet: false, phone: false });
});
