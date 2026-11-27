import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isActivityUnread, pinTargets, splitPinned } from '../src/lib/activityPreferences.js';
test('mark all covers filtered and unloaded historical activity but not later events', () => {
  const at = '2026-11-27T07:20:00.000Z';
  const cutoff = Date.parse(at);
  const seen = new Set(['clicked']);
  assert.equal(isActivityUnread({ id:'older-page', at:'2026-10-26T12:00:00Z' }, seen, cutoff), false);
  assert.equal(isActivityUnread({ id:'now', at }, seen, cutoff), false);
  assert.equal(isActivityUnread({ id:'new', at:'2026-11-27T07:20:01Z' }, seen, cutoff), true);
  assert.equal(isActivityUnread({ id:'clicked', at:'2026-11-27T07:20:01Z' }, seen, cutoff), false);
});
test('pinned rows are moved outside the main chronological timeline without copies', () => {
  const rows = [{ id:'new' }, { id:'older' }, { id:'oldest' }];
  assert.deepEqual(splitPinned(rows,['oldest','missing','new']), { pinned:[rows[2],rows[0]],timeline:[rows[1]] });
  assert.deepEqual(splitPinned(rows,[]),{pinned:[],timeline:rows});
});
test('pins re-fetch older remote rows by their original id without accepting arbitrary targets', () => {
  assert.deepEqual(pinTargets(['message:m1','lead:l1','notification:n1','quote_sent:q1','job:j1','constructor:x','lead:a,b']),
    { messages:['m1'],leads:['l1'],notifications:['n1'] });
});

import { activitySubfilters, activitySubtype } from '../src/lib/activityPreferences.js';
test('subfilters distinguish quote lifecycle, delivery failures, lead status and job steps', () => {
  assert.deepEqual(activitySubfilters.Quotes.map(x => x[0]), ['sent','opened','accepted','declined','follow-up']);
  assert.equal(activitySubtype({category:'Quotes',kind:'quote_first_opened'}), 'opened');
  assert.equal(activitySubtype({category:'Quotes',kind:'quote_accepted'}), 'accepted');
  assert.equal(activitySubtype({category:'Quotes',kind:'quote_resent'}), 'follow-up');
  assert.equal(activitySubtype({category:'Inbox',kind:'comm_inbound',channel:'sms'}), 'received');
  assert.equal(activitySubtype({category:'Inbox',kind:'comm_outbound',channel:'call'}), 'calls-notes');
  assert.equal(activitySubtype({category:'Inbox',kind:'comms_undelivered'}), 'issues');
  assert.equal(activitySubtype({category:'Leads',kind:'web_enquiry',leadStatus:'converted'}), 'converted');
  assert.equal(activitySubtype({category:'Jobs',kind:'install_request_sent'}), 'installations');
});
