import test from 'node:test';
import assert from 'node:assert/strict';
import {openingQuestionFields,filterOpeningLines} from '../src/lib/openingQuestions.js';
const complete={productNameSnapshot:'Curtain',widthMm:2000,dropMm:2400,fabricColour:'Kindness Platinum',operationRequest:'Manual',curtainLayers:'Sheer only',heading:'Reverse Pleat',trackType:'Fineline',measureSource:'plan'};
test('show actual missing fields, excluding completed specs and order-only checks',()=>{
 assert.deepEqual(openingQuestionFields(complete),[]);
 assert.deepEqual(openingQuestionFields({...complete,dropMm:'',fabricColour:''}),['dropMm','fabricColour']);
});
test('keep a field mounted while typing until the saved sheet catches up',()=>{
 const saved={...complete,fabricColour:''},editing={...saved,fabricColour:'K'};
 assert.deepEqual(openingQuestionFields(saved,editing),['fabricColour']);
 assert.deepEqual(openingQuestionFields(editing,editing),[]);
});
test('changing an answer exposes the additional price-affecting boxes without asking for known values again',()=>{
 const editing={...complete,operationRequest:'Manual and automated alternatives',manualTrackType:'Fineline',curtainLayers:'Separate sheer and blockout'};
 assert.deepEqual(openingQuestionFields({...complete,manualTrackType:'Fineline'},editing),['liningFabricColour','automatedTrackType']);
 const legacy={...complete,curtainLayers:'',liningMode:'separate',liningFabricColour:'Simplicity Off White'};
 assert.deepEqual(openingQuestionFields(legacy),[]);
});

test('explicit existing wand/manual product specifications do not create repeat questions',()=>{
 for(const product of ['Lusso Double Curtain Track — Wand Operation','Lusso Manual Reverse Pleat Sheer Curtain']){
  assert.deepEqual(openingQuestionFields({...complete,operationRequest:'',productNameSnapshot:product}),[]);
 }
 assert.deepEqual(openingQuestionFields({...complete,operationRequest:'',productNameSnapshot:'Curtain'}),['operationRequest']);
});

test('missing-measurements filter keeps the Ensuite mounted through every digit until save',()=>{
 const saved={...complete,id:'ensuite',location:'Ensuite',dropMm:''};
 const other={...complete,id:'other',location:'Bedroom'};
 for(const value of ['3','30','300','3000']){
  const editing={...saved,dropMm:value};
  assert.deepEqual(filterOpeningLines([editing,other],[saved,other],'Measurements').map(line=>line.id),['ensuite']);
  assert.deepEqual(openingQuestionFields(saved,editing),['dropMm']);
 }
 const finished={...saved,dropMm:3000};assert.deepEqual(filterOpeningLines([finished,other],[finished,other],'Measurements'),[]);
});
test('room filters keep renamed drafts visible until saved, without including unrelated rooms',()=>{
 const saved={...complete,id:'one',location:'Ensuite'},editing={...saved,location:'E'};
 assert.deepEqual(filterOpeningLines([editing],[saved],'ensuite'),[editing]);assert.deepEqual(filterOpeningLines([editing],[saved],'cinema'),[]);
});
