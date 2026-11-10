import test from 'node:test';
import assert from 'node:assert/strict';
import { replyTarget, mergeMessages } from '../src/lib/conversation.js';
import { threadHeaders } from '../supabase/functions/send-communication/threadHeaders.js';
const email = { id:'e', channel:'email', direction:'inbound', from_address:'Jac <jac@example.com>', subject:'Our blinds', created_at:'2026-11-10T01:00:00Z', external_id:'<original@example.com>', job_id:'j', customer_id:'c' };
const sms = { id:'s', channel:'sms', direction:'inbound', from_address:'+61400111222', created_at:'2026-11-10T02:00:00Z' };
test('reply defaults to latest received channel, not last outbound or call', () => {
 const target=replyTarget([email,sms,{channel:'call',direction:'inbound'},{channel:'email',direction:'outbound'}],null);
 assert.equal(target.channel,'sms'); assert.equal(target.to,sms.from_address);
});
test('selected message replies to original sender with one Re prefix', () => {
 assert.deepEqual(replyTarget([email,sms],'e'),{channel:'email',to:'jac@example.com',subject:'Re: Our blinds',messageId:'e'});
 assert.equal(replyTarget([{...email,subject:'Re: Our blinds'}],'e').subject,'Re: Our blinds');
});
test('new conversation uses available contact and calls never become send channels',()=>{
 assert.equal(replyTarget([{channel:'call',direction:'inbound'}],null,{email:'c@example.com'}).channel,'email');
});
test('poll, realtime and send echo merge into chronological unique messages',()=>{
 assert.deepEqual(mergeMessages([sms,email],[{...email,read_at:'now'}]).map(m=>m.id),['e','s']);
 assert.equal(mergeMessages([email],[{...email,read_at:'now'}])[0].read_at,'now');
});
test('email replies carry RFC threading headers only to original recipient',()=>{
 const context={jobId:'j',customerId:'c',to:'jac@example.com'};
 assert.deepEqual(threadHeaders(email,context),{'In-Reply-To':email.external_id,References:email.external_id});
 assert.deepEqual(threadHeaders(email,{...context,to:'someone@example.com'}),{});
 assert.deepEqual(threadHeaders({...email,external_id:'provider-uuid'},context),{});
 assert.deepEqual(threadHeaders({...email,external_id:'<bad@example.com>\r\nBcc:x'},context),{});
 assert.throws(()=>threadHeaders(email,{...context,jobId:'other'}));
});
