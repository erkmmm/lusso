import test from 'node:test';
import assert from 'node:assert/strict';
import {changeQuoteOption,alternativeMembers,quoteOptionValue,updateAlternativeField,removeQuoteAlternative} from '../src/lib/quoteAlternatives.js';
import {quoteSections,quoteSelectionProgress,unansweredChoices} from '../src/lib/quoteSections.js';
import {effectiveSelectedIds} from '../src/lib/quoteSelection.js';
import {quoteLineFieldChange} from '../src/lib/quoteBuilderItems.js';
import {quoteContentRows} from '../src/lib/quoteContent.js';

const line = (id,location,type='Optional',extra={}) => ({id,location,type,customName:id,quantity:2,unitCostPrice:100,labourCost:20,marginPercent:40,widthMm:2000,dropMm:2400,description:'Preserve this',...extra});
const fixture = () => ({lineItems:[line('crank','Deck - Crank'),line('motor','Deck - Motorised'),line('remote','General'),line('blind','Study','Required')],selectedLineItemIds:[],documents:[{id:'brochure'}],textItems:[{id:'terms',body:'Keep these terms'}],contentOrder:['price:crank','text:terms','price:motor','price:remote','document:brochure']});
const link = (q,id='motor',target='crank') => changeQuoteOption(q,id,`alternative:${target}`,'linked-alternatives-test');
const groups = q => quoteSections(q.lineItems).flatMap(r=>r.entries).flatMap(e=>e.blocks).filter(b=>b.kind==='choice');

test('different room labels become one customer decision with both names and prices intact',()=>{
  const before=fixture(),q=link(before);
  assert.deepEqual(groups(q).map(b=>b.items.map(i=>i.id)),[['crank','motor']]);
  assert.equal(groups(q)[0].eyebrow,'Choose one');
  assert.deepEqual(quoteSelectionProgress(quoteSections(q.lineItems),['motor']),{choicesMade:1,choiceCount:1,extrasAdded:0,extraCount:1});
  for(const [i,item] of q.lineItems.entries()) for(const field of ['id','customName','quantity','unitCostPrice','labourCost','marginPercent','widthMm','dropMm','description']) assert.equal(item[field],before.lineItems[i][field],field);
  assert.equal(before.lineItems[1].type,'Optional');
  assert.equal(quoteOptionValue(q.lineItems,q.lineItems[1]),'alternative:crank');
});
test('linking preserves documents and text in the actual customer content pipeline',()=>{
  const q=link(fixture()),rows=quoteContentRows(q);
  assert.deepEqual(rows.filter(r=>r.kind==='price').flatMap(r=>r.entry.items.map(i=>i.id)),['crank','motor','remote','blind']);
  assert.equal(rows.filter(r=>r.kind==='text').length,1);
  assert.equal(rows.filter(r=>r.kind==='document').length,1);
});
test('a third item joins the chosen existing group, leaving a separate same-name room group alone',()=>{
  let q=link(fixture());q.lineItems.push(line('fabric','Different'),line('other','Other','Multiple Choice',{choiceGroupId:'linked-alternatives-test'}));
  q=link(q,'fabric','motor');
  assert.deepEqual(alternativeMembers(q.lineItems,'crank').map(i=>i.id),['crank','motor','fabric']);
  assert.equal(q.lineItems.find(i=>i.id==='other').location,'Other');
});
test('legacy unnamed groups with explicit window letters remain a single target group',()=>{
  const q=link({lineItems:[line('a','Bedroom A','Multiple Choice'),line('b','Bedroom A','Multiple Choice'),line('c','Bedroom B','Multiple Choice'),line('d','Elsewhere')],selectedLineItemIds:[]},'d','a');
  assert.deepEqual(alternativeMembers(q.lineItems,'a').map(i=>i.id),['a','b','d']);
  assert.equal(alternativeMembers(q.lineItems,'c').length,1);
});
test('a required target stays included by default and the resulting decision requires an answer',()=>{
  const q=link({lineItems:[line('crank','Deck','Required'),line('motor','Other')],selectedLineItemIds:[]});
  assert.deepEqual(effectiveSelectedIds(q.lineItems,[]),['crank']);
  assert.equal(unansweredChoices(quoteSections(q.lineItems),[]).length,1);
  assert.equal(unansweredChoices(quoteSections(q.lineItems),['motor']).length,0);
  assert.deepEqual(effectiveSelectedIds(q.lineItems,['motor']),['motor']);
});
test('required source also remains the default when linked to an optional target',()=>{
  const q=link({lineItems:[line('crank','Deck'),line('motor','Other','Required')],selectedLineItemIds:[]});
  assert.deepEqual(effectiveSelectedIds(q.lineItems,[]),['motor']);
});
test('joining two selected extras keeps only the target selected, without changing other selections',()=>{
  const q=link({...fixture(),selectedLineItemIds:['crank','motor','remote']});
  assert.deepEqual(q.selectedLineItemIds,['crank','remote']);
});
test('only one default survives linking and changing the default clears the other',()=>{
  let q=fixture();q.lineItems=q.lineItems.map(i=>({...i,preselected:true}));q=link(q);
  assert.deepEqual(effectiveSelectedIds(q.lineItems,[]).filter(id=>['motor','crank'].includes(id)),['crank']);
  q=updateAlternativeField(q,'motor','preselected',true,quoteLineFieldChange);
  assert.deepEqual(effectiveSelectedIds(q.lineItems,[]).filter(id=>['motor','crank'].includes(id)),['motor']);
});
test('editing either linked room keeps the whole decision together, without touching other rooms',()=>{
  const q=updateAlternativeField(link(fixture()),'motor','location','Patio',quoteLineFieldChange);
  assert.deepEqual(q.lineItems.map(i=>i.location),['Patio','Patio','General','Study']);
  assert.equal(groups(q).length,1);
});
test('turning off required applies to the group and pricing edits still use the existing margin rule',()=>{
  let q=link(fixture());q=updateAlternativeField(q,'motor','choiceRequired',true,quoteLineFieldChange);
  assert.equal(groups(q)[0].required,true);
  q=updateAlternativeField(q,'crank','choiceRequired',false,quoteLineFieldChange);
  assert.equal(groups(q)[0].required,false);
  q.lineItems[0].manualSellPrice=999;
  q=updateAlternativeField(q,'crank','marginPercent',50,quoteLineFieldChange);
  assert.equal(q.lineItems[0].manualSellPrice,'');assert.equal(q.lineItems[1].marginPercent,40);
});
test('detaching or deleting an option restores the remaining original optional line, with no phantom choice',()=>{
  const q=link(fixture());
  for(const next of [changeQuoteOption(q,'motor','Required'),removeQuoteAlternative(q,'motor')]) {
    assert.equal(groups(next).length,0);assert.equal(next.lineItems[0].type,'Optional');
    assert.equal(next.lineItems[0].choiceGroupId,null);
  }
});
test('moving between groups does not leave a one-option decision behind',()=>{
  let q=link(fixture());q.lineItems.push(line('new','New'));
  q=link(q,'motor','new');
  assert.equal(q.lineItems[0].type,'Optional');
  assert.deepEqual(groups(q).map(b=>b.items.map(i=>i.id)),[['motor','new']]);
});
test('deleting from a three-way group keeps its other two alternatives intact',()=>{
  let q=link(fixture());q.lineItems.push(line('third','Other'));q=link(q,'third','crank');q=removeQuoteAlternative(q,'motor');
  assert.deepEqual(groups(q).map(b=>b.items.map(i=>i.id)),[['crank','third']]);
});
test('JSON save and reload retain automatic grouping and room synchronization',()=>{
  const q=JSON.parse(JSON.stringify(link(fixture())));
  assert.deepEqual(alternativeMembers(q.lineItems,'motor').map(i=>i.id),['crank','motor']);
  assert.equal(groups(updateAlternativeField(q,'crank','location','Saved room',quoteLineFieldChange)).length,1);
});
test('invalid targets, accessories and repeated selection never change the quote',()=>{
  const q=fixture();q.lineItems.push(line('part','Deck','Part'));
  for(const [id,target] of [['motor','missing'],['motor','motor'],['motor','part'],['part','motor']]) assert.equal(link(q,id,target),q);
  assert.equal(changeQuoteOption(q,'motor','unlinked'),q);
  const linked=link(q);assert.equal(link(linked),linked);
});
test('opening legacy groups keeps their names and flags; opting out repairs a remaining singleton',()=>{
  const q={lineItems:[line('a','Room','Multiple Choice',{choiceGroupId:'motor-upgrade',preselected:true,choiceRequired:true}),line('b','Room','Multiple Choice',{choiceGroupId:'motor-upgrade'})],selectedLineItemIds:['a']};
  assert.equal(quoteOptionValue(q.lineItems,q.lineItems[0]),'alternative:b');
  assert.equal(groups(q)[0].eyebrow,'Choose one — motor upgrade');
  const next=changeQuoteOption(q,'b','Optional');
  assert.equal(next.lineItems[0].type,'Required');assert.deepEqual(next.selectedLineItemIds,[]);
  assert.equal(q.lineItems[0].type,'Multiple Choice');
});
