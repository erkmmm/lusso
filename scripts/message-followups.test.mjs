import test from 'node:test';
import assert from 'node:assert/strict';
import {buildMessageFollowups as run,elapsedBusinessDays,followupDraft} from '../src/lib/messageFollowups.js';
const now=Date.parse('2026-12-01T03:00:00Z');
const m={id:'out',customer_id:'c',customers:{name:'Stacey Scott'},channel:'email',direction:'outbound',to_address:'stacey@example.com',created_at:'2026-11-27T03:00:00Z',created_by:'staff',status:'sent',body:'Can you send rough width and height?'};
const incoming={...m,id:'in',customer_id:null,customers:null,direction:'inbound',from_address:m.to_address,to_address:'sales@lusso.com.au',created_at:'2026-11-30T03:00:00Z',status:'received',body:'The window is 1500 mm wide. Can you quote?'};
test('waits two Brisbane weekdays and drafts the open request',()=>{
  assert.equal(elapsedBusinessDays(Date.parse(m.created_at),Date.parse('2026-11-30T03:00Z')),1);
  assert.deepEqual(run({rows:[m],now:Date.parse('2026-11-30T03:00Z')}),[]);
  const [x]=run({rows:[m],now});
  assert.equal(x.kind,'waiting');
  assert.match(followupDraft(x,'Jett'),/width and height.*provisional quote/);
});
test('new reply on the same address clears waiting and presents a reply; an acknowledgement clears both',()=>{
  assert.deepEqual(run({rows:[m,incoming],now}).map(x=>[x.id,x.kind]),[['in','reply']]);
  assert.deepEqual(run({rows:[m,{...incoming,body:'Thanks!'}],now}),[]);
});
test('does not chase a courtesy reply or a test; drafts an installation timing reply without promising a date',()=>{
  for(const body of ['Hi Jett, That’s great, thanks for clarifying & adjusting the quote.', 'Thanks Jett, I have forwarded the quote onto our builder.', 'Sms photo test.']){
    assert.deepEqual(run({rows:[m,{...incoming,body}],now}),[]);
  }
  const [timing]=run({rows:[m,{...incoming,body:'Thanks Jett. How long will it take for installation?'}],now});
  assert.match(followupDraft(timing,'Jett'),/check the lead time.*installation/i);
});
test('snoozes and dismisses only the matching message; newer inbound can resurface',()=>{
  assert.deepEqual(run({rows:[m],now,overrides:{out:'done'}}),[]);
  assert.deepEqual(run({rows:[m],now,overrides:{out:now+1}}),[]);
  assert.equal(run({rows:[m,incoming],now,overrides:{out:'done'}})[0].id,'in');
});
test('ignores automated outreach, failed sends, duplicate nudges and status-only acknowledgements',()=>{
  for(const patch of [{created_by:null},{status:'failed'},{body:'Just checking if you have measurements?'},{body:'Thanks for that.'}]){
    assert.deepEqual(run({rows:[{...m,...patch}],now}),[]);
  }
});
test('quote follow-up varies by status and never chases an accepted quote',()=>{
  const row={...m,subject:'Your quote from Lusso – QT-55',created_by:null,body:'Quote QT-55 emailed.'};
  const quote={customerId:'c',quoteNumber:'QT-55',status:'Sent'};
  assert.match(followupDraft(run({rows:[row],now,quotes:[quote]})[0],'Jett','https://example.test/q'),/junk.*https:\/\/example.test\/q/);
  assert.match(followupDraft(run({rows:[row],now,quotes:[{...quote,status:'Viewed'}]})[0],'Jett'),/questions/);
  assert.deepEqual(run({rows:[row],now,quotes:[{...quote,status:'Accepted'}]}),[]);
});

