import test from 'node:test';import assert from 'node:assert/strict';
import {buildLeadSourceValue} from '../src/lib/leadSourceValue.js';
const lead=(id,at='2026-11-01')=>({id,name:'Sample Client',email:'sample@example.test',phone:'0412345678',created_at:at,status:'converted',source:'website',meta:{landing_page:'/curtains.html',first_referrer:'https://chatgpt.com/'},page_url:'https://lusso.com.au/contact.html'});
const customer={id:'c',name:'Sample Client',email:'sample@example.test',phone:'0412345678'};
const job=(id,at='2026-11-02')=>({id,customerId:'c',createdAt:at,status:'Quoted'});
const quote=(id,jobId,status,value,extra={})=>({id,jobId,customerId:'c',status,grandTotal:value,createdAt:'2026-11-03',sentAt:status==='Draft'?null:'2026-11-04',...extra});
const run=extra=>buildLeadSourceValue({leads:[lead('l')],customers:[customer],jobs:[job('j')],quotes:[],...extra});
test('source and page values count quote families once; a draft amendment does not replace accepted work',()=>{
 const r=run({quotes:[quote('q','j','Sent',900,{revisionInfo:{familyId:'q',revision:1}}),quote('r2','j','Accepted',1100,{revisionInfo:{familyId:'q',revision:2}}),quote('r3','j','Draft',1500,{revisionInfo:{familyId:'q',revision:3}})]});
 assert.equal(r.acceptedValue,1100);assert.equal(r.quotedValue,1100);assert.equal(r.won,1);assert.equal(r.sources[0].label,'ChatGPT');assert.equal(r.entryPages[0].acceptedValue,1100);assert.equal(r.formPages[0].acceptedValue,1100);
});
test('converted is not won; draft-only quotes and lost, deleted and historical projects add no value',()=>{
 const r=run({jobs:[job('j'),job('old','2026-10-01'),{...job('lost'),status:'Lost'},{...job('gone'),deletedAt:'2026-11-03'}],quotes:[quote('q','j','Draft',500),quote('old','old','Accepted',1000),quote('lost','lost','Accepted',2000),quote('gone','gone','Accepted',3000)]});
 assert.equal(r.acceptedValue,0);assert.equal(r.quotedValue,0);assert.equal(r.won,0);assert.equal(r.sources[0].converted,1);
});
test('multiple customers or later projects remain unmatched without an explicit link',()=>{
 assert.equal(run({customers:[customer,{...customer,id:'duplicate'}]}).matched,0);
 assert.equal(run({jobs:[job('j'),job('another')],quotes:[quote('q','j','Accepted',1000)]}).acceptedValue,0);
 const r=run({jobs:[job('j'),job('another')],quotes:[quote('q','j','Accepted',1000)],messages:[{enquiry_id:'l',customer_id:'c',job_id:'j'}]});assert.equal(r.acceptedValue,1000);assert.deepEqual(r.leads[0].projects.map(j=>j.id),['j']);
});
test('later enquiries cannot double-credit a project, and filtering does not steal another period’s attribution',()=>{
 const r=run({leads:[lead('old','2026-10-01'),lead('new','2026-11-01')],quotes:[quote('q','j','Accepted',750)],since:Date.parse('2026-11-01')});assert.equal(r.total,1);assert.equal(r.acceptedValue,750);
 const earlier=run({leads:[lead('old','2026-10-01'),lead('new','2026-11-01')],quotes:[quote('q','j','Accepted',750)],until:Date.parse('2026-10-31')});assert.equal(earlier.acceptedValue,0);
});
test('accepted values use the supplied saved-selection calculator, not stale forecast totals',()=>{
 const r=run({quotes:[quote('q','j','Accepted',9999)],quoteAmount:()=>1250.5});assert.equal(r.acceptedValue,1250.5);
});
test('conflicting explicit project links never pick a source arbitrarily',()=>{
 const r=run({leads:[lead('one'),lead('two')],messages:[{enquiry_id:'one',customer_id:'c',job_id:'j'},{enquiry_id:'two',customer_id:'c',job_id:'j'}],quotes:[quote('q','j','Accepted',1000)]});assert.equal(r.acceptedValue,0);
});
test('report data paginates beyond the old reporting cap and refuses partial results on error',async()=>{
 const {loadLeadSourceRows}=await import('../src/lib/leadSourceReportData.js');
 const enquiries=Array.from({length:2401},(_,i)=>({id:String(i)}));const offsets=[];
 const client={from:table=>{const q={select:()=>q,is:()=>q,not:()=>q,order:()=>q,range:async(from,to)=>{offsets.push([table,from]);return {data:table==='web_enquiries'?enquiries.slice(from,to+1):[]};}};return q;}};
 assert.equal((await loadLeadSourceRows(client)).leads.length,2401);assert.ok(offsets.some(([t,i])=>t==='web_enquiries'&&i===2400));
 const broken={from:()=>{const q={select:()=>q,is:()=>q,not:()=>q,order:()=>q,range:async()=>({error:new Error('denied')})};return q;}};await assert.rejects(loadLeadSourceRows(broken),/denied/);
});
