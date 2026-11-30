import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {quoteRevisionOverrides} from '../src/lib/projectWorkspace.js';
import {quoteEditSnapshot} from '../src/lib/quoteEditMerge.js';
const source=readFileSync(new URL('../src/pages/QuoteBuilder.jsx',import.meta.url),'utf8');
function handler(name,next,context){
 const start=source.indexOf(`  const ${name} = `);
 const end=source.indexOf(next,start);
 const declaration=source.slice(start,end).trim();
 return vm.runInNewContext(`${declaration}\n${name}`,context);
}
function fixture({existing=false,fail=false}={}){
 const events=[],quotes=new Map(),form={id:existing?'saved':'temporary',title:'Updated quote',status:'Draft',lineItems:[{id:'line',price:3000}],salesperson:'Staff'};
 if(existing)quotes.set(form.id,{...form,title:'Old quote'});
 const context={saveInFlight:{current:null},savedIdentity:{current:null},setErrors:()=>{},form,user:{email:"staff@lusso.com.au"},isEdit:existing,validate:()=>true,setSaving:v=>events.push(['saving',v]),
  getQuote:id=>quotes.get(id),workspaceDraft:{prepareSave:(current,edited)=>({...current,...edited}),markSaved:q=>events.push(['confirmed',q.id])},
  describeLine:()=> 'Blind',productTypes:[],wording:{},
  saveQuote:q=>{quotes.set(q.id,q);events.push(['save',q.id]);},addQuoteActivity:()=>{},
  createQuote:q=>{const saved={...q,id:'created',quoteNumber:'QT-TEST',motorisationPresets:{remote:42}};quotes.set(saved.id,saved);events.push(['create']);return saved;},
  setForm:q=>Object.assign(form,q),setSavedForm:()=>{},
  syncNow:async entries=>{events.push(['sync',entries[0].record.id]);return {errors:fail?['offline']:[]};},
  deliverQuote:async q=>{events.push(['send',q.id]);return {quote:q};},sendResultRef:{},SendFailed:class extends Error{},console:{error:()=>{}},
  isTestQuote:()=>false,showToast:(...args)=>events.push(['toast',...args]),
  MOTORISATION_PENDING:'pending',maxMotorisationAccessories:()=>[],resolveAccessoryPresets:()=>({}),pricedItems:[],
  setSendPreview:q=>events.push(['preview',q]),
 };
 context.doSave=handler('doSave','\n  // isDraft:',context);
 return {events,context,quotes,preview:handler('openSendPreview','\n  const contentRows',context)};
}
test('Preview saves and confirms the online write before showing saved prices',async()=>{
 const f=fixture({existing:true});await f.preview();
 assert.deepEqual(f.events.filter(e=>['save','sync','preview','send'].includes(e[0])).map(e=>e[0]),['save','sync','preview']);
 const preview=f.events.find(e=>e[0]==='preview')[1].quote;assert.equal(preview.contactEmail,'staff@lusso.com.au');assert.equal(preview.title,'Updated quote');assert.equal(preview.lineItems[0].price,3000);
});
test('closing/reopening preview and sending a newly created quote reuse one draft',async()=>{
 const f=fixture();await f.preview();await f.preview();await f.context.doSave(true);
 assert.equal(f.events.filter(e=>e[0]==='create').length,1);assert.equal(f.quotes.size,1);
 assert.equal(f.events.find(e=>e[0]==='preview')[1].quote.motorisationPresets.remote,42);
 assert.deepEqual(f.events.filter(e=>e[0]==='send'),[['send','created']]);
});
test('failed online save keeps a local draft and blocks both preview and delivery',async()=>{
 const f=fixture({fail:true});await f.preview();assert.equal(await f.context.doSave(true),null);
 assert.equal(f.quotes.size,1);assert.ok(f.events.some(e=>e[0]==='toast'&&e[1]==='error'));
 assert.ok(!f.events.some(e=>['confirmed','preview','send'].includes(e[0])));
});
test('invalid quote cannot be saved, previewed or sent',async()=>{
 const f=fixture();f.context.validate=()=>false;await f.preview();
 assert.ok(!f.events.some(e=>['create','sync','preview','send'].includes(e[0])));
});

test('preview and sending use the server-confirmed number instead of a provisional device number',async()=>{
 const f=fixture();f.context.syncNow=async entries=>{
  const id=entries.at(-1).record.id, q=f.quotes.get(id);
  f.quotes.set(id,{...q,quoteNumber:'QT-10001',revisionInfo:{familyId:id,reference:'QT-10001',revision:1}});
  return {errors:[]};
 };
 await f.preview();assert.equal(f.events.find(e=>e[0]==='preview')[1].quote.quoteNumber,'QT-10001');
 f.context.deliverQuote=async q=>{assert.equal(q.quoteNumber,'QT-10001');assert.equal(q.revisionInfo.reference,'QT-10001');return {quote:q};};
 await f.context.doSave(true);
});

test('rapid repeated preview clicks share one create and one cloud save',async()=>{
 const f=fixture();await Promise.all([f.preview(),f.preview(),f.preview()]);
 assert.equal(f.events.filter(e=>e[0]==='create').length,1);
 assert.equal(f.events.filter(e=>e[0]==='sync').length,1);assert.equal(f.quotes.size,1);
});
test('a missing edited record cannot silently become a new quote',async()=>{
 const f=fixture({existing:true});f.quotes.clear();await f.preview();
 assert.equal(f.quotes.size,0);assert.ok(!f.events.some(e=>e[0]==='create'));
});

test('saved identity is reused even before the form rerenders',async()=>{
 const f=fixture();f.context.setForm=()=>{};await f.preview();await f.preview();
 assert.equal(f.context.form.id,'temporary');assert.equal(f.events.filter(e=>e[0]==='create').length,1);
 assert.deepEqual([...f.quotes.keys()],['created']);
});

test('edits from an accepted editor are saved only to a new working revision',async()=>{
 const f=fixture({existing:true});const accepted={...f.quotes.get('saved'),quoteNumber:'QT-1000',status:'Accepted',acceptedAt:'2026-11-11',publicToken:'original-token'};
 f.quotes.set('saved',accepted);f.context.form.status='Accepted';
 const before=JSON.stringify(accepted);let next=0;
 Object.assign(f.context,{quoteRevisionOverrides,quoteEditSnapshot,uuidv4:()=>`new-line-${++next}`,prepareQuoteRevision:async(id,overrides)=>{
  assert.equal(id,'saved');const working={...accepted,...overrides,id:'working',status:'Draft',sentAt:null,acceptedAt:null,publicToken:'new-token',planSnapshot:null};f.quotes.set(working.id,working);return working;
 }});
 const result=await f.context.doSave(false);assert.equal(result.id,'working');assert.equal(result.title,'Updated quote');assert.equal(result.status,'Draft');assert.equal(result.publicToken,'new-token');assert.equal(JSON.stringify(f.quotes.get('saved')),before);assert.ok(!f.events.some(e=>e[0]==='send'));
});

test('editor Send saves the draft and opens confirmation without sending',async()=>{
 const f=fixture({existing:true});await f.preview(true);
 const state=f.events.find(e=>e[0]==='preview')[1];assert.equal(state.openDelivery,true);assert.equal(state.quote.status,'Draft');
 assert.ok(!f.events.some(e=>e[0]==='send'));
 const ordinary=fixture();await ordinary.preview();
 assert.equal(ordinary.events.find(e=>e[0]==='preview')[1].openDelivery,false);
});

test('the editor cannot start confirmation for a test or already-sent record',async()=>{
 const trial=fixture({existing:true});
 trial.context.isTestQuote=()=>true;
 await trial.preview(true);
 assert.ok(!trial.events.some(e=>['preview','send'].includes(e[0])));
 const stale=fixture({existing:true});
 stale.context.form.sentAt='previously sent';
 await stale.preview(true);
 assert.ok(!stale.events.some(e=>['preview','send'].includes(e[0])));
});
