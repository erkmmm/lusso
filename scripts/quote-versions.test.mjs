import test from 'node:test';import assert from 'node:assert/strict';
import {quoteVersion,quoteReference,reportingQuotes,quoteFamilies,sentVersion,workingVersion} from '../src/lib/quoteVersions.js';
import {quoteGroups,quoteRevisionOverrides} from '../src/lib/projectWorkspace.js';
const original={id:'root',jobId:'job',quoteNumber:'QT-9873',title:'Blinds',status:'Sent',createdAt:'2026-10-01',sentAt:'2026-10-03',grandTotal:1000,lineItems:[{id:'line',unitCostPrice:500}]};
const draft={...original,...quoteRevisionOverrides(original,()=> 'second-line'),id:'draft',status:'Draft',sentAt:null,createdAt:'2026-11-10',grandTotal:1200};
test('an original sent quote and an unsent amendment count as one opportunity at the sent price',()=>{
 const rows=reportingQuotes([original,draft]);assert.equal(rows.length,1);assert.equal(rows[0].grandTotal,1000);assert.equal(rows[0].id,'root');assert.equal(rows[0].createdAt,'2026-10-01');assert.equal(quoteReference(draft),'QT-9873');
});
test('sending the amendment replaces the current version while retaining the original in History',()=>{
 const sent={...draft,status:'Sent',sentAt:'2026-11-11'};const rows=reportingQuotes([original,sent]);assert.equal(rows.length,1);assert.equal(rows[0].grandTotal,1200);assert.equal(rows[0].createdAt,original.createdAt);
 const groups=quoteGroups([original,sent]);assert.deepEqual(groups.sent,[sent]);assert.deepEqual(groups.previous,[original]);assert.equal(original.grandTotal,1000);
});
test('accepted versions count once and retain the agreed sale while another amendment is being written',()=>{
 const accepted={...original,status:'Accepted',acceptedAt:'2026-10-04'};assert.equal(reportingQuotes([accepted,draft])[0].id,'root');
 const acceptedNew={...draft,status:'Accepted',acceptedAt:'2026-11-12'};assert.deepEqual(reportingQuotes([accepted,acceptedNew]).map(q=>q.id),['draft']);
});
test('different quotes on the same project remain separate and TEST/deleted records never enter reporting',()=>{
 const separate={...original,id:'other',quoteNumber:'QT-2000'};
 assert.equal(reportingQuotes([original,draft,separate,{...draft,id:'test',title:'TEST blinds'},{...draft,id:'deleted',deletedAt:'now'}]).length,2);
});
test('legacy revision metadata uses the original reference and supports empty new drafts',()=>{
 const legacy={...draft,revisionInfo:undefined,quoteNumber:'QT-9874',title:'Blinds [Revision 2 of QT-9873]'};
 assert.equal(quoteVersion(legacy).familyId,'root');assert.equal(quoteReference(legacy),'QT-9873');
 const empty={...draft,lineItems:[]};assert.equal(quoteVersion(empty).familyId,'root');assert.equal(quoteReference(empty),'QT-9873');
});
test('working draft and current customer version stay separately identifiable',()=>{
 const family=quoteFamilies([draft,original])[0];assert.equal(workingVersion(family).id,'draft');assert.equal(sentVersion(family).id,'root');
 assert.deepEqual(quoteGroups([original,draft]).drafts,[draft]);assert.deepEqual(quoteGroups([original,draft]).sent,[original]);
});
