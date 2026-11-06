import test from 'node:test';import assert from 'node:assert/strict';
import{readTakeoffView,writeTakeoffView,validPlanView}from'../src/lib/takeoffViewState.js';
test('view state is isolated by project and malformed or unavailable storage is harmless',()=>{
 const memory=new Map();globalThis.sessionStorage={getItem:key=>memory.get(key),setItem:(key,value)=>memory.set(key,value)};
 try{
  writeTakeoffView('plan:one',{pageNumber:10,view:{scale:2,tx:-40,ty:80},specsOpen:true});
  writeTakeoffView('openings:one:plan',{sheetId:'sheet-one',activeId:'bedroom',scrollTop:450,expandedSpecs:['bedroom']});
  assert.equal(readTakeoffView('plan:one').pageNumber,10);assert.equal(readTakeoffView('openings:one:plan').scrollTop,450);assert.equal(readTakeoffView('plan:two'),null);
  memory.set('lusso.takeoff-view.v1:plan:two','{broken');assert.equal(readTakeoffView('plan:two'),null);
  globalThis.sessionStorage={getItem(){throw Error('blocked');},setItem(){throw Error('blocked');}};assert.equal(readTakeoffView('plan:one'),null);assert.doesNotThrow(()=>writeTakeoffView('plan:one',{}));
 }finally{delete globalThis.sessionStorage;}
 assert.equal(validPlanView({scale:2,tx:0,ty:-100}),true);assert.equal(Boolean(validPlanView({scale:0,tx:0,ty:0})),false);assert.equal(Boolean(validPlanView({scale:1,tx:NaN,ty:0})),false);
});
