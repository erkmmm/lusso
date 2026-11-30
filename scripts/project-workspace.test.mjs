import test from 'node:test';
import assert from 'node:assert/strict';
import {mapProjectDestination,quoteGroups,attachmentDrafts,quoteRevisionOverrides,projectNextAction,isTestQuote} from '../src/lib/projectWorkspace.js';
const job={id:'j',status:'Quoted'};
const sent={id:'sent',title:'Curtains',quoteNumber:'QT-1',status:'Sent',updatedAt:'2026-11-01',lineItems:[{id:'a',unitCostPrice:100},{id:'b',type:'Optional'}],selectedLineItemIds:['b']};
test('old editors return to the same project, while customer preview links stay public',()=>{
 for(const [path,section,key,value] of [
 ['/quotes/sent/edit','quote','quote','sent'],['/measure-sheets/s/openings','measurements','sheet','s'],
 ['/jobs/j/takeoff?page=4&opening=a','measurements','view','plan'],['/jobs/j/quote-assistant','quote','ai','1'],
 ['/measure-sheets/s/purchase-order','delivery','order','new'],['/purchase-orders/o','delivery','order','o']]){
 const url=new URL(mapProjectDestination('j',path),'https://example.com');assert.equal(url.pathname,'/jobs/j');assert.equal(url.searchParams.get('section'),section);assert.equal(url.searchParams.get(key),value);
 }
 assert.match(mapProjectDestination('j','/jobs/j?section=measurements&view=plan&planReturnSection=quote'),/view=plan.*planReturnSection=quote/);
 assert.equal(mapProjectDestination('j','/quotes/sent/preview'),'/quotes/sent/preview');
 assert.equal(mapProjectDestination('j','/jobs/other'),'/jobs/other');
 const plan=new URL(mapProjectDestination('j','/jobs/j/takeoff?page=4&opening=a'),'https://example.com');assert.equal(plan.searchParams.get('page'),'4');assert.equal(plan.searchParams.get('opening'),'a');
});
test('editing a saved supplier order keeps its reference and sheet in the project route',()=>{
 const reopen=new URL(mapProjectDestination('j','/measure-sheets/s/purchase-order?po=order-6'),'https://example.com');
 assert.deepEqual(Object.fromEntries(reopen.searchParams),{section:'delivery',delivery:'orders',order:'new',sheet:'s',po:'order-6'});
 const fresh=new URL(mapProjectDestination('j','/measure-sheets/s/purchase-order'),'https://example.com');
 assert.equal(fresh.searchParams.has('po'),false);
});
test('returning from an order explicitly clears the selected order without changing projects',()=>{
 const url=new URL(mapProjectDestination('j','/jobs/j?section=delivery&order='),'https://example.com');
 assert.equal(url.pathname,'/jobs/j');
 assert.deepEqual({...{delivery:'orders',order:'old'},...Object.fromEntries(url.searchParams)},
   {section:'delivery',delivery:'orders',order:''});
});
test('revision keeps prices and remaps the customer selection without changing the original',()=>{
 let i=0;const overrides=quoteRevisionOverrides(sent,()=>`new-${++i}`);
 assert.equal(overrides.version,2);assert.equal(overrides.title,'Curtains');assert.equal(overrides.revisionInfo.reference,'QT-1');assert.equal(overrides.quoteNumber,'QT-1-R2');assert.deepEqual(overrides.selectedLineItemIds,['new-2']);assert.equal(overrides.lineItems[0].unitCostPrice,100);
 assert.deepEqual(overrides.lineItems[0].quoteWorkflow,{familyId:'sent',parentQuoteId:'sent',revision:2});assert.equal(sent.lineItems[0].id,'a');assert.deepEqual(sent.selectedLineItemIds,['b']);
 const next=quoteRevisionOverrides({...sent,...overrides,id:'second',quoteNumber:'QT-2'},()=>`next-${++i}`);assert.equal(next.version,3);assert.equal(next.lineItems[0].quoteWorkflow.familyId,'sent');assert.equal(next.title,'Curtains');assert.equal(next.revisionInfo.reference,'QT-1');
});
test('test quotes and earlier revisions are visibly separated',()=>{
 const revised={...sent,...quoteRevisionOverrides(sent,()=> 'new'),id:'draft',status:'Draft'};
 const trial={...sent,id:'test',title:'TEST – Curtains',status:'Draft'};
 const groups=quoteGroups([sent,revised,trial]);assert.deepEqual(groups.drafts,[revised]);assert.deepEqual(groups.sent,[sent]);assert.deepEqual(groups.previous,[]);assert.deepEqual(groups.tests,[trial]);assert.equal(isTestQuote(trial),true);assert.equal(isTestQuote({...sent,title:'Testimonial curtains'}),false);
});
test('next actions target the real quote and ignore supplier test drafts',()=>{
 const trial={...sent,id:'test',title:'TEST Quote',status:'Draft',grandTotal:500};
 const next=projectNextAction(job,[],[sent,trial]);assert.equal(next.quoteId,'sent');assert.equal(next.label,'Review sent quote');
 assert.equal(projectNextAction(job,[],[trial]).section,'measurements');
 assert.equal(projectNextAction(job,[],[{...sent,status:'Accepted'}]).section,'delivery');
 const draft={...sent,id:'draft',status:'Draft',grandTotal:0};assert.equal(projectNextAction(job,[],[draft]).ai,true);
 draft.grandTotal=500;assert.equal(projectNextAction(job,[],[draft]).label,'Review draft quote');
});

test('delivery and closed stages take precedence over old draft quotes',()=>{
 const draft={...sent,status:'Draft',grandTotal:500};
 for(const status of ['Ordered','Received','Installed','Rework'])assert.equal(projectNextAction({...job,status},[],[draft]).section,'delivery');
 for(const status of ['Cancelled','Lost'])assert.equal(projectNextAction({...job,status},[],[draft]).section,'overview');
});

test('only unsent drafts can be removed and the sent family version becomes selected',async()=>{
 const {canDeleteDraftQuote,quoteAfterDraftDeletion}=await import('../src/lib/projectWorkspace.js');
 const revision={...sent,...quoteRevisionOverrides(sent,()=> 'copy'),id:'revision',status:'Draft',sentAt:null};
 assert.equal(canDeleteDraftQuote(revision),true);
 for(const patch of [{status:'Sent'},{status:'Viewed'},{status:'Accepted'},{sentAt:'sent'},{firstOpenedAt:'opened'},{acceptedAt:'accepted'},{deletedAt:'deleted'}])assert.equal(canDeleteDraftQuote({...revision,...patch}),false);
 assert.equal(quoteAfterDraftDeletion([revision,sent,{...sent,id:'other',updatedAt:'2099-01-01'}],revision),sent.id);
 assert.equal(quoteAfterDraftDeletion([revision],revision),'');
 assert.equal(sent.status,'Sent');
});

test('Documents chooses the working draft for the selected quote family and requires a choice when ambiguous',()=>{
 const sibling={...sent,id:'draft',status:'Draft',revisionInfo:{familyId:sent.id,revision:2}};
 const other={...sent,id:'other',status:'Draft'};
 const published={...sent,id:'published',status:'Sent'};
 const testQuote={...other,id:'test',title:'TEST — exclude'};
 const onceSent={...other,id:'reverted',status:'Draft',sentAt:'2026-11-20'};
 const deleted={...other,id:'deleted',deletedAt:'2026-11-20'};
 const quotes=[sent,sibling,other,published,testQuote,onceSent,deleted];
 assert.deepEqual(attachmentDrafts(quotes,sent.id),{drafts:[sibling,other],preferredId:sibling.id});
 assert.equal(attachmentDrafts(quotes,other.id).preferredId,other.id);
 assert.equal(attachmentDrafts(quotes,published.id).preferredId,'');
 assert.equal(attachmentDrafts([published,other],undefined).preferredId,other.id);
 assert.deepEqual(attachmentDrafts([published,testQuote],published.id),{drafts:[],preferredId:''});
});
