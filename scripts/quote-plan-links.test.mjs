import test from 'node:test';
import assert from 'node:assert/strict';
import {indexQuotePlanItems, quotePlanItems, retainQuotePlanLinks} from '../src/lib/quotePlanLinks.js';
import {alignWidthMarks, resolveSnap} from '../src/lib/takeoffGeometry.js';

test('legacy plan keeps matching a renamed quote line and carries the stable link into re-capture', () => {
  const original = {id:'line-a',location:'Window West'};
  const entry = {key:'item:opening-a',label:'Window West'};
  const snapshot = {takeoffId:'plan',schedule:[entry]};
  const renamed = {...original,location:'Bedroom window'};
  const stored = retainQuotePlanLinks(snapshot,[renamed],{planSnapshot:snapshot,lineItems:[original]});
  const recaptured = retainQuotePlanLinks(snapshot,[renamed],{planSnapshot:stored,lineItems:[renamed]});
  assert.deepEqual(quotePlanItems(recaptured.schedule[0],indexQuotePlanItems([renamed])),[renamed]);
});

test('source opening distinguishes same-named windows and includes both operation choices', () => {
  const manual = {id:'a',location:'Bedroom',openingId:'west'};
  const motor = {id:'b',location:'Bedroom',sourceMeasureSheetItemId:'west'};
  const other = {id:'c',location:'Bedroom',measureSheetLineItemId:'east'};
  const entry = {label:'Bedroom',sheetOpeningIds:['west']};
  const quoteLines = [manual,motor,other];
  const saved = retainQuotePlanLinks({schedule:[entry]},quoteLines);
  assert.deepEqual(quotePlanItems(saved.schedule[0],indexQuotePlanItems(quoteLines)),[manual,motor]);
  assert.deepEqual(quotePlanItems(saved.schedule[0],indexQuotePlanItems([other])),[]);
  assert.deepEqual(quotePlanItems({label:'Bedroom'},indexQuotePlanItems(quoteLines)),quoteLines);
});

test('aligning two roof rows preserves both jambs of every width and leaves curved marks alone', () => {
  const width = (id,x,y,skew=0) => ({id,tag:'Width',points:[{x,y},{x:x+110,y:y+skew}]});
  const arc = {...width('curve',0,40,2),kind:'arc'};
  const result = alignWidthMarks([width('a',0,100,8),width('b',110,103),width('c',0,240),width('d',110,242,2),arc]);
  assert.deepEqual(result.get('a'),[{x:0,y:103.5},{x:110,y:103.5}]);
  assert.deepEqual(result.get('b'),[{x:110,y:103.5},{x:220,y:103.5}]);
  assert.deepEqual(result.get('c'),[{x:0,y:241.5},{x:110,y:241.5}]);
  assert.equal(result.has('curve'),false);
});

test('end-point snapping can land at a jamb without breaking an explicit straight-line lock', () => {
  const candidate = {x:99,y:7};
  const endpoint = {id:'nearby',x1:100,y1:9,x2:160,y2:9};
  const options = {anchor:{x:0,y:0},measurements:[endpoint]};
  assert.deepEqual(resolveSnap(candidate,options),{x:100,y:9,snapped:'endpoint'});
  assert.deepEqual(resolveSnap(candidate,{...options,forceOrtho:true}),{x:100,y:0,snapped:'ortho'});
});
