import test from 'node:test';
import assert from 'node:assert/strict';
import {projectBrief} from '../src/lib/projectBrief.js';

const job={id:'job-a',customerId:'cust-a',status:'Approved'};
const quote={id:'quote-a',jobId:job.id,customerId:job.customerId,quoteNumber:'QT-12',status:'Accepted',
  createdAt:'2026-11-09T00:00:00Z',sentAt:'2026-11-10T00:00:00Z',firstOpenedAt:'2026-11-11T00:00:00Z',
  acceptedAt:'2026-11-12T00:00:00Z',depositValue:50,
  lineItems:[{id:'r',quantity:2,measureSheetLineItemId:'line-a'},{id:'opt',type:'Optional',quantity:1}],selectedLineItemIds:[]};
const sheet={id:'sheet-a',lineItems:[{id:'line-a',measureSource:'plan',widthMm:1000,dropMm:1800}]};
const now=Date.parse('2026-11-14T14:30:00Z');
const brief=(input={})=>projectBrief({job,quotes:[quote],sheets:[sheet],now,...input});

test('accepted order checks target only the relevant measure sheet and avoid claiming a deposit is unpaid',()=>{
  const result=brief({orderCheck:lines=>lines});
  assert.equal(result.next.label,'Review site check');
  assert.equal(result.next.target.sheet,'sheet-a');
  assert.equal(result.attention[0].label,'Site check needed');
  assert.match(result.attention.find(r=>r.label.startsWith('Deposit')).detail,/recorded elsewhere/);
  assert.match(result.next.detail,/2 approved items/);
});
test('an accepted quote with missing optional selections is not treated as order-ready',()=>{
  const result=brief({quotes:[{...quote,selectedLineItemIds:null}]});
  assert.equal(result.next.target.quote,quote.id);
  assert.equal(result.next.label,'Review accepted choices');
});
test('records activate their own exact next steps and a downloaded order is not treated as a supplier confirmation',()=>{
  assert.equal(brief({orders:[{id:'order-a',status:'draft'}]}).next.target.order,'order-a');
  const issued={id:'order-a',status:'downloaded',updatedAt:'2026-11-13T00:00:00Z'};
  const ordered=brief({job:{...job,status:'Ordered'},orders:[issued]});
  assert.equal(ordered.next.target.order,issued.id);
  assert.equal(ordered.recent[0].label,'Order PDF downloaded');
  assert.equal(brief({job:{...job,status:'Received'}}).next.target.delivery,'install');
  assert.equal(brief({job:{...job,status:'Completed'}}).next.target,undefined);
});
test('quote, incoming message and order history are chronological and link to their own records',()=>{
  const result=brief({messages:[
    {id:'m1',job_id:job.id,customer_id:job.customerId,direction:'inbound',created_at:'2026-11-13T00:00:00Z'},
    {id:'m2',job_id:'other',direction:'inbound',created_at:'2026-11-14T00:00:00Z'},
  ]});
  assert.equal(result.recent[0].href,'/inbox?message=m1');
  assert.equal(result.recent[1].target.quote,quote.id);
  assert.equal(result.recent[1].label,'Quote accepted');
});
test('uses Brisbane day for overdue tasks and does not propose new work for closed projects',()=>{
  assert.equal(brief({tasks:[{dueDate:'2026-11-14',title:'Call customer'}]}).attention.some(r=>r.label==='1 overdue to-do'),true);
  assert.equal(brief({job:{...job,status:'Lost'},tasks:[{dueDate:'2026-11-14'}]}).attention.length,0);
});
test('a sent quote opens the project conversation and an empty project opens a new measure sheet',()=>{
  const sent={...quote,status:'Sent',acceptedAt:null,firstOpenedAt:null};
  assert.equal(brief({job:{...job,status:'Quoted'},quotes:[sent]}).next.target.panel,'comms');
  assert.equal(brief({job:{...job,status:'New Enquiry'},quotes:[],sheets:[]}).next.target.sheet,'new');
});
