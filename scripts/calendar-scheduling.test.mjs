import {test} from 'node:test';
import assert from 'node:assert/strict';
import {attendeeIds,calendarClock,calendarParts,calendarTimes,conflictsFor,nextClock,searchCalendarJobs,proposeCalendarTime} from '../src/lib/calendarScheduling.js';

test('Brisbane visit time round-trips independent of local browser clock',()=>{
  const v=calendarTimes('2026-12-03','15:00','15:30',false);
  assert.deepEqual(v,{startAt:'2026-12-03T05:00:00.000Z',endAt:'2026-12-03T05:30:00.000Z'});
  assert.deepEqual(calendarParts(v.startAt),{date:'2026-12-03',time:'15:00'});
  assert.match(calendarClock(v.startAt),/3:00\s*pm/i);
  assert.deepEqual(calendarParts('2026-12-03T15:00:00'),{date:'2026-12-03',time:'15:00'});
});
test('all-day starts at local midnight and invalid schedules cannot save',()=>{
  const v=calendarTimes('2026-12-03','','',true);
  assert.deepEqual(calendarParts(v.startAt),{date:'2026-12-03',time:'00:00'});
  assert.equal(calendarTimes('2026-02-30','15:00','15:30',false),null);
  assert.equal(calendarTimes('2026-12-03','15:30','15:00',false),null);
  assert.equal(calendarTimes('2026-12-03','15:30','15:30',false),null);
  assert.equal(nextClock('23:45'),'23:59');
});
test('search matches project number, property and customer; excludes deleted jobs',()=>{
  const a={id:'a',jobNumber:'LUS-TEST-1',siteAddress:'2 Sample Road',customerId:'c1'};
  const b={id:'b',jobNumber:'LUS-TEST-2',customerId:'c2',deletedAt:'2026-12-02'};
  const names = new Map([['c1','Alex Fixture'],['c2','Riley Customer']]);
  assert.deepEqual(searchCalendarJobs([a,b],names,'FIXTURE sample',''),[a]);
  assert.deepEqual(searchCalendarJobs([a,b],names,'TEST-1',''),[a]);
  assert.deepEqual(searchCalendarJobs([a,b],names,'Riley',''),[]);
});
test('overlaps are limited to intersecting time and shared attendees',()=>{
  const times=calendarTimes('2026-12-03','15:00','15:30',false);
  const overlaps={id:'x',assignedTo:'a',assignees:['a','b'],...times};
  assert.deepEqual(attendeeIds(overlaps),['a','b']);
  assert.deepEqual(conflictsFor([overlaps,{...overlaps,id:'y',status:'cancelled'}],['b'],times),[overlaps]);
  assert.deepEqual(conflictsFor([overlaps],['a'],times,'x'),[]);
  assert.deepEqual(conflictsFor([overlaps],['a'],calendarTimes('2026-12-03','15:30','16:00',false)),[]);
});

test('timed appointment blocks keep minute precision and split overlapping lanes',async()=>{
  const {minuteOfDay,layoutCalendarBlocks}=await import('../src/lib/calendarTimeLayout.js');
  const entries=[{time:'10:15',endTime:'11:00'},{time:'10:30',endTime:'11:30'},{time:'12:00'}];
  assert.equal(minuteOfDay(entries[0].time),615);
  assert.deepEqual(layoutCalendarBlocks(entries).map(({start,end,lane,lanes})=>[start,end,lane,lanes]),[[615,660,0,2],[630,690,1,2],[720,750,0,1]]);
});

test('reviewing a move preserves duration and does not mutate the calendar entry',()=>{
 const original={id:'fixture',status:'scheduled',assignees:['staff'],...calendarTimes('2026-12-03','14:15','15:00',false)};
 const copy=JSON.stringify(original);
 assert.deepEqual(proposeCalendarTime(original,'2026-12-10','09:30'),calendarTimes('2026-12-10','09:30','10:15',false));
 assert.equal(proposeCalendarTime(original,'2026-12-10','23:30'),null);
 assert.equal(proposeCalendarTime(original,'2026-12-03','14:15'),null);
 assert.equal(proposeCalendarTime({...original,status:'completed'},'2026-12-10','09:30'),null);
 assert.equal(proposeCalendarTime({...original,allDay:true},'2026-12-10','09:30'),null);
 assert.equal(JSON.stringify(original),copy);
});
