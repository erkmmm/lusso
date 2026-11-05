import test from 'node:test';
import assert from 'node:assert/strict';
import {projectReminderFilter} from '../src/lib/workflowOverview.js';
test('lost projects never contribute quotes, expired quotes, tasks or installation reminders',()=>{
 const jobs=[{id:'lost',status:'Lost'},{id:'open',status:'Quoted'},{id:'cancelled',status:'Cancelled'}];
 const keep=projectReminderFilter(jobs);
 for(const status of ['Draft','Waiting','Sent','Viewed','Expired','Accepted']){
  assert.equal(keep({jobId:'lost',status}),false);
  assert.equal(keep({jobId:'open',status}),true);
 }
 assert.equal(keep({jobId:'lost',dueDate:'2026-11-05'}),false);
 assert.equal(keep({jobId:'cancelled',status:'Sent'}),false);
 assert.equal(keep({jobId:'open',deletedAt:'then'}),false);
 assert.equal(keep({jobId:'missing',status:'Sent'}),true);
 assert.equal(keep({customerId:'customer',dueDate:'2026-11-05'}),true);
});
test('changing Lost back to an active status restores reminders without altering stored history',()=>{
 const job={id:'j',status:'Lost'},quote={id:'q',jobId:'j',status:'Expired',expiryDate:'2026-11-01'};
 const history=JSON.stringify(quote);
 assert.deepEqual([quote].filter(projectReminderFilter([job])),[]);
 assert.deepEqual([quote].filter(projectReminderFilter([{...job,status:'Quoted'}])),[quote]);
 assert.equal(JSON.stringify(quote),history);
});
