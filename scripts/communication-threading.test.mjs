import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {threadHeaders} from '../supabase/functions/send-communication/threadHeaders.js';
const source=readFileSync(new URL('../supabase/functions/send-communication/index.ts',import.meta.url),'utf8')
 .replace(/^import .*\n/gm,'').replace(/: Request/g,'').replace(/: string \| null/g,'').replace(/: string/g,'').replace(/: unknown/g,'').replace(/ = 'AU'/g," = 'AU'").replace(/Deno\.env\.get\(([^)]+)\)!/g,'Deno.env.get($1)');
function harness(parent){
 let handler;const requests=[];const saved=[];
 function client(){return{auth:{getUser:async()=>({data:{user:{id:'staff'}}})},from(table){return{
 select(){return this},eq(){return this},
 async maybeSingle(){return{data:table==='communications'?parent:table==='profiles'?{display_name:'Test Staff'}:{name:'Test Customer'}}},
 insert(row){saved.push(row);return this},async single(){return{data:{...saved.at(-1),id:'new'}}},
 }}}}
 vm.runInNewContext(source,{Deno:{serve:fn=>handler=fn,env:{get:key=>({RESEND_API_KEY:'test',EMAIL_FROM:'test@example.com',REPLY_DOMAIN:'reply.example.com'}[key]||'test')}},createClient:client,hasStaffAccess:async()=>true,threadHeaders,ensureReplyToken:async()=> 'testtoken',renderEmail:()=>'<p>Test</p>',renderText:()=> 'Test',fetch:async(url,init)=>{requests.push({url,body:JSON.parse(init.body)});return{ok:true,json:async()=>({id:'provider-id'})}},Response,TextEncoder,btoa,console});
 return{requests,saved,request:body=>handler(new Request('https://example.com',{method:'POST',headers:{Authorization:'Bearer test'},body:JSON.stringify(body)}))};
}
const parent={channel:'email',direction:'inbound',job_id:'job',customer_id:'customer',enquiry_id:null,from_address:'Customer <customer@example.com>',external_id:'<original@example.com>'};
const payload={channel:'email',jobId:'job',customerId:'customer',to:'customer@example.com',body:'Fictional test',subject:'Re: Curtains',replyToId:'parent'};
test('actual send handler passes original email headers and logs the reply',async()=>{
 const h=harness(parent);const response=await h.request(payload);assert.equal(response.status,200);
 assert.equal(h.requests.length,1);assert.equal(h.requests[0].body.headers['In-Reply-To'],parent.external_id);
 assert.equal(h.requests[0].body.reply_to,'q-testtoken@reply.example.com');assert.equal(h.saved[0].job_id,'job');
});
test('actual send handler blocks a mismatched conversation before any provider call',async()=>{
 const h=harness({...parent,job_id:'other-job'});assert.equal((await h.request(payload)).status,400);assert.equal(h.requests.length,0);assert.equal(h.saved.length,0);
});
