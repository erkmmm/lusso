import test from 'node:test';
import assert from 'node:assert/strict';
import {arrangeOpenings,arrangePlan,measureOpening,moveOpeningOrder,duplicateOpening,resizedOpeningPatches} from '../src/lib/planOpeningActions.js';
const lines=[{id:'a',location:'Living',fabricColour:'Chosen sheer',widthMm:1200,dropMm:2400,takeoffItemId:'i',takeoffGroup:'item:i'}, {id:'b',location:'Bedroom',fabricColour:'Chosen blockout',takeoffGroup:'Bedroom'},{id:'c',location:'Office'}];
test('room order keeps all openings, all specs and stable ids, including ones absent from the order list',()=>{
 const result=arrangeOpenings(lines,{orderIds:['c','a']});assert.deepEqual(result.map(l=>l.id),['c','a','b']);assert.equal(result[1].fabricColour,'Chosen sheer');assert.equal(result[1].sortOrder,1);assert.equal(lines[0].sortOrder,undefined);
 assert.throws(()=>arrangeOpenings(lines,{orderIds:['a','a']}));assert.throws(()=>arrangeOpenings(lines,{removedIds:['foreign']}));
});
test('deletion removes exactly the selected item and its marks, retaining other products and dimensions',()=>{
 const plan={items:[{id:'i'},{id:'other'}],measurements:[{id:'w',itemId:'i'},{id:'h',itemId:'i'},{id:'keep',itemId:'other'}]};
 const result=arrangePlan(plan,[lines[0]],[lines[1],lines[2]],[lines[2],lines[1]],[]);
 assert.deepEqual(result.items,[{id:'other'}]);assert.deepEqual(result.measurements,[{id:'keep',itemId:'other'}]);assert.equal(plan.items.length,2);
 const duplicate={...lines[0],id:'alternative'};assert.equal(arrangePlan(plan,[lines[0]],[duplicate],[duplicate],[]).items.length,2);
});
test('legacy loose dimensions delete together without touching another room',()=>{
 const plan={items:[],measurements:[{id:'bw'},{id:'bh'},{id:'ow'}]};
 const rows=[{key:'Bedroom',measurementIds:['bw','bh']},{key:'Office',measurementIds:['ow']}];
 assert.deepEqual(arrangePlan(plan,[lines[1]],[lines[2]],[lines[2]],rows).measurements,[{id:'ow'}]);
});
test('deleting one bay facet excludes only that facet, preserving the remaining bay',()=>{
 const a={id:'a',takeoffGroup:'item:bay#0',takeoffItemId:'bay'},b={id:'b',takeoffGroup:'item:bay#1',takeoffItemId:'bay'};
 const rows=[{key:a.takeoffGroup,itemId:'bay'},{key:b.takeoffGroup,itemId:'bay'}];
 const result=arrangePlan({items:[{id:'bay'}],measurements:[{id:'w',itemId:'bay'}]},[a],[b],[b],rows);
 assert.deepEqual(result.items[0].excludedSegments,[0]);assert.equal(result.measurements.length,1);
});
test('remeasuring replaces only the selected dimension on the same item, without duplicating the product',()=>{
 const plan={items:[{id:'i',sheetLineId:'a'},{id:'other'}],measurements:[{id:'old',tag:'Width',itemId:'i',lengthMm:1200},{id:'height',tag:'Drop',itemId:'i',lengthMm:2400}]};
 const m={id:'new',pageNumber:2,lengthMm:1800,points:[{x:0,y:0},{x:100,y:0}]};
 const result=measureOpening(plan,lines[0],m,{itemId:'unused'});
 assert.deepEqual(result.takeoff.items.map(i=>i.id),['i','other']);assert.equal(result.patch.widthMm,1800);assert.equal(result.patch.measureSource,'plan');assert.equal(result.patch.dropMm,undefined);
 assert.deepEqual(result.takeoff.measurements.map(m=>m.id),['height','new']);assert.equal({...lines[0],...result.patch}.fabricColour,'Chosen sheer');
 const drop=measureOpening(result.takeoff,{...lines[0],...result.patch},{...m,id:'drop',lengthMm:2500},{dimension:'drop'});
 assert.equal(drop.patch.dropMm,2500);assert.equal(drop.patch.widthMm,undefined);assert.equal(drop.takeoff.items.length,2);
});
test('legacy room measurements migrate to a linked item; confirmed site sizes become review proposals',()=>{
 const m={id:'new',pageNumber:3,lengthMm:1900};
 const result=measureOpening({items:[],measurements:[{id:'old',tag:'Width',lengthMm:1000},{id:'drop',tag:'Drop',lengthMm:2400}]},lines[1],m,{itemId:'linked',sourceRow:{measurementIds:['old','drop']}});
 assert.equal(result.takeoff.items[0].sheetLineId,'b');assert.ok(result.takeoff.measurements.every(m=>m.itemId==='linked'));assert.equal(result.takeoff.measurements.length,2);
 const site=measureOpening({items:[],measurements:[]},{...lines[0],measureSource:'site'},m,{itemId:'linked'});
 assert.equal(site.patch.widthMm,undefined);assert.equal(site.patch.pendingPlanChanges.widthMm.value,1900);
 assert.throws(()=>measureOpening({items:[]},lines[0],{lengthMm:0},{itemId:'x'}));
});

test('bulk removal removes selected linked and loose openings while retaining unselected rooms and shared items',()=>{
 const original=[...lines,{...lines[0],id:'alternative',location:'Alternate Living'}];
 const remaining=arrangeOpenings(original,{removedIds:['a','b']});
 assert.deepEqual(remaining.map(l=>l.id),['c','alternative']);
 const plan={items:[{id:'i'},{id:'office'}],measurements:[{id:'living',itemId:'i'},{id:'bed-width'},{id:'bed-drop'},{id:'office-width',itemId:'office'}]};
 const rows=[{key:'Bedroom',measurementIds:['bed-width','bed-drop']}];
 const result=arrangePlan(plan,original.slice(0,2),remaining,remaining,rows);
 assert.deepEqual(result.measurements.map(m=>m.id),['living','office-width']);
 assert.equal(result.items.length,2);assert.equal(remaining[1].fabricColour,'Chosen sheer');
 const empty=arrangeOpenings(original,{removedIds:original.map(l=>l.id)});
 const cleared=arrangePlan(plan,original,empty,empty,rows);
 assert.equal(empty.length,0);assert.deepEqual(cleared.items.map(i=>i.id),['office']);assert.deepEqual(cleared.measurements.map(m=>m.id),['office-width']);
});

test('drag order moves before or after a visible room without losing hidden rooms or changing the source',()=>{
 const order=['living','hidden','bedroom','office'];
 assert.deepEqual(moveOpeningOrder(order,'office','living'),['office','living','hidden','bedroom']);
 assert.deepEqual(moveOpeningOrder(order,'living','bedroom',true),['hidden','bedroom','living','office']);
 assert.deepEqual(moveOpeningOrder(order,'office','bedroom',true),order);
 assert.deepEqual(moveOpeningOrder(order,'missing','living'),order);
 assert.deepEqual(order,['living','hidden','bedroom','office']);
});

test('duplicates keep dimensions and specs but detach plan marks, choice groups and site confirmation',()=>{
 const line={...lines[0],measureSource:'site',checkMeasuredAt:'yesterday',choiceGroupId:'choice',photoPaths:['original.jpg'],makeSizeCalculation:{inputs:{rawWidthMm:1200},reviewed:true}};
 const copy=duplicateOpening(line,{id:'copy',location:'Living B'});
 assert.equal(copy.widthMm,1200);assert.equal(copy.dropMm,2400);assert.equal(copy.fabricColour,'Chosen sheer');assert.equal(copy.id,'copy');
 assert.equal(copy.takeoffItemId,undefined);assert.equal(copy.takeoffGroup,undefined);assert.equal(copy.choiceGroupId,undefined);assert.equal(copy.checkMeasuredAt,undefined);assert.equal(copy.photoPaths,undefined);assert.equal(copy.measureSource,'plan');assert.equal(copy.makeSizeCalculation.reviewed,false);
 copy.makeSizeCalculation.inputs.rawWidthMm=2000;assert.equal(line.makeSizeCalculation.inputs.rawWidthMm,1200);
});

test('resize previews replace only the dragged provisional dimension and protect confirmed site sizes',()=>{
 const original={...lines[0],measureSource:'plan',planWidthMm:1200,pendingPlanChanges:{widthMm:{value:1250}}};
 const rows=[{key:'item:i',itemId:'i',sheetLineId:'a',widthMm:1900,dropMm:2400}];
 const width=resizedOpeningPatches([original,lines[2]],rows,{id:'w',itemId:'i',tag:'Width',lengthMm:1900});
 assert.equal(width.a.widthMm,1900);assert.equal(width.a.dropMm,undefined);assert.equal(width.c,undefined);assert.equal(original.widthMm,1200);assert.equal(width.a.pendingPlanChanges.widthMm,undefined);
 const drop=resizedOpeningPatches([original],rows,{id:'d',itemId:'i',tag:'Drop',lengthMm:2600});assert.equal(drop.a.dropMm,2600);assert.equal(drop.a.widthMm,undefined);
 const site=resizedOpeningPatches([{...original,measureSource:'site'}],rows,{id:'w',itemId:'i',tag:'Width',lengthMm:1900});assert.equal(site.a.widthMm,undefined);assert.equal(site.a.pendingPlanChanges.widthMm.value,1900);
 assert.deepEqual(resizedOpeningPatches([original],rows,{id:'h',itemId:'i',tag:'Height',lengthMm:3000}),{});
});
