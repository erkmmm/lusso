import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../src/pages/QuoteBuilder.jsx',import.meta.url),'utf8');
function handler(name,next,context){
 const start=source.indexOf(`  const ${name} = `);
 const end=source.indexOf(next,start);
 const declaration=source.slice(start,end).trim();
 return vm.runInNewContext(`${declaration}\n${name}`,context);
}
function fixture({existing=false,fail=false}={}){
 const events=[],quotes=new Map(),form={id:existing?'saved':'temporary',title:'Updated quote',lineItems:[{id:'line',price:3000}],salesperson:'Staff'};
 if(existing)quotes.set(form.id,{...form,title:'Old quote'});
 const context={setErrors:()=>{},form,user:{email:"staff@lusso.com.au"},isEdit:existing,validate:()=>true,setSaving:v=>events.push(['saving',v]),
  getQuote:id=>quotes.get(id),workspaceDraft:{checkFresh:()=>events.push(['fresh']),markSaved:()=>{}},
  describeLine:()=> 'Blind',productTypes:[],wording:{},
  saveQuote:q=>{quotes.set(q.id,q);events.push(['save',q.id]);},addQuoteActivity:()=>{},
  createQuote:q=>{const saved={...q,id:'created',quoteNumber:'QT-TEST',motorisationPresets:{remote:42}};quotes.set(saved.id,saved);events.push(['create']);return saved;},
  setForm:q=>Object.assign(form,q),setSavedForm:()=>{},
  syncNow:async entries=>{events.push(['sync',entries[0].record.id]);return {errors:fail?['offline']:[]};},
  deliverQuote:async q=>{events.push(['send',q.id]);return {quote:q};},sendUnconfirmedRef:{},SendFailed:class extends Error{},console:{error:()=>{}},
  isTestQuote:()=>false,showToast:(...args)=>events.push(['toast',...args]),
  MOTORISATION_PENDING:'pending',maxMotorisationAccessories:()=>[],resolveAccessoryPresets:()=>({}),pricedItems:[],
  setSendPreview:q=>events.push(['preview',q]),
 };
 context.doSave=handler('doSave','\n  // isDraft:',context);
 return {events,context,quotes,preview:handler('openSendPreview','\n  const handlePreview',context)};
}
test('Preview and Send saves and confirms the online write before showing saved prices',async()=>{
 const f=fixture({existing:true});await f.preview();
 assert.deepEqual(f.events.filter(e=>['save','sync','preview','send'].includes(e[0])).map(e=>e[0]),['save','sync','preview']);
 const preview=f.events.find(e=>e[0]==='preview')[1];assert.equal(preview.contactEmail,'staff@lusso.com.au');assert.equal(preview.title,'Updated quote');assert.equal(preview.lineItems[0].price,3000);
});
test('closing/reopening preview and sending a newly created quote reuse one draft',async()=>{
 const f=fixture();await f.preview();await f.preview();await f.context.doSave(true);
 assert.equal(f.events.filter(e=>e[0]==='create').length,1);assert.equal(f.quotes.size,1);
 assert.equal(f.events.find(e=>e[0]==='preview')[1].motorisationPresets.remote,42);
 assert.deepEqual(f.events.filter(e=>e[0]==='send'),[['send','created']]);
});
test('failed online save keeps a local draft and blocks both preview and delivery',async()=>{
 const f=fixture({fail:true});await f.preview();assert.equal(await f.context.doSave(true),null);
 assert.equal(f.quotes.size,1);assert.ok(f.events.some(e=>e[0]==='toast'&&e[1]==='error'));
 assert.ok(!f.events.some(e=>['preview','send'].includes(e[0])));
});
test('invalid quote cannot be saved, previewed or sent',async()=>{
 const f=fixture();f.context.validate=()=>false;await f.preview();
 assert.ok(!f.events.some(e=>['create','sync','preview','send'].includes(e[0])));
});
