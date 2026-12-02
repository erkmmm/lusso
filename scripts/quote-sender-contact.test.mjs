import test from 'node:test';
import assert from 'node:assert/strict';
import {onRequestPost} from '../functions/api/send-quote.js';

test('every quote delivery records the authenticated sender and ignores supplied sender details',async t=>{
 let email='tony@lusso.com.au',fail=false;const writes=[],sends=[];
 t.mock.method(globalThis,'fetch',async(url,init={})=>{
  if(url.endsWith('/auth/v1/user'))return Response.json({id:'sender',email});
  if(url.includes('/rest/v1/profiles?'))return Response.json([{status:'active'}]);
  if(url.includes('/rest/v1/quotes?')){writes.push(JSON.parse(init.body));return fail?Response.json({}, {status:503}):Response.json([{id:'q'}]);}
  if(url==='https://api.resend.com/emails'){sends.push(JSON.parse(init.body));return Response.json({id:'sent-test'});}
  if(url.endsWith('/rest/v1/communications'))return new Response(null,{status:201});
  throw new Error('Unexpected URL '+url);
 });
 const invoke=followUp=>onRequestPost({env:{SUPABASE_URL:'https://db.test',SUPABASE_ANON_KEY:'test',RESEND_API_KEY:'test'},request:new Request('https://app.test/api/send-quote',{method:'POST',headers:{Authorization:'Bearer test','Content-Type':'application/json'},body:JSON.stringify({quote:{id:'q',quoteNumber:'TEST',contactEmail:'wrong@example.com',salesperson:'Another person'},customer:{id:'c',email:'customer@example.com'},followUp})})});
 for(const sender of ['tony@lusso.com.au','deb@lusso.com.au','jett@lusso.com.au']){
  email=sender;const response=await invoke(false);assert.equal(response.status,200);assert.equal((await response.json()).contactEmail,sender);assert.equal(writes.at(-1).contact_email,sender);
 }
 email='deb@lusso.com.au';assert.equal((await invoke(true)).status,200);assert.equal(writes.at(-1).contact_email,email);
 fail=true;assert.equal((await invoke(false)).status,500);assert.equal(sends.length,4,'never send a link with an unconfirmed contact save');
});

test('follow-up email preserves reviewed text and labels expired pricing without an acceptance link',async t=>{
 const sends=[];
 t.mock.method(globalThis,'fetch',async(url,init={})=>{
  if(url.endsWith('/auth/v1/user'))return Response.json({id:'sender',email:'staff@example.test'});
  if(url.includes('/rest/v1/profiles?'))return Response.json([{status:'active'}]);
  if(url.includes('/rest/v1/quotes?'))return Response.json([{id:'q'}]);
  if(url==='https://api.resend.com/emails'){sends.push(JSON.parse(init.body));return Response.json({id:'synthetic'});}
  if(url.endsWith('/rest/v1/communications'))return new Response(null,{status:201});
  throw new Error('Unexpected URL '+url);
 });
 for(const expired of [false,true]){
  const response=await onRequestPost({env:{SUPABASE_URL:'https://db.test',SUPABASE_ANON_KEY:'test',RESEND_API_KEY:'test'},request:new Request('https://app.test/api/send-quote',{method:'POST',headers:{Authorization:'Bearer test','Content-Type':'application/json'},body:JSON.stringify({quote:{id:'q',quoteNumber:'QT-TEST',status:expired?'Expired':'Viewed',grandTotal:100,publicToken:'fixture',expiryDate:expired?'2026-01-01':'2099-01-01'},customer:{id:'c',name:'Alex',email:'alex@example.test'},followUp:true,emailIntro:'My reviewed wording\n\nSecond paragraph.'})})});
  assert.equal(response.status,200);
  const sent=sends.at(-1);assert.match(sent.text,/My reviewed wording/);assert.match(sent.text,/Second paragraph/);
  if(expired){assert.match(sent.text,/Previous total/);assert.doesNotMatch(sent.text,/View your quote again|still valid/);assert.doesNotMatch(sent.html,/\/quotes\/q\/preview/);}
  else assert.match(sent.text,/View your quote again/);
 }
});
