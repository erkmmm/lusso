import test from 'node:test';
import assert from 'node:assert/strict';
import {projectDisplayStatus,projectsWithQuoteStatus} from '../src/lib/projectLifecycle.js';
const job={id:'job-a',status:'Quoted'};
const now=Date.parse('2026-11-30');
const sent={id:'q1',jobId:job.id,status:'Sent',sentAt:'2026-11-29',expiryDate:'2026-12-21'};
const opened={...sent,status:'Viewed',firstOpenedAt:'2026-11-30'};
test('an actual open advances the displayed status without rewriting the job',()=>{
 assert.equal(projectDisplayStatus(job,[sent],now),'Quoted');
 assert.equal(projectDisplayStatus(job,[opened],now),'Quote viewed');
 assert.equal(projectDisplayStatus({...job,status:'Quote Required'},[opened],now),'Quote viewed');
 assert.equal(projectDisplayStatus(job,[{...sent,firstOpenedAt:'2026-11-30'}],now),'Quote viewed');
 assert.equal(job.status,'Quoted');
});
test('an unsent revision keeps the viewed stage, but a replacement sent revision must be opened',()=>{
 const rev={...sent,id:'q2',revisionInfo:{familyId:'q1',revision:2}};
 assert.equal(projectDisplayStatus(job,[opened,{...rev,status:'Draft',sentAt:null}],now),'Quote viewed');
 assert.equal(projectDisplayStatus(job,[opened,rev],now),'Quoted');
 assert.equal(projectDisplayStatus(job,[opened,{...rev,status:'Viewed'}],now),'Quote viewed');
});
test('expired, test, deleted, other-project and draft views do not qualify',()=>{
 for(const quote of [{...opened,status:'Declined'},{...opened,status:'Draft'},{...opened,expiryDate:'2026-11-25'},{...opened,title:'TEST quote'},{...opened,deletedAt:'2026-11-30'},{...opened,jobId:'elsewhere'}]){
  assert.equal(projectDisplayStatus(job,[quote],now),'Quoted');
 }
});
test('accepted and later-stage or closed jobs never move backwards',()=>{
 for(const status of ['Approved','Ordered','Received','Installation Booked','Installed','Rework','Completed','Cancelled','Lost']){
  assert.equal(projectDisplayStatus({...job,status},[opened],now),status);
 }
 assert.equal(projectDisplayStatus(job,[opened,{...opened,id:'other',status:'Accepted'}],now),'Quoted');
});
test('the list uses the same per-project status, without mutating source records',()=>{
 const active={...opened,expiryDate:null};
 assert.deepEqual(projectsWithQuoteStatus([job,{id:'b',status:'Measured'}],[active]).map(j=>j.status),['Quote viewed','Measured']);
 assert.equal(job.status,'Quoted');
});
