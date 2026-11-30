import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {DEFAULT_QUOTE_DELIVERY_SMS, effectiveQuoteSmsTemplate, quoteSmsTemplateError, quoteSmsMobile, quoteSmsText, quoteDeliveryNotice, submitQuoteSms} from '../src/lib/quoteSms.js';

test('quote text goes only to an Australian mobile and prefers the mobile field',()=>{
  assert.equal(quoteSmsMobile({mobile:'0412 345 678',phone:'0499 999 999'}),'+61412345678');
  assert.equal(quoteSmsMobile({phone:'+61 (0)7 5550 1111'}),'');
  assert.equal(quoteSmsMobile({phone:'+61 412 345 678'}),'+61412345678');
  assert.equal(quoteSmsMobile({mobile:'0412 345 678 / 0499 999 999'}),'');
});

test('quote texts name the salesperson and Lusso quote, link the quote and invite replies on both channels',()=>{
  const text=quoteSmsText({name:'Alex Doe'},'Jett Hopkins','https://app.lusso.com.au/quote');
  assert.equal(text,"Hi Alex, it's Jett from Lusso. I've emailed your Lusso quote. You can also view it here: https://app.lusso.com.au/quote\n\nIf you have any questions, please let me know. You can reply to this text or to the quote email.\n\nThanks,\nJett");
  assert.doesNotMatch(text,/Lusso here|[^\x20-\x7E\n]/);
});

test('missing and generic salesperson names use a Lusso team introduction',()=>{
  for (const sender of ['', null, 'Admin', 'Staff', 'System', 'Lusso']) {
    const text=quoteSmsText({},sender,'https://example.invalid/quote');
    assert.match(text,/^Hi there, this is the Lusso team\. We've emailed your Lusso quote\./);
    assert.match(text,/please let us know/);
    assert.match(text,/Thanks,\nThe Lusso team$/);
  }
});

test('an edited preset keeps its custom sign-off and substitutes names and link',()=>{
  const tpl="Hello {name}. Your Lusso quote: {link}\n\nRegards, {sender}";
  assert.equal(quoteSmsTemplateError(tpl),'');
  assert.equal(quoteSmsText({name:'Taylor Reed'},'Morgan Lee','https://example.invalid/q',tpl),
    'Hello Taylor. Your Lusso quote: https://example.invalid/q\n\nRegards, Morgan');
  for(const invalid of ['', 'Hi {name}', '{link} {link}', '{link} {firstName}', '{link} {{sender}}']){
    assert.ok(quoteSmsTemplateError(invalid));
    assert.equal(effectiveQuoteSmsTemplate(invalid),DEFAULT_QUOTE_DELIVERY_SMS);
  }
});

test('the SMS transport posts once to the chosen project and treats accepted-but-unlogged as unknown',async()=>{
  const calls=[];
  const args={endpoint:'/test',accessToken:'fixture',quote:{jobId:'job-old'},customer:{id:'cust'},mobile:'+61412345678',link:'https://app.lusso.com.au/a',template:'Quote: {link}\nRegards, {sender}'};
  const request=async(url,req)=>{calls.push(JSON.parse(req.body));return new Response(JSON.stringify({error:'DB error'}),{status:500});};
  assert.equal((await submitQuoteSms({...args,request})).status,'unknown');
  assert.equal(calls.length,1);
  assert.equal(calls[0].jobId,'job-old');
  assert.equal(calls[0].to,'+61412345678');
  assert.equal(calls[0].body,quoteSmsText(args.customer,args.salesperson,args.link,args.template));
  assert.equal((await submitQuoteSms({...args,request:async()=>new Response(JSON.stringify({success:true,communication:{external_id:'fixture'}}))})).status,'submitted');
  assert.equal((await submitQuoteSms({...args,request:async()=>new Response(JSON.stringify({error:'not configured'}),{status:400})})).status,'failed');
});

import {gptPricingBlock} from '../src/lib/lussoGptQuote.js';
const source=readFileSync(new URL('../src/lib/quoteDelivery.js',import.meta.url),'utf8').replace(/^import[\s\S]*?;$/gm,'').replace(/\bexport /g,'');
function fixture({emailResponse={id:'provider-id'},emailError=false,failedPublish=false,preset}={}){
  let q={id:'q1',customerId:'c1',jobId:'job-old',status:'Draft',publicToken:'fixture'};
  const customer={id:'c1',name:'Test Customer',email:'test@example.invalid',mobile:'0412345678'};
  const events=[];
  const ctx={
    gptPricingBlock,
    getQuote:()=>q,getCustomer:()=>customer,isTestQuote:()=>false,quoteSmsMobile,effectiveQuoteSmsTemplate,
    getMessagePresets:()=>({smsQuoteDelivery:preset}),sendQuoteEmail:async()=>{events.push('email');if(emailError)throw Error('email failed');return emailResponse;},
    sendQuote:()=>{events.push('issue');q={...q,status:'Sent',sentAt:'now'};return q;},
    syncNow:async()=>{events.push(q.status === 'Sent'?'sync-issued':'sync-draft');return {errors:failedPublish&&q.status==='Sent'?['offline']:[]};},
    recordQuoteContact(){},addActivity(){},supabase:{auth:{getSession:async()=>({data:{session:{access_token:'fixture'}}})}},
    fetch:()=>{throw Error('unmocked fetch');},window:{location:{origin:'https://app.lusso.com.au'}},
    quoteSmsEndpoint:()=>'/sms',publicQuoteUrl:(quote,{origin})=>origin+'/quotes/'+quote.id+'/preview?t='+quote.publicToken,
    submitQuoteSms:async(args)=>{events.push('sms');assert.equal(args.link,'https://app.lusso.com.au/quotes/q1/preview?t=fixture');assert.equal(args.template,effectiveQuoteSmsTemplate(preset));return {status:'unknown'};},
  };
  vm.runInNewContext(source+'\nglobalThis.send=deliverQuote;',ctx);
  return {events,customer,run:(mobile='+61412345678',smsTemplate)=>ctx.send('q1',{user:'Jett',delivery:{email:'test@example.invalid',mobile,smsTemplate}})};
}
test('email accepted first, then quote issued, then one SMS for the exact public revision',async()=>{
  const f=fixture();
  const result=await f.run();
  assert.deepEqual(f.events,['sync-draft','email','issue','sync-issued','sms']);
  assert.equal(result.quote.status,'Sent');
  assert.match(quoteDeliveryNotice(result,'QT-1'),/emailed.*SMS status couldn’t be confirmed/);
  await assert.rejects(f.run(),/no longer an unsent draft/);
  assert.equal(f.events.filter(x=>x==='email').length,1);
});
test('email-only, unconfirmed email, failed send and offline publication never send a text',async()=>{
  for (const [options,mobile] of [[{},''],[{emailResponse:{unconfirmed:true}},undefined],[{failedPublish:true},undefined]]) {
    const f=fixture(options);await f.run(mobile);assert.ok(!f.events.includes('sms'));
  }
  const f=fixture({emailError:true});await assert.rejects(f.run(),/email failed/);
  assert.deepEqual(f.events,['sync-draft','email']);
});
test('changed mobile fails before either channel and concurrent clicks do not send twice',async()=>{
  const changed=fixture();changed.customer.mobile='0499999999';
  await assert.rejects(changed.run(),/mobile number/);assert.ok(!changed.events.includes('email'));
  const concurrent=fixture();const one=concurrent.run();
  await assert.rejects(concurrent.run(),/already being sent/);await one;
  assert.equal(concurrent.events.filter(x=>x==='sms').length,1);
});

test('delivery uses the reviewed shared preset and requires review again if it changed',async()=>{
  const preset='View your quote: {link}\nRegards, {sender}';
  const stale=fixture({preset});
  await assert.rejects(stale.run(undefined,DEFAULT_QUOTE_DELIVERY_SMS),/preset changed/);
  assert.deepEqual(stale.events,['sync-draft']);
  const current=fixture({preset});
  await current.run(undefined,preset);
  assert.deepEqual(current.events,['sync-draft','email','issue','sync-issued','sms']);
  const emailOnly=fixture({preset});
  await emailOnly.run('',DEFAULT_QUOTE_DELIVERY_SMS);
  assert.ok(emailOnly.events.includes('email'));
});
