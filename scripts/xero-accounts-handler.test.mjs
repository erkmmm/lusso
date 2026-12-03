import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import {createContext,SourceTextModule,SyntheticModule} from 'node:vm';

async function harness({active=true,manager=true,connection=true,expired=false,upstreamStatus=200}={}) {
 let handler;
 const writes=[],requests=[];
 const integration={id:'integration',tenant_id:'synthetic-tenant',organisation_name:'Synthetic organisation',access_token:'private-access-token',refresh_token:'private-refresh-token',token_expires_at:new Date(Date.now()+(expired?-60000:3600000)).toISOString()};
 const client={
  auth:{getUser:async()=>({data:{user:{id:'synthetic-manager'}},error:null})},
  rpc:async name=>({data:name==='is_active_user'?active:manager,error:null}),
  from:table=>{
   const query={select:()=>query,eq:()=>query,is:()=>query,order:()=>query,
    update:payload=>{writes.push({table,payload});return query;},
    maybeSingle:async()=>({data:connection?integration:null,error:null}),
    limit:async()=>({data:[],error:null}),
    then:resolve=>resolve({data:null,error:null})};
   return query;
  },
 };
 const context=createContext({Request,Response,URL,URLSearchParams,Date,TextEncoder,TextDecoder,AbortSignal,console,btoa,
  fetch:async(url,options)=>{
   requests.push({url:String(url),options});
   if(String(url).includes('identity.xero.com'))return new Response(JSON.stringify({access_token:'renewed-private-token',refresh_token:'renewed-private-refresh',expires_in:1800}));
   if(upstreamStatus!==200)return new Response('PRIVATE UPSTREAM DETAILS',{status:upstreamStatus});
   return new Response(JSON.stringify({Invoices:[{InvoiceID:'synthetic-invoice',Type:'ACCREC',InvoiceNumber:'INV-DEMO',Reference:'LUS-DEMO',Status:'AUTHORISED',CurrencyCode:'AUD',Total:110,SubTotal:100,AmountPaid:55,AmountDue:55,Contact:{ContactID:'c1',Name:'Synthetic customer',EmailAddress:'private-contact'}}]}));
  },Deno:{serve:fn=>{handler=fn;},env:{get:()=> 'private-server-config'}}});
 const cache=new Map();
 async function moduleFor(url){
  if(cache.has(url))return cache.get(url);
  let module;
  if(url.startsWith('jsr:'))module=new SyntheticModule(url.includes('supabase-js')?['createClient']:[],function(){if(url.includes('supabase-js'))this.setExport('createClient',()=>client);},{context});
  else module=new SourceTextModule(stripTypeScriptTypes(await readFile(new URL(url),'utf8')),{context,identifier:url});
  cache.set(url,module);return module;
 }
 const entry=await moduleFor(new URL('../supabase/functions/xero-accounts/index.ts',import.meta.url).href);
 await entry.link((specifier,parent)=>moduleFor(specifier.startsWith('jsr:')?specifier:new URL(specifier,parent.identifier).href));
 await entry.evaluate();
 return {writes,requests,invoke:()=>handler(new Request('https://synthetic.test/xero-accounts',{headers:{Authorization:'Bearer synthetic-session'}}))};
}

test('authorised manager reads real handler without accounting or database writes',async()=>{
 const h=await harness();const response=await h.invoke();assert.equal(response.status,200);
 const data=await response.json();assert.equal(data.connected,true);assert.equal(data.complete,true);assert.equal(data.invoices[0].due,55);
 assert.equal(h.writes.length,0);assert.ok(h.requests.every(r=>r.options.method==='GET'));
 const body=JSON.stringify(data);for(const secret of ['private-access-token','private-refresh-token','private-server-config','private-contact'])assert.ok(!body.includes(secret));
 assert.equal(response.headers.get('cache-control'),'no-store');
});
test('disconnected handler is explicit and does not query Xero',async()=>{
 const h=await harness({connection:false});const data=await (await h.invoke()).json();assert.equal(data.connected,false);assert.equal(data.complete,false);assert.equal(h.requests.length,0);assert.equal(h.writes.length,0);
});
test('suspended or nonmanager callers cannot reach Xero or privileged writes',async()=>{
 for(const identity of [{active:false,manager:true},{active:true,manager:false}]){const h=await harness(identity);assert.equal((await h.invoke()).status,403);assert.equal(h.requests.length,0);assert.equal(h.writes.length,0);}
});
test('failed upstream reads do not expose upstream private data or return empty healthy totals',async()=>{
 const h=await harness({upstreamStatus:403});const response=await h.invoke();assert.equal(response.status,502);const body=await response.text();assert.ok(!body.includes('PRIVATE'));assert.ok(!body.includes('invoices'));assert.equal(h.writes.length,0);
});
test('expired OAuth token only renews existing connection credentials, never accounting records or status',async()=>{
 const h=await harness({expired:true});assert.equal((await h.invoke()).status,200);
 assert.equal(h.writes.length,1);assert.equal(h.writes[0].table,'xero_integrations');assert.equal(h.writes[0].payload.status,undefined);
 assert.equal(h.requests.filter(r=>r.options.method==='POST').length,1);assert.ok(h.requests.find(r=>r.options.method==='POST').url.startsWith('https://identity.xero.com/'));
});
