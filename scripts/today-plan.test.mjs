import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTodayAgenda,isTodayTest,isMyTodayWork,quoteViewingLabel,todayDay,tomorrowStart,planTodayItems,filterTodayItems,isTodayReminderHidden,todayItemFingerprint} from '../src/lib/todayPlan.js';
import {groupTodayByJob} from '../src/lib/workflowOverview.js';
const now=Date.parse('2026-12-03T01:00:00Z');
const identity={id:'staff',name:'Jett Example',email:'jett@example.test'};
test('My work uses explicit assignments and keeps unassigned work in All work',()=>{
 assert.equal(isMyTodayWork({assignedTo:'staff'},null,null,identity),true);
 assert.equal(isMyTodayWork({}, {assignedStaff:'Jett Example'},null,identity),true);
 assert.equal(isMyTodayWork({assignedTo:'someone else'},{assignedStaff:'Jett Example'},null,identity),false);
 assert.equal(isMyTodayWork({},null,null,identity),false);
 assert.equal(isMyTodayWork({},null,{assignedTo:'jett@example.test'},identity),true);
});
test('exclude explicit test/demo labels without excluding real names that contain similar letters',()=>{
 for(const row of [{title:'ZZ TEST — export check'},{quoteNumber:'DEMO-2041'},{name:'Example Person (demo)'},{isTest:true},{title:'TEST quote'}])assert.equal(isTodayTest(row),true);
 for(const row of [null,undefined,{name:'Testa Interiors'},{title:'Demolition curtains'},{title:'Bedroom'},{name:'Customer'}])assert.equal(isTodayTest(row),false);
});
test('viewed and imported quotes never contradict their viewing label',()=>{
 assert.equal(quoteViewingLabel({status:'Viewed',viewCount:0}),'Viewed');
 assert.equal(quoteViewingLabel({status:'Sent',quoteNumber:'QNT-55'}),'Viewing history unavailable');
 assert.equal(quoteViewingLabel({status:'Sent'}),'No view recorded');
 assert.equal(quoteViewingLabel({viewCount:2}),'Viewed · 2 recorded views');
});
test('agenda uses Brisbane day, excludes cancelled/test work, combines request/calendar duplicates and preserves separate visits',()=>{
 const jobs=[{id:'j',customerId:'c',status:'Ordered',assignedStaff:identity.name},{id:'test',customerId:'c',title:'TEST job'}];
 const customers=[{id:'c',name:'Alex Example'}];
 assert.equal(buildTodayAgenda({events:[{id:'test-linked',jobId:'hidden',startAt:'2026-12-03T01:00:00Z'}],jobs:[{id:'hidden',customerId:'test-customer'}],customers,now}).length,0);
 const event=(id,startAt,more={})=>({id,jobId:'j',eventType:'measure',startAt,...more});
 const events=[event('morning','2026-12-02T23:00:00Z'),event('later','2026-12-03T05:00:00Z',{eventType:'install'}),event('other','2026-12-03T06:00:00Z'),event('cancelled','2026-12-03T01:00:00Z',{status:'cancelled'}),event('test','2026-12-03T02:00:00Z',{jobId:'test'}),event('tomorrow','2026-12-03T15:00:00Z')];
 const requests=[{id:'r',jobId:'j',scheduledDate:'2026-12-03',status:'Accepted'}];
 const result=buildTodayAgenda({events,requests,jobs,customers,now,scope:'mine',identity});
 assert.deepEqual(result.map(r=>r.id),['event:morning','event:later','event:other']);
 assert.match(result[0].to,/event=morning/);
 assert.equal(buildTodayAgenda({events,requests,jobs,customers,now,scope:'mine',identity:{id:'other'}}).length,0);
 assert.equal(todayDay(new Date('2026-12-02T15:00:00Z')),'2026-12-03');
 assert.equal(tomorrowStart(now),Date.parse('2026-12-03T14:00:00Z'));
});
test('reply, due and waiting filters stay distinct from old undated backlog and keep every project action',()=>{
 const items=planTodayItems([
 {key:'messages',label:'Messages',items:[{id:'m',kind:'reply',title:'Alex',jobId:'j',action:'Review reply'}]},
 {key:'booking',label:'Ready to book',items:[{id:'b',jobId:'j',meta:'Waiting 50 days'}]},
 {key:'ordering',label:'Orders',items:[{id:'o',jobId:'j'}]},
 {key:'tasks',label:'To-dos',items:[{id:'old',dueDate:'2026-12-01'},{id:'today',dueDate:'2026-12-03'}]},
 {key:'quotes',label:'Quotes',items:[{id:'q',title:'Blair',meta:'QT-22'}]},
 ],'2026-12-03');
 assert.equal(items[0].kind,'reply');
 assert.deepEqual(filterTodayItems(items,{filter:'overdue'}).map(i=>i.id),['old']);
 assert.deepEqual(filterTodayItems(items,{filter:'today'}).map(i=>i.id),['today']);
 assert.equal(filterTodayItems(items,{filter:'waiting'}).length,1);
 assert.equal(filterTodayItems(items,{search:'blair qt-22'})[0].id,'q');
 const group=groupTodayByJob(items).find(g=>g.jobId==='j');assert.deepEqual(group.items.map(i=>i.id),['m','o','b']);
});
test('snoozing is per reminder and returns at local midnight; new details resurface reviewed work',()=>{
 const item={key:'quotes:q',id:'q',meta:'Sent · 3 days',to:'/quotes/q'};
 const overrides={[item.key]:{fingerprint:todayItemFingerprint(item),until:tomorrowStart(now)}};
 assert.equal(isTodayReminderHidden(item,overrides,now),true);
 assert.equal(isTodayReminderHidden(item,overrides,tomorrowStart(now)),false);
 overrides[item.key]={fingerprint:todayItemFingerprint(item),reviewed:true};
 assert.equal(isTodayReminderHidden(item,overrides,now),true);
 assert.equal(isTodayReminderHidden({...item,meta:'Viewed · 3 days'},overrides,now),false);
 assert.equal(isTodayReminderHidden({...item,key:'quotes:other'},overrides,now),false);
});
