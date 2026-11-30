import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {measureSheetSource,hasUncheckedPlanSize} from '../src/lib/measureSheetSource.js';
const data=readFileSync(new URL('../src/store/data.js',import.meta.url),'utf8');
const impl=data.match(/export const orderGate = [\s\S]*?\n};/)[0];
const orderGate=vm.runInNewContext(impl.replace('export ','')+'\norderGate',{hasUncheckedPlanSize,isPlanEstimate:line=>line.source==='takeoff' && line.measureSource!=='site' || !!line.planRevisionReview});
test('explicit choices persist independently of the legacy line flags',()=>{
 const lines=[{source:'takeoff',measureSource:'plan'}];
 assert.equal(measureSheetSource({lineItems:[]}), '');
 assert.equal(measureSheetSource({lineItems:lines}), 'plan');
 assert.equal(measureSheetSource({lineItems:[{source:'takeoff',measureSource:'site'}]}),'plan');
 assert.equal(measureSheetSource({measurementSource:'customer',lineItems:lines}),'customer');
 assert.equal(measureSheetSource({measurementSource:'lusso',lineItems:lines}),'lusso');
});
test('order gate flags manual plan sizes, even without individual takeoff lines',()=>{
 const manual={widthMm:900,dropMm:2400};
 const site={...manual,measureSource:'site'};
 const pending={...manual,source:'takeoff'};
 assert.equal(orderGate([manual,site],{measurementSource:'plan'}).count,1);
 assert.equal(orderGate([manual,site],{measurementSource:'lusso'}).count,0);
 assert.equal(orderGate([pending],{measurementSource:'customer'}).count,1);
 assert.equal(orderGate([pending,manual],{lineItems:[pending,manual]}).count,1);
 assert.equal(orderGate([{...site,planRevisionReview:true}],{measurementSource:'plan'}).count,1);
 assert.equal(orderGate([{}],{measurementSource:'plan'}).count,0);
});
