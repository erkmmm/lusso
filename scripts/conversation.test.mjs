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

import { enquiryMessage, leadOwners, loadCustomerConversation, replyScope } from '../src/lib/customerConversation.js';
const primary = {id:'c',name:'Jane Customer',email:'jane@example.com',phone:'0400 111 222'};
const second = {id:'other',name:'Other Person',email:'jane@example.com',phone:'0400 999 888'};
const lead = {id:'lead-1',name:'Jane Customer',email:'Jane@example.com',message:'Please quote a blind',created_at:'2026-11-09T08:00:00Z'};
const jobs = [{id:'j',customerId:'c'},{id:'other-job',customerId:'other'}];
test('lead ownership requires an explicit association or two matching signals',()=> {
  assert.equal(leadOwners([primary,second],jobs,[lead],[]).get(lead.id)?.id,'c');
  assert.equal(leadOwners([primary,second],jobs,[{...lead,name:'Unrelated'}],[]).size,0);
  assert.equal(leadOwners([primary,second],jobs,[lead],[{job_id:'other-job',enquiry_id:lead.id}]).get(lead.id)?.id,'other');
  assert.equal(leadOwners([primary,second],jobs,[lead],[{customer_id:'c',enquiry_id:lead.id},{customer_id:'other',enquiry_id:lead.id}]).size,0);
  assert.equal(leadOwners([primary,{...primary,id:'duplicate'}],jobs,[lead],[]).size,0);
});
test('the initial lead appears only once, is not a sendable parent, and does not write a communication row',()=> {
  const web = enquiryMessage(lead,primary,true);
  assert.equal(web.channel,'web');
  assert.equal(web.subject,'Initial web enquiry');
  assert.equal(web.body,lead.message);
  assert.equal(mergeMessages([web],[web]).length,1);
  assert.deepEqual(replyScope([web],{channel:'email',messageId:web.id},'email',{customerId:'c',jobId:'j'}),
    {jobId:'j',customerId:'c',enquiryId:null});
});
test('reply inherits the original message routing, not the project the customer history was opened from',()=>{
  const m = {...email, enquiry_id:lead.id, originalCustomerId:null};
  const scope = replyScope([m],{channel:'email',messageId:m.id},'email',{customerId:'c',jobId:'not-the-origin'});
  assert.deepEqual(scope,{jobId:'j',customerId:null,enquiryId:lead.id,replyToId:m.id});
  assert.deepEqual(threadHeaders({...m,customer_id:null},{...scope,to:'jac@example.com'}),{'In-Reply-To':m.external_id,References:m.external_id});
  assert.equal(replyScope([m],{channel:'email',messageId:m.id},'sms',{jobId:'j2'}).replyToId,undefined);
});
test('shared loader returns lead, general, and multiple project rows, excluding unrelated customers',async ()=>{
  const rows = { communications:[
    {...email,id:'general',job_id:null,customer_id:'c'},
    {...sms,id:'job-only',job_id:'j',customer_id:null,jobs:{job_number:'LUS-123',customer_id:'c'}},
    {...email,id:'lead-reply',job_id:null,customer_id:null,enquiry_id:lead.id},
    {...email,id:'unrelated',job_id:'other-job',customer_id:'other',jobs:{customer_id:'other'}},
    {...email,id:'mismatched',job_id:'other-job',customer_id:'c',jobs:{customer_id:'other'}},
  ], web_enquiries:[lead] };
  const db = {from(table){
    let data=rows[table];
    return {
      select(){return this;},order(){return this;},
      eq(key,value){data=data.filter(row=>row[key]===value);return this;},
      is(key,value){data=data.filter(row=>(row[key]??null)===value);return this;},
      in(key,values){data=data.filter(row=>values.includes(row[key]));return this;},
      ilike(key,value){data=data.filter(row=>row[key]?.toLowerCase()===value.toLowerCase());return this;},
      async range(start,end){return {data:data.slice(start,end+1)};},
    };
  }};
  const got = await loadCustomerConversation(db,{customer:primary,customers:[primary,second],jobs});
  assert.deepEqual(got.map(m=>m.id),['enq-lead-1','general','lead-reply','job-only']);
  assert.equal(got.at(-1).jobs.job_number,'LUS-123');
});
