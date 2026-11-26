import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {addQuoteAttachments, quoteContentRows} from '../src/lib/quoteContent.js';

const source=readFileSync(new URL('../src/pages/QuoteBuilder.jsx',import.meta.url),'utf8');
const body=source.slice(source.indexOf('  const uploadContentAttachments='),source.indexOf('  const renderSupplement='));

test('attachment upload updates the working draft and retains it in quote content order',async()=>{
 let draft={id:'quote',lineItems:[],documents:[]};const states=[];const notices=[];
 const run=vm.runInNewContext(`${body}\nuploadContentAttachments`,{
   form:draft, attachmentInput:{current:{value:'chosen'}}, attachmentTarget:{current:null},
   setUploadingAttachment:value=>states.push(value), setForm:update=>{draft=update(draft);},
   uploadQuoteDoc:async(quoteId,file)=>{assert.equal(quoteId,'quote');return {id:'doc',name:file.name,path:'fictional/doc.txt'};},
   addQuoteAttachments,showToast:(kind,message)=>notices.push({kind,message}),
 });
 await run([{name:'Fictional file'}]);
 assert.deepEqual(states,[true,false]);
 assert.equal(draft.documents[0].name,'Fictional file');
 assert.deepEqual(quoteContentRows(draft).map(row=>row.key),['document:doc']);
 assert.deepEqual(notices,[{kind:'success',message:'Attached to the draft. Save to keep it.'}]);
});
