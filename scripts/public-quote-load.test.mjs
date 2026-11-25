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
