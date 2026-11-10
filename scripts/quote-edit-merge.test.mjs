import test from 'node:test';import assert from 'node:assert/strict';
import {quoteEditSnapshot,mergeQuoteEdits,quoteConflictLabel} from '../src/lib/quoteEditMerge.js';
const baseline={id:'q',title:'Original',status:'Draft',lineItems:[{id:'a',location:'Living',unitCostPrice:100,labourCost:60},{id:'b',location:'Bedroom',quantity:1}],documents:[{id:'pdf',path:'old.pdf'}],updatedAt:'before'};
test('tracking and timestamp changes preserve typed content without a false conflict',()=>{
 const current={...baseline,updatedAt:'after',viewCount:3,contactEmail:'staff@example.com'};
 const result=mergeQuoteEdits(quoteEditSnapshot(baseline),{...baseline,title:'My edit'},current);
 assert.equal(result.conflicts.length,0);assert.equal(result.quote.title,'My edit');assert.equal(result.quote.viewCount,3);assert.equal(result.quote.contactEmail,'staff@example.com');
});
test('nonoverlapping item edits merge and keep saved lifecycle fields',()=>{
 const mine={...baseline,lineItems:baseline.lineItems.map(l=>l.id==='a'?{...l,unitCostPrice:120}:l)};
 const current={...baseline,status:'Accepted',acceptedAt:'now',lineItems:baseline.lineItems.map(l=>l.id==='b'?{...l,quantity:2}:l)};
 const result=mergeQuoteEdits(quoteEditSnapshot(baseline),mine,current);assert.equal(result.conflicts.length,0);
 assert.equal(result.quote.lineItems[0].unitCostPrice,120);assert.equal(result.quote.lineItems[1].quantity,2);assert.equal(result.quote.status,'Accepted');assert.equal(result.quote.acceptedAt,'now');
});
test('same-field conflicts require review; keep-mine changes only disputed values',()=>{
 const mine={...baseline,lineItems:baseline.lineItems.map(l=>l.id==='a'?{...l,unitCostPrice:150}:l)};
 const current={...baseline,lineItems:baseline.lineItems.map(l=>l.id==='a'?{...l,unitCostPrice:130,labourCost:75}:l)};
 const review=mergeQuoteEdits(quoteEditSnapshot(baseline),mine,current);assert.equal(review.conflicts.length,1);
 assert.equal(quoteConflictLabel(review.conflicts[0],mine,current),'Quote items · Living · Material cost');
 const resolved=mergeQuoteEdits(quoteEditSnapshot(baseline),mine,current,'mine').quote;assert.equal(resolved.lineItems[0].unitCostPrice,150);assert.equal(resolved.lineItems[0].labourCost,75);
 assert.equal(mergeQuoteEdits(quoteEditSnapshot(baseline),mine,current,'saved').quote.lineItems[0].unitCostPrice,130);
});
test('concurrent additions, deliberate removals and ordering keep stable identities',()=>{
 const mine={...baseline,lineItems:[baseline.lineItems[1],baseline.lineItems[0],{id:'c',location:'Office'}]};
 const current={...baseline,lineItems:[...baseline.lineItems,{id:'d',location:'Dining'}]};
 const result=mergeQuoteEdits(quoteEditSnapshot(baseline),mine,current);assert.equal(result.conflicts.length,1,'both appended an item, so the intended order needs review');
 assert.deepEqual(new Set(result.quote.lineItems.map(l=>l.id)),new Set(['a','b','c','d']));
 const removed=mergeQuoteEdits(quoteEditSnapshot(baseline),{...baseline,lineItems:[baseline.lineItems[0]]},baseline);assert.deepEqual(removed.quote.lineItems.map(l=>l.id),['a']);
});
test('legacy recovery without a source snapshot never silently overwrites differing values',()=>{
 const edited={...baseline,title:'Unsaved title'};const review=mergeQuoteEdits(null,edited,baseline);
 assert.equal(review.conflicts.length,1);assert.equal(review.conflicts[0].path[0],'title');
});
