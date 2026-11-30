import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPricingHandoff,findWorkingDraft,gptLineIssues,gptPricingBlock,isWorkingDraft,projectOpeningsPath,quoteSupplier,revisionChanged} from '../src/lib/lussoGptQuote.js';

const revision='2026-11-30T01:23:00.000Z';
const job={id:'job-1',jobNumber:'LUS-1',customerId:'secret-customer'};
const roll={id:'roller-1',location:'Bedroom',productNameSnapshot:'Roller Blind',widthMm:1200,dropMm:1500,quantity:2,fabricColour:'Vibe White',control:'Chain',unitCostPrice:'',labourCost:'',sourceMeasureSheetItemId:'o1',pendingPlanChanges:{},lussoGpt:{sheetId:'sheet-1',sheetRevision:revision}};
const paid={...roll,id:'paid',location:'Living',unitCostPrice:150,labourCost:60};
const quote={jobId:job.id,id:'staff-draft-1',status:'Draft',quoteNumber:'QT-1',updatedAt:revision,publicToken:'private-public-token',lineItems:[roll,paid]};
const sheet={id:'sheet-1',updatedAt:revision,lineItems:[{id:'o1'}]};
const origin='https://app.lusso.com.au';

test('handoff lists only incomplete lines and uses staff links, not the token or customer contact',()=>{
 const prompt=buildPricingHandoff({job,quote,sheet,origin,request:'keep the selected fabric'});
 assert.match(prompt,/QT-1 for project LUS-1/);assert.match(prompt,/section=quote&view=cards&mode=review&quote=staff-draft-1/);
 assert.match(prompt,/Measure sheet: .*section=measurements/);assert.match(prompt,/1200 W × 1500 D mm/);
 assert.match(prompt,/BUZ · Skins2Go.*supplier price, installation labour/);
 assert.match(prompt,/Leave already priced lines alone: Living \[paid\]/);
 assert.doesNotMatch(prompt,/private-public-token|secret-customer|Living \|/);
 assert.match(prompt,/Do not send the quote, email or text anyone, or place an order/);
 assert.match(prompt,/keep the selected fabric/);
});
test('labour-only, supply-only, and known sell overrides never authorise repricing',()=>{
 assert.deepEqual(gptLineIssues({...paid,labourCost:''})[0].issues,['installation labour']);
 assert.equal(gptLineIssues({...paid,labourCost:''})[0].protectedPrice,true);
 assert.deepEqual(gptLineIssues({...paid,labourCost:0}),[]);
 assert.deepEqual(gptLineIssues({...roll,manualSellPrice:300,labourCost:60}),[]);
 assert.deepEqual(gptLineIssues({...roll,widthMm:0,control:'',quantity:0})[0].issues,['supplier price','width','manual or motorised operation','quantity','installation labour']);
 assert.deepEqual(gptLineIssues({...paid,scopePlaceholder:true,pendingPlanChanges:{width:true}})[0].issues,['opening scope']);
});
test('only working drafts are eligible, and ambiguous matches never pick a winner',()=>{
 assert.equal(findWorkingDraft([quote],sheet.id)?.id,quote.id);
 assert.equal(findWorkingDraft([quote,{...quote,id:'another'}],sheet.id),null);
 assert.equal(findWorkingDraft([quote],sheet.id,'other'),null);
 assert.equal(findWorkingDraft([{...quote,lineItems:[{...roll,lussoGpt:null}]}],sheet.id,'',sheet.lineItems)?.id,quote.id);
 for (const bad of [{...quote,status:'Sent'},{...quote,deletedAt:revision},{...quote,title:'TEST draft'},{...quote,firstOpenedAt:revision}]) {
   assert.equal(isWorkingDraft(bad),false);assert.equal(buildPricingHandoff({job,quote:bad,sheet,origin}),'');
 }
 assert.equal(buildPricingHandoff({job:{id:'wrong'},quote,sheet,origin}),'');
});
test('changed or missing source is explicit; equivalent timestamps are the same revision',()=>{
 assert.equal(revisionChanged(quote,{...sheet,updatedAt:'2026-11-30T01:23:00+00:00'}),false);
 assert.equal(revisionChanged(quote,null),true);
 assert.match(buildPricingHandoff({job,quote,sheet:{...sheet,updatedAt:'2026-11-30T02:00:00Z'},origin}),/STOP before editing/);
 assert.match(projectOpeningsPath(job.id,sheet.id),/section=measurements&view=cards/);
});
test('send guard applies only to incomplete assistant drafts, never unrelated legacy quotes',()=>{
 assert.match(gptPricingBlock(quote),/Bedroom/);
 assert.equal(gptPricingBlock({...quote,lineItems:[paid]}),'');
 assert.equal(gptPricingBlock({...quote,lineItems:[{...roll,lussoGpt:null}]}),'');
 assert.equal(quoteSupplier({productNameSnapshot:'Phantom Executive Screen'}),'Phantom Screens');
 assert.equal(quoteSupplier({productNameSnapshot:'Outdoor roller door'}),'Confirm supplier');
 assert.equal(quoteSupplier({productNameSnapshot:'S-Fold Curtain'}),'FHA');
 assert.equal(quoteSupplier({productNameSnapshot:'Roller Blind',supplier:'Verosol'}),'Verosol');
});
