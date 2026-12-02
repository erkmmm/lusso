import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { canFollowUpQuote, quoteFollowUpStage, quoteFollowUpMessage, quoteFollowUpVisits } from '../src/lib/quoteFollowUp.js';
const now = Date.parse('2026-12-03T02:00:00Z');
const q = {id:'q',status:'Sent',sentAt:'2026-12-01T00:00:00Z',expiryDate:'2027-01-03T00:00:00Z',title:'lounge curtains',customerId:'c'};
test('selects engagement messages, with expiry ahead of viewing and stale activity ahead of repeat visits', () => {
 assert.equal(quoteFollowUpStage(q,{now}),'unopened');
 const viewed={...q,status:'Viewed',firstOpenedAt:'2026-12-02T00:00:00Z',lastViewedAt:'2026-12-02T00:00:00Z'};
 assert.equal(quoteFollowUpStage(viewed,{now,visits:1}),'viewedOnce');
 assert.equal(quoteFollowUpStage(viewed,{now,visits:2}),'viewedMultiple');
 assert.equal(quoteFollowUpStage({...viewed,lastViewedAt:'2026-11-20T00:00:00Z'},{now,visits:5}),'quiet');
 assert.equal(quoteFollowUpStage({...viewed,expiryDate:'2026-12-08T00:00:00Z'},{now,visits:5}),'expiring');
 assert.equal(quoteFollowUpStage({...q,expiryDate:'2026-12-02T00:00:00Z'},{now}),'expired');
 assert.equal(quoteFollowUpStage({...q,status:'Expired'},{now}),'expired');
 assert.equal(quoteFollowUpStage({...q,source:'Quotient Import'},{now}),'unknown');
 for(const status of ['Draft','Accepted','Declined','Completed'])assert.equal(canFollowUpQuote({...q,status}),false);
 assert.equal(canFollowUpQuote({...q,acceptedAt:'2026-12-02'}),false);
 assert.equal(canFollowUpQuote({...q,deletedAt:'2026-12-02'}),false);
});
test('refreshes and heartbeats do not become separate visits',()=>{
 const event=(time,event_type='quote_viewed')=>({created_at:`2026-12-02T${time}:00Z`,event_type});
 assert.equal(quoteFollowUpVisits([event('10:00','quote_first_opened'),event('10:01'),event('10:02'),event('11:00','quote_live_heartbeat')]),1);
 assert.equal(quoteFollowUpVisits([event('12:00'),event('10:00','quote_first_opened'),event('10:01')]),2);
});
test('custom templates interpolate without adding a second greeting or leaking activity',()=>{
 const result=quoteFollowUpMessage(q,{quoteFollowUpUnopened:'Questions about {project}?'},{now});
 assert.equal(result.body,'Questions about lounge curtains?');
 assert.equal(quoteFollowUpMessage(q,{quoteFollowUpUnopened:''},{now}).body,'');
 assert.match(quoteFollowUpMessage({...q,status:'Expired'},{},{now}).body,/refresh/);
 assert.doesNotMatch(quoteFollowUpMessage({...q,status:'Expired'},{},{now}).body,/still valid/);
});
test('delivery sends the exact edited body once, checks current lifecycle and recipients, and preserves state on failure',async()=>{
 let current={...q},mailError=false,release;
 const calls=[],records=[];
 const customer={id:'c',email:'alex@example.test'};
 const context=vm.createContext({console,fetch:()=>{throw Error('No network');}});
 const source=readFileSync(new URL('../src/lib/quoteDelivery.js',import.meta.url),'utf8');
 const mod=new vm.SourceTextModule(source,{context});
 const deps={
  './lussoGptQuote':{gptPricingBlock:()=>''}, './projectWorkspace':{isTestQuote:()=>false},
  './quoteFollowUp':{canFollowUpQuote,quoteFollowUpStage}, './customerEmails':{customerQuoteCc:()=>[]},
  '../store/db':{fromDb:x=>x,syncNow:async()=>({errors:[]})},
  '../store/data':{getQuote:()=>q,getCustomer:()=>customer,sendQuote:()=>{},recordQuoteContact:()=>{},getMessagePresets:()=>({}),addActivity:()=>{},recordQuoteFollowUp:()=>records.push('recorded'),addQuoteActivity:()=>{},isQuoteLive:()=>true,publicQuoteUrl:()=>''},
  './supabase':{supabase:{from:()=>({select:()=>({eq:()=>({single:async()=>({data:current})})})})}},
  './email':{sendQuoteEmail:async(...args)=>{calls.push(args);if(release)await new Promise(resolve=>{release=resolve;});if(mailError)throw Error('Provider failed');return {id:'synthetic'};}},
  './quoteSms':Object.fromEntries(['effectiveQuoteSmsTemplate','quoteSmsEndpoint','quoteSmsMobile','submitQuoteSms'].map(x=>[x,()=>{}])),
 };
 await mod.link(name=>{const exports=deps[name];return new vm.SyntheticModule(Object.keys(exports),function(){for(const [k,v] of Object.entries(exports))this.setExport(k,v);},{context});});
 await mod.evaluate();
 const send=mod.namespace.deliverQuoteFollowUp;
 const options={emailIntro:'My edited wording',delivery:{email:customer.email,cc:[],stage:'unopened'}};
 await send('q',options);assert.equal(calls[0][2],'My edited wording');assert.equal(records.length,1);
 current={...q,status:'Accepted'};await assert.rejects(send('q',options),/no longer/);assert.equal(calls.length,1);
 current={...q};await assert.rejects(send('q',{...options,delivery:{...options.delivery,email:'changed'}}),/recipients changed/);
 await assert.rejects(send('q',{}),/Review/);
 mailError=true;await assert.rejects(send('q',options),/Provider failed/);assert.equal(records.length,1);
 mailError=false;release=true;const pending=send('q',options);await new Promise(resolve=>setImmediate(resolve));await assert.rejects(send('q',options),/already being sent/);release();await pending;
});
