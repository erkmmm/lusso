import test from 'node:test';
import assert from 'node:assert/strict';
import {hasReference,duplicateBills,projectAccounts,currencyTotals,invoiceOverdue,brisbaneDay,indexProjectInvoices} from '../src/lib/accountsAttention.js';
import {normaliseInvoice,xeroDate,readXeroInvoices} from '../supabase/functions/_shared/xeroAccounts.js';

const job={id:'job1',jobNumber:'LUS-12',status:'Installed'};
const quote={id:'q1',jobId:job.id,quoteNumber:'QT-12',status:'Accepted',grandTotal:1100,depositType:'Percentage',depositValue:50};
const invoice={id:'i1',type:'ACCREC',reference:'QT-12 | LUS-12',number:'INV-1',currency:'AUD',status:'AUTHORISED',total:1100,subtotal:1000,paid:550,due:550,dueDate:'2026-11-30'};
const bill={...invoice,id:'b1',type:'ACCPAY',contactId:'supplier1',number:'B-10',reference:'LUS-12',total:660,subtotal:600,paid:0,due:660};
const model=(overrides={})=>projectAccounts({job,quotes:[quote],orders:[],invoices:[invoice,bill],allJobs:[job],allQuotes:[quote],complete:true,quoteTotal:q=>q.grandTotal,...overrides});

test('whole references match punctuation but do not match longer job numbers',()=>{
 assert.equal(hasReference('QT-1 | LUS-12','LUS-12'),true);
 assert.equal(hasReference('LUS-123','LUS-12'),false);
 assert.equal(hasReference('XLUS-12','LUS-12'),false);
 assert.equal(hasReference('LUS-12',''),false);
 assert.equal(hasReference('A(1)','A(1)'),true);
});
test('payment amounts and referenced supplier costs use Xero figures',()=>{
 const a=model(); assert.equal(a.paid,550);assert.equal(a.due,550);assert.equal(a.costs,600);assert.equal(a.deposit,550);
 assert.equal(a.warnings[0].kind,'balance');
});
test('missing invoice warning cannot treat unavailable payment data as zero',()=>{
 const a=model({invoices:[]});assert.equal(a.paid,null);assert.equal(a.due,null);assert.equal(a.costs,null);assert.ok(a.warnings.some(w=>w.kind==='invoice'));
});
test('old paid-invoice history outside the report window does not become a missing-invoice alarm',()=>{
 const a=model({job:{...job,createdAt:'2020-01-01'},quotes:[{...quote,createdAt:'2020-01-01'}],invoices:[],since:'2025-07-01'});
 assert.ok(a.warnings.some(w=>w.kind==='coverage'));assert.ok(!a.warnings.some(w=>w.kind==='invoice'));
});
test('no linkage is inferred just from customer identity',()=>assert.equal(model({invoices:[{...invoice,reference:'',contactId:'same'}]}).customerInvoices.length,0));
test('direct Xero ID matches when reference was changed',()=>assert.equal(model({quotes:[{...quote,xeroInvoiceId:'i1'}],invoices:[{...invoice,reference:''}]}).customerInvoices.length,1));
test('partial invoicing after installation is flagged even if its deposit invoice is paid',()=>{
 const a=model({invoices:[{...invoice,total:550,paid:550,due:0,status:'PAID'}]});assert.ok(a.warnings.some(w=>w.label==='Check final invoicing'));
});
test('voided and deleted invoices never count toward payments',()=>{
 for(const status of ['VOIDED','DELETED'])assert.equal(model({invoices:[{...invoice,status}]}).paid,null);
});
test('draft invoices are visible and flagged but do not count as paid or issued',()=>{
 const a=model({invoices:[{...invoice,status:'DRAFT'}]});assert.equal(a.invoiced,null);assert.ok(a.warnings.some(w=>w.kind==='approval'));
});
test('deposit check uses fixed amount or percentage and avoids completed-job deposit warnings',()=>{
 let a=model({job:{...job,status:'Approved'},invoices:[{...invoice,paid:100}]});assert.ok(a.warnings.some(w=>w.kind==='deposit'));
 a=model({quotes:[{...quote,depositType:'Fixed Amount',depositValue:200}]});assert.equal(a.deposit,200);assert.ok(!a.warnings.some(w=>w.kind==='deposit'));
});
test('new draft amendment does not duplicate accepted quote revenue',()=>{
 const q={...quote,revisionInfo:{familyId:'family',revision:1}};
 const a=model({quotes:[q,{...q,id:'draft',status:'Draft',revisionInfo:{familyId:'family',revision:2}}]});assert.equal(a.total,1100);
});
test('a shared bill reference cannot be charged in full to two jobs',()=>{
 const other={id:'job2',jobNumber:'LUS-13'};
 assert.equal(model({allJobs:[job,other],invoices:[{...bill,reference:'LUS-12 / LUS-13'}]}).costs,null);
});
test('foreign currency is not summed into AUD project totals',()=>{
 const a=model({invoices:[{...invoice,currency:'USD'},bill]});assert.equal(a.paid,null);assert.equal(a.foreignCurrency,true);
 assert.deepEqual(currencyTotals([invoice,{...invoice,currency:'USD',due:10}]),{AUD:550,USD:10});
});
test('duplicate detection includes paid bills and distinguishes suppliers and currencies',()=>{
 const duplicate={...bill,id:'b2',number:' b 10 ',status:'PAID',due:0};
 assert.equal(duplicateBills([bill,duplicate]).length,1);
 assert.equal(duplicateBills([bill,{...duplicate,contactId:'other'}]).length,0);
 assert.equal(duplicateBills([bill,{...duplicate,currency:'USD'}]).length,0);
 assert.equal(duplicateBills([bill,{...duplicate,status:'VOIDED'}]).length,0);
 assert.equal(model({invoices:[bill,duplicate]}).costs,null);
});
test('unknown cost and incomplete coverage remain explicit',()=>{
 assert.equal(model({invoices:[{...bill,subtotal:null}]}).costs,null);
 assert.ok(model({complete:false}).warnings.some(w=>w.kind==='coverage'));
});
test('unknown balances make the currency total unavailable rather than understated',()=>{
 assert.deepEqual(currencyTotals([invoice,{...invoice,due:null}]),{AUD:null});
 assert.deepEqual(currencyTotals([{...invoice,currency:''}]),{'Unknown currency':null});
});
test('reference index keeps exact project boundaries and direct invoice links',()=>{
 const other={id:'job2',jobNumber:'LUS-123'};
 const index=indexProjectInvoices({jobs:[job,other],quotes:[{...quote,xeroInvoiceId:'direct'}],invoices:[invoice,{...invoice,id:'other',reference:'LUS-123'},{...invoice,id:'direct',reference:''}]});
 assert.deepEqual(index.get(job.id).map(i=>i.id),['i1','direct']);
 assert.deepEqual(index.get(other.id).map(i=>i.id),['other']);
});
test('overdue uses Brisbane calendar date and requires an issued balance',()=>{
 assert.equal(brisbaneDay(new Date('2026-12-02T15:00:00Z')),'2026-12-03');
 assert.equal(invoiceOverdue(invoice,'2026-12-03'),true);
 assert.equal(invoiceOverdue({...invoice,dueDate:'2026-12-03'},'2026-12-03'),false);
 assert.equal(invoiceOverdue({...invoice,status:'DRAFT'},'2026-12-03'),false);
});
test('normalisation preserves missing amounts and strips private or unnecessary fields',()=>{
 const raw={InvoiceID:'123',Type:'ACCPAY',Contact:{ContactID:'s1',Name:'Supplier',EmailAddress:'private'},Date:'/Date(1796256000000+0000)/',Total:0};
 const result=normaliseInvoice(raw);assert.equal(result.total,0);assert.equal(result.due,null);assert.ok(!JSON.stringify(result).includes('private'));
 assert.equal(xeroDate('invalid'),null);assert.equal(result.date,'2026-12-03');
});
test('reader paginates with only GET calls and marks capped results incomplete',async()=>{
 const calls=[];
 const fetcher=async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=>({Invoices:[{InvoiceID:String(calls.length),Type:'ACCREC'}]})};};
 const result=await readXeroInvoices({headers:{},since:'2025-07-01',pageSize:1,maxPages:2,fetcher});
 assert.equal(result.complete,false);assert.equal(result.invoices.length,2);assert.ok(calls.every(c=>c.options.method==='GET'));assert.equal(new URL(calls[1].url).searchParams.get('page'),'2');
});
test('empty final page is complete, upstream failures never become empty healthy results',async()=>{
 const result=await readXeroInvoices({headers:{},since:'2025-07-01',fetcher:async()=>({ok:true,json:async()=>({Invoices:[]})})});assert.equal(result.complete,true);
 await assert.rejects(readXeroInvoices({headers:{},since:'2025-07-01',fetcher:async()=>({ok:false,status:429,text:async()=>'secret'})}),/busy/);
 await assert.rejects(readXeroInvoices({headers:{},since:'2025-07-01',fetcher:async()=>({ok:true,json:async()=>({})})}),/unreadable/);
});
