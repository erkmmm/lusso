import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../src/store/db.js',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace(/\bexport /g,'');
function fixture(){
 const memory=new Map(),server=new Map(),reservations=new Map(),calls=[];let counter=10000,offline=false;
 const ctx={console:{warn(){},info(){},error(){}},setTimeout:()=>0,clearTimeout(){},
  lsGet:key=>structuredClone(memory.get(key)),lsSet:(key,value)=>memory.set(key,structuredClone(value)),
  supabase:{rpc:async(name,{p_quote_id:id})=>{
   if(offline)return {error:{message:'offline'}};
   assert.equal(name,'reserve_quote_number');
   const saved=server.get(id);if(saved)return {data:{quoteNumber:saved.quote_number,revisionInfo:saved.revision_info}};
   if(!reservations.has(id))reservations.set(id,`QT-${++counter}`);
   const n=reservations.get(id);return {data:{quoteNumber:n,revisionInfo:{familyId:id,reference:n,revision:1}}};
  },from:table=>({upsert:async(row,opts)=>{
   calls.push({table,row:structuredClone(row),opts});assert.equal(opts.onConflict,'id');
   assert.ok(![...server.values()].some(r=>r.quote_number===row.quote_number&&r.id!==row.id));
   server.set(row.id,structuredClone(row));return {error:null};
  }})},
 };
 vm.runInNewContext(source+'\nglobalThis.api={syncNow,db,flushPending,pushAllToSupabase,dedupeLocalCaches};',ctx);
 return {memory,server,calls,api:ctx.api,offline:value=>offline=value};
}
const quote=(id,customerId)=>({id,customerId,quoteNumber:'QT-9872',revisionInfo:{familyId:id,reference:'QT-9872',revision:1},lineItems:[{id:`line-${id}`,unitPrice:100}]});
test('two devices with the same local QT number save separate customers and reserve distinct references',async()=>{
 const f=fixture(),a=quote('a','customer-a'),b=quote('b','customer-b');f.memory.set('lusso_quotes',[a,b]);
 const results=await Promise.all([f.api.syncNow([{table:'quotes',record:a}]),f.api.syncNow([{table:'quotes',record:b}])]);
 assert.ok(results.every(r=>!r.errors.length));assert.equal(f.server.size,2);
 assert.equal(f.server.get('a').customer_id,'customer-a');assert.equal(f.server.get('b').customer_id,'customer-b');
 assert.equal(new Set(f.memory.get('lusso_quotes').map(q=>q.quoteNumber)).size,2);
 assert.equal(f.memory.get('lusso_quotes')[0].revisionInfo.reference,f.server.get('a').quote_number);
 // Retry a stale in-flight payload: same identity gets its existing allocation.
 await f.api.syncNow([{table:'quotes',record:a}]);assert.equal(f.server.size,2);assert.equal(f.server.get('a').quote_number,'QT-10001');
});
test('offline reservation preserves a pending local quote and does not write or clear it',async()=>{
 const f=fixture(),a=quote('a','customer-a');f.memory.set('lusso_quotes',[a]);f.offline(true);
 const result=await f.api.syncNow([{table:'quotes',record:a}]);assert.match(result.errors[0],/offline/);assert.equal(f.calls.length,0);
 assert.ok(f.memory.get('lusso_pending_sync').quotes.a);assert.equal(f.memory.get('lusso_quotes')[0].quoteNumber,'QT-9872');
 f.offline(false);await f.api.flushPending();assert.equal(f.server.size,1);assert.deepEqual(f.memory.get('lusso_pending_sync'),{});
});
test('bulk repair preserves both IDs instead of deduplicating on their shared old number',async()=>{
 const f=fixture();f.memory.set('lusso_quotes',[quote('a','customer-a'),quote('b','customer-b')]);
 const result=await f.api.pushAllToSupabase();assert.equal(result.pushed,2);assert.equal(result.errors.length,0);assert.equal(f.server.size,2);
 f.api.dedupeLocalCaches({force:true});assert.equal(f.memory.get('lusso_quotes').length,2);
});
test('a saved revision retains its root reference and physical revision number',async()=>{
 const f=fixture(),q={...quote('revision','customer-a'),quoteNumber:'QT-9872-R2',revisionInfo:{familyId:'root',reference:'QT-9872',revision:2}};
 f.server.set(q.id,{id:q.id,quote_number:q.quoteNumber,revision_info:q.revisionInfo});f.memory.set('lusso_quotes',[q]);
 await f.api.db.saveQuote({...q,quoteNumber:'QT-1000'});
 assert.equal(f.server.get(q.id).quote_number,'QT-9872-R2');assert.equal(f.memory.get('lusso_quotes')[0].revisionInfo.reference,'QT-9872');
});
