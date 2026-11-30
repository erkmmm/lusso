import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {parseISO} from 'date-fns';
import {QUOTE_VIEWED_PROJECT_STATUS} from '../src/lib/projectLifecycle.js';
const store = readFileSync(new URL('../src/store/data.js', import.meta.url), 'utf8');
const closed = vm.runInNewContext(store.match(/export const CLOSED_JOB_STATUSES = (\[[^;]+\]);/)[1]);
const source = readFileSync(new URL('../src/lib/dashboardOverview.js', import.meta.url), 'utf8');
const {activeWorkStages, upcomingWork} = vm.runInNewContext(
  source.replace(/^import .+;\n/gm, '').replace(/export /g, '') + '\n({activeWorkStages,upcomingWork})',
  {Date,parseISO,QUOTE_VIEWED_PROJECT_STATUS,isJobOpen:job=>!!job && !closed.includes(job.status)},
);
const now = new Date(2026, 10, 10, 12);
const jobs = [{id:'visible', status:'Measure Booked'}, {id:'done',status:'Completed'}, {id:'removed',status:'Ordered',deletedAt:'yes'}];
test('active work excludes completed, lost, cancelled and deleted records without losing unknown active stages', () => {
  const result = activeWorkStages([...jobs,{id:'lost',status:'Lost'},{id:'cancelled',status:'Cancelled'},{id:'future',status:'New active stage'},{id:'approval',status:'Awaiting Approval'}]);
  assert.equal(result.total,3);
  assert.equal(result.stages.find(s=>s.key==='decision').jobs.length,1);
  assert.equal(result.stages.find(s=>s.key==='other').jobs[0].id,'future');
  assert.equal(result.stages.reduce((sum,s)=>sum+s.jobs.length,0),3);
});
test('agenda respects visible projects, cancellations, invalid dates and the local seven-day window', () => {
  const events=[
    {id:'today',jobId:'visible',startAt:'2026-11-10T09:00:00'},
    {id:'end',jobId:'visible',startAt:'2026-11-17T00:00:00'},
    {id:'hidden',jobId:'other-person',startAt:'2026-11-11T09:00:00'},
    {id:'done',jobId:'done',startAt:'2026-11-11T09:00:00'},
    {id:'cancel',jobId:'visible',status:'Cancelled',startAt:'2026-11-11T09:00:00'},
    {id:'deleted',jobId:'removed',startAt:'2026-11-11T09:00:00'},
    {id:'bad',jobId:'visible',startAt:'bad'},
    {id:'later',jobId:'visible',startAt:'2026-11-16T23:59:00'},
  ];
  assert.deepEqual(Array.from(upcomingWork(jobs,events,[],now),e=>e.id),['event:today','event:later']);
});
test('installation visits deduplicate on the local calendar date and proposed visits remain labelled', () => {
  const events=[{id:'booked',jobId:'visible',eventType:'install',startAt:'2026-11-10T23:30:00Z'}];
  const requests=[{id:'same',jobId:'visible',proposedDate:'2026-11-11',status:'Accepted'},{id:'proposal',jobId:'visible',proposedDate:'2026-11-12',status:'Sent'},{id:'declined',jobId:'visible',proposedDate:'2026-11-13',status:'Declined'}];
  const result=upcomingWork(jobs,events,requests,now);
  assert.equal(result.length,2);
  assert.equal(result[1].id,'request:proposal');
  assert.equal(result[1].tentative,true);
  assert.equal(result[1].timeUnset,true);
});

test('viewed quotes stay in the With customer dashboard stage',()=>{
 const result=activeWorkStages([{id:'viewed',status:QUOTE_VIEWED_PROJECT_STATUS}]);
 assert.equal(result.stages.find(s=>s.key==='decision').jobs[0].id,'viewed');
});
