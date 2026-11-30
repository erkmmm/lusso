import test from 'node:test';
import assert from 'node:assert/strict';
import {getWork,looksLikePriority,priorityReply,projectDetails,rankWork,workspaceSearch} from '../supabase/functions/lusso-gpt/workspace.ts';
import {lussoChatPath,splitLussoChatLinks} from '../src/lib/lussoChatLinks.js';
const id=(n)=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const now=new Date('2026-11-29T23:30:00Z');
const me={id:id(101),name:'Jett'};
const job={id:id(1),job_number:'LUS-100',title:'Sample job',status:'Measured',quote_due_date:'2026-11-30',assigned_to_profile:me.id};
const fake={id:id(2),job_number:'LUS-6277',title:'ZZ TEST — rollout',status:'Measured',quote_due_date:'2026-11-23'};
const closed={id:id(3),job_number:'LUS-102',title:'Old job',status:'Completed'};
const sentJob={id:id(4),job_number:'LUS-104',title:'Existing job',status:'Quoted'};
const held={id:id(5),job_number:'LUS-105',title:'Recent follow-up',status:'Quoted'};
const empty={jobs:[],tasks:[],installs:[],messages:[],leads:[],quotes:[]};

test('recognises priority requests with no selected project',()=>{
 for(const msg of ["What should I do right now?",'What’s next?', 'What should we focus on?', 'Prioritize my day'])assert.equal(looksLikePriority(msg),true,msg);
 for(const msg of ['What did we quote for Ada?', 'Look up project LUS-214'])assert.equal(looksLikePriority(msg),false,msg);
});
test('rank uses Brisbane day and grounds priorities in facts, excluding demo and closed work',()=>{
 const items=rankWork({...empty,jobs:[job,fake,closed,sentJob,held],
  tasks:[{title:'Own overdue',job_id:job.id,assigned_to:me.id,due_date:'2026-11-29',priority:'high'},
   {title:'Future',due_date:'2026-12-04'},{title:'Completed',due_date:'2026-11-01',completed_at:'2026-11-05'},
   {title:'Closed follow-up',job_id:closed.id,due_date:'2026-11-28'}],
  installs:[{title:'Install today',event_type:'install',start_at:'2026-11-29T22:00:00Z',job_id:job.id}],
  messages:[{subject:'New supplier reply',direction:'inbound',job_id:job.id},{subject:'Read',direction:'inbound',read_at:'2026-11-27'},{subject:'Demo',direction:'inbound',job_id:fake.id}],
  leads:[{id:id(40),interest:'ZipScreen',status:'new',suburb:'Bundall'}],
  quotes:[{id:id(72),job_id:sentJob.id,status:'Sent',quote_number:'QT-72',sent_at:'2026-11-23T03:00:00Z'},
   {id:id(73),job_id:held.id,status:'Viewed',quote_number:'QT-73',sent_at:'2026-11-23T03:00:00Z',last_follow_up_at:'2026-11-29T03:00:00Z'},
   {id:id(71),job_id:sentJob.id,status:'Sent',quote_number:'QT-71',sent_at:'2026-11-20T03:00:00Z'}]},
  me,now);
 assert.equal(items[0].kind,'calendar');
 assert.equal(items[1].title,'Own overdue');
 assert.ok(items.some(x=>x.kind==='quote due'&&x.detail.includes('2026-11-30')));
 assert.ok(items.some(x=>x.kind==='follow-up'&&x.title.includes('QT-72')));
 assert.equal(items.filter(x=>x.kind==='follow-up').length,1);
 assert.doesNotMatch(JSON.stringify(items),/ZZ TEST|Closed follow-up|Future|Completed|Read|QT-71|QT-73/);
 assert.match(priorityReply({items,warnings:['Inbox'],day:'2026-11-30'}),/Couldn’t check: Inbox/);
});
function clientFor(data={}){
 const calls=[];
 const client={from(table){
  const query={table,chain:[]};calls.push(query);
  const q={then(resolve){resolve(data[table]||{data:[],error:null})}};
  for(const fn of ['select','is','in','eq','or','order','limit','gte','lte','lt','not'])q[fn]=(...args)=>{query.chain.push([fn,...args]);return q;};
  return q;
 }};
 return [client,calls];
}
test('search uses only allowlisted read queries, sanitises terms and links exact records',async()=>{
 const [client,calls]=clientFor({quotes:{data:[{id:id(10),job_id:id(1),quote_number:'QT-123',status:'Sent'}]}});
 const r=await workspaceSearch(client,{kind:'quotes',query:'QT-123,%)'});
 assert.deepEqual(r.results.map(x=>x.path),['/jobs/'+id(1)+'?section=quote&mode=review&quote='+id(10)]);
 assert.deepEqual(calls[0].chain.find(c=>c[0]==='or'),['or','title.ilike.%QT-123%,quote_number.ilike.%QT-123%']);
 assert.equal(calls[0].chain.some(c=>c[0]==='select'&&c[1].includes('public_token')),false);
 assert.ok((await workspaceSearch(client,{kind:'profiles',query:'secret'})).error);
 assert.ok((await projectDetails(client,{job_id:'not a UUID'})).error);
});
test('an inaccessible project returns no linked records and partial source failures are disclosed',async()=>{
 const [client,calls]=clientFor({tasks:{error:'forbidden'},jobs:{data:[]}});
 const r=await projectDetails(client,{job_id:id(1),include:'inbox'});
 assert.ok(r.error);assert.deepEqual(calls.map(x=>x.table),['jobs']);
 const work=await getWork(client,me,now);
 assert.deepEqual(work.warnings,['To-dos']);assert.match(priorityReply(work),/couldn’t check To-dos/i);
});
test('assistant links never navigate to unapproved or external paths',()=>{
 const exact='/jobs/'+id(1)+'?section=quote&mode=review&quote='+id(10);
 assert.equal(lussoChatPath(exact),exact);
 for(const value of ['//evil.example','https://another.example/','/admin','/jobs/../settings','/today?delete=true','/jobs/'+id(1)+'?quote=https%3A%2F%2Fevil.test','/jobs\\evil'])assert.equal(lussoChatPath(value),null,value);
 assert.deepEqual(splitLussoChatLinks('Go to [Today](/today) or [other](https://example.com).'),[{text:'Go to ',path:null},{text:'Today',path:'/today'},{text:' or ',path:null},{text:'other',path:null},{text:'.',path:null}]);
});


test('inbox priorities give unread messages and new leads separate stable headings',()=>{
 const work={day:'2026-11-30',warnings:[],items:[
  {kind:'new lead',title:'Website lead',path:'/inbox',detail:'New'},
  {kind:'inbox',title:'Latest reply',path:'/jobs/'+id(1)+'?section=overview&panel=messages',detail:'Unread'},
  {kind:'follow-up',title:'Other quote',path:'/jobs/'+id(4),detail:'Seen'},
 ]};
 const result=priorityReply(work,true);
 assert.match(result,/## New leads\n- \[Website lead\]/);
 assert.match(result,/## Unread messages\n- \[Latest reply\]/);
 assert.doesNotMatch(result,/Other quote/);
});
