import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activityDate, buildActivityFeed, safePath } from '../src/lib/activityFeed.js';
const at = n => `2026-11-27T07:0${n}:00Z`;
const project = { id: 'j', customerId: 'c', jobNumber: 'LUS-7' };
const quote = { id: 'q2', jobId: 'j', customerId: 'c', quoteNumber: 'QT-777-R2', contactEmail: 'customer@example.test', sentAt: at(1), firstOpenedAt: at(3), lastViewedAt: at(6), viewCount: 4, status: 'Declined', statusChangedAt: at(4), declineReason: 'Went with another option', revisionInfo: { revision: 2, reference: 'QT-777' } };
test('merges four sources in date order, retains one quote-open and preserves the exact version', () => {
  const data = buildActivityFeed({
    jobs: [project], customers: [{ id: 'c', name: 'Customer C' }], quotes: [quote],
    activity: [{ id: 'a', jobId: 'j', type: 'quote_sent', message: 'Quote QT-777-R2 sent to someone', user: 'Jett', createdAt: at(1) }],
    messages: [{ id: 'm', direction: 'inbound', channel: 'sms', job_id: 'j', created_at: at(2) }],
    leads: [{ id: 1, name: 'Lead L', status: 'new', created_at: at(5) }],
    notifications: [
      { id: 'n1', type: 'comm_inbound', dedupe_key: 'comm:m', created_at: at(2) },
      { id: 'n2', type: 'web_enquiry', dedupe_key: 'web_enquiry:1', created_at: at(5) },
      { id: 'n3', type: 'quote_first_opened', link: '/quotes/q2', created_at: at(3) },
      { id: 'n4', type: 'quote_viewed', link: '/quotes/q2', created_at: at(6) },
      { id: 'n5', type: 'system', title: 'System status', created_at: at(0) },
    ],
  });
  assert.deepEqual(data.map(x => x.kind), ['web_enquiry','quote_declined','quote_first_opened','comm_inbound','quote_sent','system']);
  assert.equal(data[0].href, '/inbox?lead=1');
  assert.equal(data[1].body, 'Went with another option');
  assert.equal(data[1].href, '/jobs/j?section=quote&mode=review&quote=q2');
  assert.match(data[2].details, /^4 recorded opens/);
  assert.equal(data[3].href, '/inbox?message=m');
  assert.equal(data[4].actor, 'Jett');
});
test('does not expose deleted objects, test quotes or external paths', () => {
  assert.equal(safePath('//outside.test'), '/today');
  assert.equal(safePath('/\\outside.test'), '/today');
  assert.equal(buildActivityFeed({quotes:[{ ...quote, title: 'TEST q' }],leads:[{id:4,deleted_at:at(1),created_at:at(0)}]}).length,0);
});
test('Web lead ceases to require action once its workflow changes, regardless of read status', () => {
  const [x] = buildActivityFeed({leads:[{id:4,status:'converted',created_at:at(0)}]});
  assert.equal(x.required,false);
});
test('delivery notices retain an exact message link', () => {
  const rows = buildActivityFeed({messages:[{id:'out',direction:'outbound',channel:'email',created_at:at(1)}],
    notifications:[{id:'d',type:'comms_undelivered',link:'/jobs/j',dedupe_key:'comms_undelivered:out:bounced',created_at:at(2)}]});
  assert.equal(rows[0].href, '/inbox?message=out');
  assert.equal(rows[0].required,true);
});
test('timezone day headings follow Brisbane, not the browser day', () => {
  assert.equal(activityDate('2026-11-27T14:01:00Z',Date.parse('2026-11-27T14:02:00Z')),'Today');
  assert.equal(activityDate('2026-11-27T13:59:00Z',Date.parse('2026-11-27T14:02:00Z')),'Yesterday');
});
test('only correlated Quote status updates and routine scale logs are marked quiet', () => {
  const activity = [
    {id:'a',type:'status_change',jobId:'j',message:'Status changed to Quoted',createdAt:at(1)},
    {id:'b',type:'status_change',jobId:'j',message:'Status changed to Quoted',createdAt:at(5)},
    {id:'c',type:'status_change',jobId:'j',message:'Status changed to Ordered',createdAt:at(6)},
    {id:'d',type:'plan_update',jobId:'j',message:'Plan scale set to 1:100',createdAt:at(7)},
  ];
  const rows = buildActivityFeed({ quotes:[quote],jobs:[project],activity });
  assert.deepEqual(rows.filter(x=>x.routine).map(x=>x.id),['job:d','job:a']);
  assert.ok(rows.some(x=>x.kind==='quote_sent'));
});
