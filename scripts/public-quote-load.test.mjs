import test from 'node:test';
import assert from 'node:assert/strict';
import {loadPublicQuote,createQuoteDiagnostics,diagnosticContext} from '../src/lib/publicQuoteLoad.js';
const client=result=>({rpc:()=>({abortSignal:()=>result})});
test('temporary errors, rejected promises and timeout remain distinct from invalid links',async()=>{
 assert.equal((await loadPublicQuote(client(Promise.resolve({data:null,error:null})),'q','secret')).kind,'invalid_link');
 assert.equal((await loadPublicQuote(client(Promise.resolve({error:{code:'PGRST000'},status:503})),'q','secret')).kind,'request_failed');
 assert.equal((await loadPublicQuote(client(Promise.reject(new TypeError('Failed to fetch secret-url'))),'q','secret')).kind,'request_failed');
 assert.equal((await loadPublicQuote(client(new Promise(()=>{})),'q','secret',{timeoutMs:2})).kind,'timeout');
 const quote={id:'q',status:'Accepted'};
 assert.deepEqual(await loadPublicQuote(client(Promise.resolve({data:quote})),'q','secret'),{kind:'loaded',quote});
});
test('diagnostics retain failures offline, retry without duplicates and never persist sensitive fields',async()=>{
 const memory=new Map();const storage={getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v)};
 const calls=[];let fail=true;const api={rpc:async(name,args)=>{calls.push({name,args});return fail?{error:true}:{data:null};}};
 const d=createQuoteDiagnostics(api,{storage,build:'abc123'});
 const supportId=crypto.randomUUID();
 d.record({quoteId:'q',supportId,kind:'request_failed',code:'secret/url?t=token',message:'private',token:'secret',attempt:1});
 assert.ok(![...memory.values()].join().includes('secret'));assert.ok(![...memory.values()].join().includes('private'));
 await d.flush('q','transient-token');assert.equal(JSON.parse([...memory.values()][0]).length,1);
 fail=false;await d.flush('q','transient-token');assert.equal(JSON.parse([...memory.values()][0]).length,0);
 assert.equal(calls[1].args.p_token,'transient-token');assert.equal(calls[1].args.p_event.code,'');
 d.record({quoteId:'other',supportId,kind:'missing_token'});await d.flush('q','transient-token');assert.equal(calls.at(-1).args.p_token,'');
});
test('diagnostic context reduces browser details to coarse categories',()=>{
 assert.deepEqual(diagnosticContext({userAgent:'Safari Version/17.1 private-string',onLine:false},390),{browser:'Safari',online:false,device:'phone'});
});
test('blocked diagnostic storage cannot stop quote loading or reporting',async()=>{
 let calls=0;const storage={getItem(){throw Error('blocked')},setItem(){throw Error('blocked')}};
 const d=createQuoteDiagnostics({rpc:async()=>{calls++;return {data:null}}},{storage});
 d.record({quoteId:'q',supportId:crypto.randomUUID(),kind:'missing_token'});await d.flush('q','');assert.equal(calls,1);
});
test('recovery arriving during a failed diagnostic upload is flushed afterward',async()=>{
 const memory=new Map();const storage={getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v)};
 let release;let count=0;const sent=[];
 const d=createQuoteDiagnostics({rpc:async(_,args)=>{sent.push(args.p_event.kind);if(count++===0)return new Promise(resolve=>{release=resolve});return {data:null};}},{storage});
 const supportId=crypto.randomUUID();d.record({quoteId:'q',supportId,kind:'request_failed'});const first=d.flush('q','token');
 d.record({quoteId:'q',supportId,kind:'recovered',attempt:2});await d.flush('q','token');release({error:true});await first;
 await new Promise(resolve=>setImmediate(resolve));assert.equal(JSON.parse([...memory.values()][0]).length,0);assert.deepEqual(sent,['request_failed','request_failed','recovered']);
});
test('missing session storage still reports from memory',async()=>{
 let calls=0;const d=createQuoteDiagnostics({rpc:async()=>{calls++;return {data:null}}},{storage:null});
 d.record({quoteId:'q',supportId:crypto.randomUUID(),kind:'missing_token'});await d.flush('q','');assert.equal(calls,1);
});
test('a full storage quota falls back to memory without dropping reports',async()=>{
 let calls=0;const storage={getItem:()=>null,setItem(){throw Error('quota')}};
 const d=createQuoteDiagnostics({rpc:async()=>{calls++;return {data:null}}},{storage});
 const supportId=crypto.randomUUID();d.record({quoteId:'q',supportId,kind:'request_failed'});d.record({quoteId:'q',supportId,kind:'recovered'});
 await d.flush('q','');assert.equal(calls,2);
});

test('a superseded customer link follows the published revision but preview and accepted copies stay put',async()=>{
 const calls=[];
 const api={rpc(name,args){
  calls.push({name,args});
  return {abortSignal:async()=>name==='get_public_quote'
   ? {data:{id:'v1',status:'Viewed',superseded:true}}
   : {data:{id:'v2',token:'v2-capability'}}};
 }};
 assert.deepEqual(await loadPublicQuote(api,'v1','old-capability'),{kind:'redirect',path:'/quotes/v2/preview?t=v2-capability'});
 assert.deepEqual(calls.map(x=>x.name),['get_public_quote','resolve_public_quote_link']);
 assert.deepEqual(calls[1].args,{p_id:'v1',p_token:'old-capability'});
 calls.length=0;
 assert.equal((await loadPublicQuote(api,'v1','old-capability',{followRevisions:false})).quote.id,'v1');
 assert.equal(calls.length,1);
 const guard=client(Promise.resolve({data:{id:'v1',status:'Accepted',superseded:true}}));
 assert.equal((await loadPublicQuote(guard,'v1','old-capability')).quote.status,'Accepted');
});

test('a failed redirect remains a read-only historical copy; no untrusted URL is opened',async()=>{
 const historical={id:'v1',status:'Viewed',superseded:true};
 const bad=[{error:{code:'PGRST202'}},{data:{id:'v1',token:'token'}},{data:{id:'//example.invalid',token:'token'}},{data:{id:'v2',token:'bad&parameter=1'}}];
 for(const response of bad){
  const api={rpc:(name)=>({abortSignal:async()=>name==='get_public_quote'?{data:historical}:response})};
  assert.deepEqual(await loadPublicQuote(api,'v1','old'),{kind:'loaded',quote:historical});
 }
});
