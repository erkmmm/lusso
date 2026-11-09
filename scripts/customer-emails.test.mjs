import test from 'node:test';
import assert from 'node:assert/strict';
import {customerEmailFields, customerQuoteCc, customerEmailAddresses} from '../src/lib/customerEmails.js';
import {onRequestPost} from '../functions/api/send-quote.js';

test('legacy contacts, multiple addresses and duplicate primary/CC addresses are preserved correctly', () => {
  assert.deepEqual(customerEmailFields({email:' primary@example.com ',secondaryEmail:' second@example.com '}),
    {email:'primary@example.com',secondaryEmail:'second@example.com'});
  assert.deepEqual(customerQuoteCc({email:'primary@example.com',secondaryEmail:'second@example.com; third@example.com\nSECOND@example.com, PRIMARY@example.com'}),
    ['second@example.com','third@example.com']);
  assert.deepEqual(customerEmailFields({email:'',secondaryEmail:' \n '}),{email:'',secondaryEmail:''});
  assert.deepEqual(customerQuoteCc({email:'primary@example.com',secondaryEmail:''}),[]);
});

test('invalid recipients and CC-only customer records fail clearly', () => {
  for (const value of ['wrong','a@example.com\r\nBcc:other@example.com']) {
    assert.throws(()=>customerEmailFields({email:'primary@example.com',secondaryEmail:value}),/Check this email/);
  }
  assert.throws(()=>customerEmailFields({email:'a@example.com, b@example.com'}),/one valid primary/);
  assert.throws(()=>customerEmailFields({secondaryEmail:'second@example.com'}),/primary email address first/);
});

test('quote send, resend and follow-up request paths pass every unique CC to the provider and log them', async t => {
  const sends=[], logs=[];
  t.mock.method(globalThis,'fetch',async (url,init) => {
    if(url.endsWith('/auth/v1/user'))return Response.json({id:'staff-test',email:'jett@lusso.com.au'});
    if(url.includes('/rest/v1/profiles?'))return Response.json([{status:'active'}]);
    if(url.includes('/rest/v1/quotes?'))return Response.json([{id:'quote-test'}]);
    if(url==='https://api.resend.com/emails'){sends.push(JSON.parse(init.body));return Response.json({id:'email-test'});}
    if(url.endsWith('/rest/v1/communications')){logs.push(JSON.parse(init.body));return new Response(null,{status:201});}
    throw new Error('Unexpected network call: '+url);
  });
  const invoke = (customer,followUp=false) => onRequestPost({
    env:{SUPABASE_URL:'https://database.test',SUPABASE_ANON_KEY:'test-only',RESEND_API_KEY:'test-only'},
    request:new Request('https://app.test/api/send-quote',{method:'POST',headers:{Authorization:'Bearer test-session','Content-Type':'application/json'},
      body:JSON.stringify({quote:{id:'quote-test',quoteNumber:'TEST',publicToken:'test-token'},customer,followUp})}),
  });
  const customer={id:'customer-test',name:'Test',email:' primary@example.com ',secondaryEmail:'second@example.com; third@example.com, SECOND@example.com, PRIMARY@example.com'};
  for(const followUp of [false,false,true]) {
    const response=await invoke(customer,followUp);
    assert.equal(response.status,200);
    assert.deepEqual(sends.at(-1).to,['primary@example.com']);
    assert.deepEqual(sends.at(-1).cc,['second@example.com','third@example.com']);
    assert.match(logs.at(-1).body,/copied to second@example.com, third@example.com/);
    assert.equal(sends.at(-1).subject.startsWith('Following up'),followUp);
  }
  assert.equal((await invoke({...customer,secondaryEmail:'second@example.com, invalid'})).status,400);
  assert.equal((await invoke({...customer,email:'  ',secondaryEmail:''})).status,400);
  assert.equal(sends.length,3,'invalid addresses must never reach the provider');
});

test('client quote lists every profile address once, with primary first and legacy separators supported', () => {
  assert.deepEqual(customerEmailAddresses({email:' primary@example.com ',secondaryEmail:'second@example.com; third@example.com\nPRIMARY@example.com, SECOND@example.com'}),
    ['primary@example.com','second@example.com','third@example.com']);
  assert.deepEqual(customerEmailAddresses(),[]);
  assert.deepEqual(customerEmailAddresses({email:'only@example.com'}),['only@example.com']);
  assert.deepEqual(customerEmailAddresses({secondaryEmail:'second@example.com'}),['second@example.com']);
});
