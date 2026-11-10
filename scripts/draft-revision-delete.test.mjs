import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
const memory=new Map();
globalThis.localStorage={getItem:k=>memory.get(k) ?? null,setItem:(k,v)=>memory.set(k,String(v)),removeItem:k=>memory.delete(k)};
const events=new EventTarget();
globalThis.window={dispatchEvent:e=>events.dispatchEvent(e),addEventListener:(...args)=>events.addEventListener(...args),removeEventListener:(...args)=>events.removeEventListener(...args)};
const mock={name:'test-isolated-store',enforce:'pre',transform(code,id){if(id.endsWith('/src/store/storage.js')) return code.replace("import { compressToUTF16, decompressFromUTF16 } from 'lz-string';","import LZ from 'lz-string';const {compressToUTF16,decompressFromUTF16}=LZ;");},resolveId(id){if(/(?:^|\/)store\/db(?:\.js)?$/.test(id) || id==='./db') return '\0test-db';if(/(?:^|\/)lib\/supabase(?:\.js)?$/.test(id) || id==='./supabase') return '\0test-supabase';},load(id){if(id==='\0test-lz')return 'import LZ from "lz-string/libs/lz-string.js";export const {compressToUTF16,decompressFromUTF16}=LZ;';if(id==='\0test-db')return 'export const fromDb=row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k==="includes_gst"?"includesGST":k.replace(/_([a-z])/g,(_,c)=>c.toUpperCase()),v]));export const db=new Proxy({},{get:()=>()=>Promise.resolve()});export const batchUpsertCustomers=async()=>({});export const batchUpsertPricedItems=async()=>({});export const hydrateFromSupabase=async()=>({});';if(id==='\0test-supabase')return 'export const supabase={from:table=>({update:patch=>{const calls=[{table,patch}];globalThis.__draftDeleteCalls=calls;const q={eq:(key,value)=>{calls.push({key,value});return q;},is:(key,value)=>{calls.push({key,value});return q;},select:async()=>globalThis.__draftDeleteFailure || {data:[{id:calls.find(c=>c.key==="id").value}],error:null}};return q;}})};';}};
test('draft deletion confirms server success, protects issued versions and keeps shared plan snapshots',async()=>{
 const vite=await createServer({configFile:false,root:new URL('..',import.meta.url).pathname,plugins:[mock],server:{middlewareMode:true,hmr:false},logLevel:'error'});
 try{
  const data=await vite.ssrLoadModule('/src/store/data.js');
  data.saveJob({id:'j',status:'Quoted'});
  const plan={pages:[{path:'shared-plan.png'}]};
  data.saveQuote({id:'sent',jobId:'j',status:'Viewed',sentAt:'2026-11-01',firstOpenedAt:'2026-11-02',title:'Original',lineItems:[],planSnapshot:plan});
  data.saveQuote({id:'draft',jobId:'j',status:'Draft',title:'Revision',lineItems:[],planSnapshot:plan});
  const original=JSON.stringify(data.getQuote('sent'));
  await assert.rejects(data.deleteDraftQuote('sent','j'),/unsent draft/);
  await assert.rejects(data.deleteDraftQuote('draft','other'),/unsent draft/);
  globalThis.__draftDeleteFailure={data:[],error:null};
  await assert.rejects(data.deleteDraftQuote('draft','j'),/changed/);
  assert.ok(!data.getQuote('draft').deletedAt);
  globalThis.__draftDeleteFailure={data:null,error:{message:'network'}};
  await assert.rejects(data.deleteDraftQuote('draft','j'),/Could not delete/);
  assert.ok(!data.getQuote('draft').deletedAt);
  delete globalThis.__draftDeleteFailure;
  await data.deleteDraftQuote('draft','j','Test manager');
  assert.ok(data.getQuote('draft').deletedAt);assert.equal(data.getQuotesByJob('j').length,1);
  assert.equal(JSON.stringify(data.getQuote('sent')),original);
  assert.equal(data.getJob('j').status,'Quoted');
  for(const key of ['status','sent_at','first_opened_at','accepted_at','deleted_at'])assert.ok(globalThis.__draftDeleteCalls.some(c=>c.key===key));
 }finally{delete globalThis.__draftDeleteFailure;delete globalThis.__draftDeleteCalls;await vite.close();}
});
