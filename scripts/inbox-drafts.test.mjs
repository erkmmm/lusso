import test from 'node:test';import assert from 'node:assert/strict';
import {createInboxDraftStore,draftConversation,inboxDraftKey,restoreDraftConversation} from '../src/lib/inboxDrafts.js';
const storage=()=>{const data=new Map();return {getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};};
const payload=body=>({form:{body,subject:'Test',channel:'email',target:{to:'fiction@example.invalid',messageId:'message',channel:'email'}},context:{key:'c',customerId:'c',customerName:'Fictional customer'}});
function api(){const rows=new Map();return {rows,client:{from:table=>{assert.equal(table,'inbox_drafts');const q={select:()=>q,eq:()=>q,order:()=>q,range:async()=>({data:[...rows.values()]}),upsert:record=>({select:()=>({single:async()=>{const row={...record,updated_at:new Date().toISOString()};rows.set(record.thread_key,row);return {data:row};}})})};return q;}}};}
test('local drafts survive leaving, reload and failed cloud saves, separately for each account',async()=>{
 const disk=storage();const a=createInboxDraftStore({ownerId:'a',client:{from:()=>({upsert:()=>({select:()=>({single:async()=>({error:true})})})})},storage:disk});
 a.save('customer:c',payload('Unsent reply'));await a.flush();assert.match(a.status('customer:c'),/sync needed/);a.dispose();
 const restored=createInboxDraftStore({ownerId:'a',storage:disk});assert.equal(restored.get('customer:c').payload.form.body,'Unsent reply');
 assert.equal(createInboxDraftStore({ownerId:'b',storage:disk}).list().length,0);restored.dispose();
});
test('a second device restores cloud drafts including recipient and subject; discard tombstones do not resurrect them',async()=>{
 const cloud=api();const a=createInboxDraftStore({ownerId:'a',client:cloud.client,storage:storage()});a.save('customer:c',payload('Draft'));await a.flush();
 const b=createInboxDraftStore({ownerId:'a',client:cloud.client,storage:storage()});await b.refresh();assert.deepEqual(b.get('customer:c').payload.form,payload('Draft').form);
 a.remove('customer:c');await a.flush();await b.refresh();assert.equal(b.list().length,0);assert.equal(cloud.rows.get('customer:c').payload,null);a.dispose();b.dispose();
});
test('a late acknowledgement never clears a newer edit and queued writes finish with the newest body',async()=>{
 let release;let count=0;const sent=[];
 const client={from:()=>({upsert:record=>({select:()=>({single:async()=>{sent.push(record.payload.form.body);if(count++===0)await new Promise(r=>{release=r});return {data:{...record,updated_at:new Date().toISOString()}};}})})})};
 const a=createInboxDraftStore({ownerId:'a',client,storage:storage()});a.save('c',payload('First'));const running=a.flush();a.save('c',payload('Latest'));release();await running;assert.equal(a.get('c').payload.form.body,'Latest');assert.equal(a.get('c').pending,false);assert.deepEqual(sent,['First','Latest']);a.dispose();
});
test('remote refresh cannot overwrite local unsynced writing',async()=>{
 const cloud=api();cloud.rows.set('c',{owner_id:'a',thread_key:'c',payload:payload('Remote'),updated_at:'2099-01-01'});
 const a=createInboxDraftStore({ownerId:'a',client:cloud.client,storage:storage()});a.save('c',payload('Local'));await a.refresh();assert.equal(a.get('c').payload.form.body,'Local');a.dispose();
});
test('draft navigation context excludes message history and distinguishes leads and customers',()=>{
 const conv={key:'c',customerId:'c',customerName:'Fiction',messages:[{body:'Private historical message'}]};assert.equal(inboxDraftKey(conv),'customer:c');const context=draftConversation(conv);assert.equal(context.messages,undefined);
 assert.equal(restoreDraftConversation({payload:{context,form:payload('Draft').form},updated_at:'2026-12-02'}).messages.length,0);assert.equal(inboxDraftKey({isWebLead:true,enquiry:{id:'l'}}),'lead:l');
});
test('sending an earlier snapshot must not clear typing or another device’s newer draft',async()=>{
 const {sentDraftUnchanged}=await import('../src/lib/inboxDrafts.js');
 const form=payload('Reply').form,snapshot={form:JSON.stringify(form),editId:'first'};
 assert.equal(sentDraftUnchanged(snapshot,form,{edit_id:'first'}),true);
 assert.equal(sentDraftUnchanged(snapshot,{...form,body:'New typing'},{edit_id:'first'}),false);
 assert.equal(sentDraftUnchanged(snapshot,form,{edit_id:'different-device'}),false);
});
test('opening a different explicit reply target preserves draft text but uses the selected recipient',async()=>{
 const {restoreInboxDraftForm}=await import('../src/lib/inboxDrafts.js');
 const saved=payload('Unsent draft').form;const initial={body:'',subject:'New subject',channel:'sms',focusId:'new-message',target:{messageId:'new-message',to:'0412345678',channel:'sms'}};
 const form=restoreInboxDraftForm(initial,saved);assert.equal(form.body,'Unsent draft');assert.equal(form.target.to,'0412345678');assert.equal(form.subject,'New subject');
 assert.equal(restoreInboxDraftForm({...initial,focusId:''},saved).target.to,'fiction@example.invalid');
});
test('legacy drafts switching channels cannot inherit a recipient from the wrong channel',async()=>{
 const {restoreInboxDraftForm}=await import('../src/lib/inboxDrafts.js');
 const initial={body:'',channel:'email',recipient:'client@example.invalid',target:{channel:'email',to:'client@example.invalid'}};
 const saved={body:'Unsent SMS',channel:'sms',target:initial.target};
 assert.equal(restoreInboxDraftForm(initial,saved,{customerPhone:'0412345678'}).recipient,'0412345678');
 assert.equal(restoreInboxDraftForm(initial,saved).recipient,'');
 assert.equal(restoreInboxDraftForm(initial,{...saved,recipient:'0411111111'},{customerPhone:'0412345678'}).recipient,'0411111111');
});
test('Enter adds email paragraphs; only a deliberate non-composing SMS Enter sends',async()=>{
 const {sendInboxOnEnter}=await import('../src/lib/inboxDrafts.js');const event={key:'Enter',shiftKey:false};
 assert.equal(sendInboxOnEnter(event,'email'),false);assert.equal(sendInboxOnEnter(event,'sms'),true);assert.equal(sendInboxOnEnter({...event,shiftKey:true},'sms'),false);assert.equal(sendInboxOnEnter({...event,nativeEvent:{isComposing:true}},'sms'),false);
});
test('cloud read failures are distinguishable from an empty draft list',async()=>{
 const client={from:()=>{const q={select:()=>q,eq:()=>q,order:()=>q,range:async()=>({error:true})};return q;}};
 const a=createInboxDraftStore({ownerId:'a',client,storage:storage()});assert.equal(a.ready(),false);await a.refresh();assert.equal(a.ready(),true);assert.match(a.warning(),/could not be synced/);assert.deepEqual(a.list(),[]);a.dispose();
});
