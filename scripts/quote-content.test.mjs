import test from 'node:test';import assert from 'node:assert/strict';
import {quoteContentRows,reorderQuoteContent,moveQuoteContent,addQuoteAttachments,withRoomHeadings} from '../src/lib/quoteContent.js';
import {quoteRevisionOverrides} from '../src/lib/projectWorkspace.js';
const q={id:'q',quoteNumber:'QT-TEST',lineItems:[{id:'a',location:'Office A',type:'Required',quantity:1,manualSellPrice:500},{id:'b',location:'Bedroom A',type:'Multiple Choice',choiceGroupId:'window',manualSellPrice:100},{id:'c',location:'Bedroom A',type:'Multiple Choice',choiceGroupId:'window',manualSellPrice:200}],textItems:[{id:'t',heading:'Installation notes',body:'Keep this text'}],documents:[{id:'d',path:'warranty.pdf',name:'Warranty'}]};
const keys=value=>quoteContentRows(value).map(row=>row.key);
test('legacy content is above totals and option groups remain one reorderable price block',()=>{
 assert.deepEqual(keys(q),['text:t','price:a','price:b','document:d']);assert.equal(quoteContentRows(q)[2].entry.items.length,2);
});
test('all kinds share one saved order and stale or repeated identities cannot lose content',()=>{
 const patch=reorderQuoteContent(q,['price:b','document:d','text:t','price:a','price:a','missing']);
 assert.deepEqual(keys({...q,...patch}),['price:b','document:d','text:t','price:a']);
 assert.equal(q.lineItems[0].manualSellPrice,500);assert.equal(patch.lineItems,undefined);assert.equal(patch.documents[0].path,'warranty.pdf');
 const reload=JSON.parse(JSON.stringify({...q,...patch}));assert.deepEqual(keys(reload),patch.contentOrder);
});
test('files attach beneath priced or text items, follow the parent, and can move independently',()=>{
 let next={...q,...addQuoteAttachments(q,[{id:'file',path:'fabric.pdf',name:'Fabric'}],'price:a')};
 assert.deepEqual(keys(next),['text:t','price:a','document:file','price:b','document:d']);
 next={...next,...moveQuoteContent(next,'price:a',1)};
 assert.deepEqual(keys(next),['text:t','price:b','price:a','document:file','document:d']);
 next={...next,...moveQuoteContent(next,'document:file',-1)};
 assert.equal(next.documents.find(d=>d.id==='file').attachedToKey,null);
 next={...next,...addQuoteAttachments(next,[{id:'care',path:'care.pdf'}],'text:t')};assert.equal(keys(next)[1],'document:care');
 next={...next,...moveQuoteContent(next,'text:t',1)};assert.equal(keys(next).indexOf('document:care'),keys(next).indexOf('text:t')+1);
});
test('revision remaps priced parents and order while retaining file and text identities',()=>{
 const source={...q,...addQuoteAttachments(q,[{id:'file',path:'fabric.pdf'}],'price:a')};let id=0;
 const revision={...source,...quoteRevisionOverrides(source,()=>`new${++id}`)};
 assert.equal(revision.documents.find(d=>d.id==='file').attachedToKey,'price:new1');
 assert.ok(keys(revision).includes('price:new1'));assert.ok(!keys(revision).includes('price:a'));
});

test('separate priced items at one opening each have their own attachment and drag target',()=>{
 const quote={lineItems:[{id:'blind',location:'Living A',type:'Required'},{id:'curtain',location:'Living A',type:'Required'}]};
 assert.deepEqual(keys(quote),['price:blind','price:curtain']);
 const next={...quote,...addQuoteAttachments(quote,[{id:'fabric',path:'fabric.pdf'}],'price:blind')};
 assert.deepEqual(keys(next),['price:blind','document:fabric','price:curtain']);
});

test('one heading per room follows the first item in saved order, with room-wide counts',()=>{
 const quote={lineItems:[{id:'a',location:'Living A',type:'Required'},{id:'b',location:'Living B',type:'Required'},{id:'c',location:'Dining',type:'Required'}],textItems:[{id:'t',heading:'Note'}],documents:[{id:'d',name:'Fabric'}],contentOrder:['price:b','text:t','price:c','document:d','price:a']};
 const rows=quoteContentRows(quote),prices=rows.filter(r=>r.kind==='price');
 assert.deepEqual(prices.map(r=>[r.key,r.showRoomHeading]),[['price:b',true],['price:c',true],['price:a',false]]);
 assert.equal(prices[0].roomEntries.length,2);
 assert.deepEqual(rows.map(r=>r.key),quote.contentOrder,'text and attachments retain their exact order');
 const reordered=quoteContentRows({...quote,contentOrder:['price:a','price:b','price:c']});
 assert.equal(reordered.find(r=>r.key==='price:a').showRoomHeading,true);assert.equal(reordered.find(r=>r.key==='price:b').showRoomHeading,false);
});
test('PDF rows, including older snapshots, get the same first-room-heading rule',()=>{
 const rows=withRoomHeadings([{kind:'text'},{kind:'price',room:'LIVING',itemIds:['a']},{kind:'document'},{kind:'price',room:'Living',itemIds:['b']},{kind:'price',room:'Dining',itemIds:['c']}]);
 assert.deepEqual(rows.filter(r=>r.kind==='price').map(r=>r.showRoomHeading),[true,false,true]);
 assert.deepEqual(rows.filter(r=>r.kind!=='price'),[{kind:'text'},{kind:'document'}]);
});
