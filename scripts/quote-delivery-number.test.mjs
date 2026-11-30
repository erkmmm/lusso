import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {gptPricingBlock} from '../src/lib/lussoGptQuote.js';
const source=readFileSync(new URL('../src/lib/quoteDelivery.js',import.meta.url),'utf8').replace(/^import[\s\S]*?;$/gm,'').replace(/\bexport /g,'');
function fixture(fail=false,incomplete=false){
 let quote={id:'test',customerId:'customer',quoteNumber:'QT-9872',status:'Draft',lineItems:incomplete?[{id:'opening',location:'Living',quantity:1,lussoGpt:{sheetId:'measure'}}]:[]};const sent=[];
 const ctx={gptPricingBlock,isTestQuote:()=>false,getQuote:()=>quote,getCustomer:()=>({id:'customer',email:'test@example.com'}),getMessagePresets:()=>({}),
  syncNow:async()=>{if(fail)return {errors:['Could not reserve a number']};quote={...quote,quoteNumber:'QT-10001',revisionInfo:{reference:'QT-10001'}};return {errors:[]};},
  sendQuoteEmail:async q=>{sent.push(q);return {};},recordQuoteContact(){},sendQuote:()=>{quote={...quote,status:'Sent'};},addQuoteActivity(){},addActivity(){},
 };
 vm.runInNewContext(source+'\nglobalThis.deliver=deliverQuote;',ctx);
 return {deliver:()=>ctx.deliver('test'),sent};
}
test('sending outside the builder waits for online numbering and uses the confirmed identity',async()=>{
 const f=fixture();await f.deliver();assert.equal(f.sent.length,1);assert.equal(f.sent[0].quoteNumber,'QT-10001');
});
test('sending outside the builder stops before email if numbering or cloud confirmation fails',async()=>{
 const f=fixture(true);await assert.rejects(f.deliver(),/reserve a number/);assert.equal(f.sent.length,0);
});
test('incomplete Lusso GPT drafts cannot send even outside the editor',async()=>{
 const f=fixture(false,true);await assert.rejects(f.deliver(),/Finish reviewing.*Living/);assert.equal(f.sent.length,0);
});
