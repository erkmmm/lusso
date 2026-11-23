import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {quoteLineFieldChange} from '../src/lib/quoteBuilderItems.js';
const memory=new Map();
globalThis.localStorage={getItem:k=>memory.get(k) ?? null,setItem:(k,v)=>memory.set(k,String(v)),removeItem:k=>memory.delete(k)};
const events=new EventTarget();
globalThis.window={dispatchEvent:e=>events.dispatchEvent(e),addEventListener:(...args)=>events.addEventListener(...args),removeEventListener:(...args)=>events.removeEventListener(...args)};
const mock={name:'test-isolated-store',enforce:'pre',transform(code,id){if(id.endsWith('/src/store/storage.js')) return code.replace("import { compressToUTF16, decompressFromUTF16 } from 'lz-string';","import LZ from 'lz-string';const {compressToUTF16,decompressFromUTF16}=LZ;");},resolveId(id){if(/(?:^|\/)store\/db(?:\.js)?$/.test(id) || id==='./db') return '\0test-db';if(/(?:^|\/)lib\/supabase(?:\.js)?$/.test(id) || id==='./supabase') return '\0test-supabase';},load(id){if(id==='\0test-lz')return 'import LZ from "lz-string/libs/lz-string.js";export const {compressToUTF16,decompressFromUTF16}=LZ;';if(id==='\0test-db')return 'export const fromDb=row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k==="includes_gst"?"includesGST":k.replace(/_([a-z])/g,(_,c)=>c.toUpperCase()),v]));export const db=new Proxy({},{get:()=>()=>Promise.resolve()});export const batchUpsertCustomers=async()=>({});export const batchUpsertPricedItems=async()=>({});export const hydrateFromSupabase=async()=>({});';if(id==='\0test-supabase')return 'export const supabase={from:table=>({update:patch=>{const calls=[{table,patch}];globalThis.__draftDeleteCalls=calls;const q={eq:(key,value)=>{calls.push({key,value});return q;},is:(key,value)=>{calls.push({key,value});return q;},select:async()=>globalThis.__draftDeleteFailure || {data:[{id:calls.find(c=>c.key==="id").value}],error:null}};return q;}})};';}};
test('accepted values use exact choices instead of cached totals or omitted defaults',async()=>{
 const vite=await createServer({configFile:false,root:new URL('..',import.meta.url).pathname,plugins:[mock],server:{middlewareMode:true,hmr:false,ws:false},logLevel:'error'});
 try{
  const {quoteValue,saveQuote,getQuote}=await vite.ssrLoadModule('/src/store/data.js');
  const {quoteSelectedIds}=await vite.ssrLoadModule('/src/lib/quoteSelection.js');
  const line=(id,type,price,extra={})=>({id,type,unitPrice:price,quantity:1,...extra});
  const q={id:'selection-test',status:'Accepted',grandTotal:11000,gstRate:10,includesGST:true,motorisationApproval:'declined',lineItems:[
   line('silver','Multiple Choice',100,{location:'Office A',preselected:true}),
   line('blockout','Multiple Choice',200,{location:'Office B',preselected:true}),
   line('hub','Optional',50),line('required','Required',25),line('part','Part',5),
  ],selectedLineItemIds:['silver','hub']};
  assert.deepEqual(quoteSelectedIds(q),['silver','hub']);
  assert.equal(quoteValue(q),198); // (100 + 50 + 25 + 5) + GST
  saveQuote(q);
  assert.equal(getQuote(q.id).grandTotal,198);
  assert.equal(quoteValue({...q,selectedLineItemIds:[]}),33);
  assert.equal(quoteValue({...q,selectedLineItemIds:['silver']}),143);
  assert.equal(quoteValue({...q,discountType:'Percentage',discountValue:10}),178.2);
  assert.equal(quoteValue({...q,status:'Sent',acceptedAt:'2026-11-10'}),198);
  assert.equal(quoteValue({...q,status:'Sent'}),11000); // keep cached forecasts
  assert.deepEqual(quoteSelectedIds({...q,status:'Draft',selectedLineItemIds:[]}),['silver','blockout']);
  assert.equal(quoteValue({...q,status:'Draft',grandTotal:undefined,selectedLineItemIds:[]}),363);
  assert.deepEqual(q.selectedLineItemIds,['silver','hub']);
 }finally{await vite.close();}
});

test('editing margin replaces fixed and area price overrides, immediately recalculates totals, and survives save',async()=>{
 const vite=await createServer({configFile:false,root:new URL('..',import.meta.url).pathname,plugins:[mock],server:{middlewareMode:true,hmr:false,ws:false},logLevel:'error'});
 try{
  const {linePricing,computeQuoteTotals,saveQuote,getQuote}=await vite.ssrLoadModule('/src/store/data.js');
  const original={id:'line',type:'Required',unitCostPrice:100,labourCost:20,marginPercent:40,manualSellPrice:300,quantity:2,widthMm:2000,dropMm:2000,discountPercent:10};
  const changed=quoteLineFieldChange(original,'marginPercent','50');
  assert.equal(changed.manualSellPrice,'');assert.equal(linePricing(changed).preDiscountSell,240);assert.equal(linePricing(changed).lineTotal,432);
  const figures=computeQuoteTotals([changed],'Percentage',50,10,true,[]);
  assert.equal(figures.total,475.2);
  const sized=quoteLineFieldChange({...original,pricePerSqm:80},'marginPercent','50');
  assert.equal(sized.pricePerSqm,null);assert.equal(linePricing(sized).preDiscountSell,240);
  saveQuote({id:'margin-test',status:'Draft',lineItems:[changed],gstRate:10,includesGST:true,motorisationApproval:'declined'});
  assert.equal(getQuote('margin-test').grandTotal,475.2);
  const restored=JSON.parse(JSON.stringify(getQuote('margin-test')));assert.equal(linePricing(restored.lineItems[0]).preDiscountSell,240);
  assert.equal(original.manualSellPrice,300);assert.equal(original.marginPercent,40);
  assert.equal(quoteLineFieldChange(original,'description','New text').manualSellPrice,300);
  assert.equal(quoteLineFieldChange(original,'manualSellPrice','250').manualSellPrice,'250');
  assert.equal(linePricing(quoteLineFieldChange(original,'marginPercent','0')).preDiscountSell,120);
  assert.equal(quoteLineFieldChange({...original,unitCostPrice:'',labourCost:''},'marginPercent','50').manualSellPrice,300,'missing costs must not zero a fixed price');
 }finally{await vite.close();}
});
