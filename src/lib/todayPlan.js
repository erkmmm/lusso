import {attendeeIds} from './calendarScheduling.js';

export const todayDay = date => new Intl.DateTimeFormat('en-CA', {timeZone:'Australia/Brisbane',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
export const tomorrowStart = now => Date.parse(todayDay(new Date(now + 86400000)) + 'T00:00:00+10:00');
export function isTodayTest(record = {}) {
  return !!record && (record.isTest === true || record.isDemo === true || record.test === true
    || [record.title,record.name,record.jobNumber,record.quoteNumber].some(value => /^(?:ZZ[\s_-]+)?(?:TEST|DEMO)\b|\((?:test|demo)\)\s*$/i.test(String(value || '').trim())));
}
const names = record => [record?.assignedStaff,record?.assignedTo,record?.assignedEmployeeId,record?.assigned_staff,record?.assigned_to,record?.assigned_employee_id,record?.salesperson,record?.measurer].flat().filter(Boolean).map(value => String(value).trim().toLowerCase());
export function isMyTodayWork(record, job, customer, identity) {
  const mine = [identity?.id,identity?.name,identity?.email].filter(Boolean).map(value => String(value).trim().toLowerCase());
  for (const candidate of [record,job,customer]) {
    const assigned = names(candidate);
    if (assigned.length) return assigned.some(value => mine.includes(value));
  }
  return false;
}
export function quoteViewingLabel(q) {
  if (q.firstOpenedAt || q.viewedAt || Number(q.viewCount) > 0 || q.status === 'Viewed') return Number(q.viewCount) > 0 ? `Viewed · ${q.viewCount} recorded view${Number(q.viewCount) === 1 ? '' : 's'}` : 'Viewed';
  return q.source === 'Quotient Import' || /^QNT-/.test(q.quoteNumber || '') ? 'Viewing history unavailable' : 'No view recorded';
}
export function buildTodayAgenda({events=[],requests=[],jobs=[],customers=[],installers=[],now=Date.now(),scope='all',identity={}}) {
  const day=todayDay(new Date(now)), byJob=new Map(jobs.map(j=>[j.id,j])),byCustomer=new Map(customers.map(c=>[c.id,c]));
  const allowed=(record,appointment=false)=>{
    const job=byJob.get(record.jobId),customer=byCustomer.get(record.customerId||job?.customerId);
    if(record.deletedAt||record.isDeleted||['cancelled','declined'].includes(String(record.status).toLowerCase())||isTodayTest(record)||isTodayTest(job)||isTodayTest(customer))return false;
    if(record.jobId&&(!job||['Lost','Cancelled'].includes(job.status)))return false;
    if((record.customerId||job?.customerId)&&!customer)return false;
    return scope==='all'||(appointment&&[...attendeeIds(record),record.createdBy].includes(identity.id))||isMyTodayWork(record,job,customer,identity);
  };
  const rows=events.filter(e=>allowed(e,true)&&e.startAt&&Number.isFinite(Date.parse(e.startAt))&&todayDay(new Date(e.startAt))===day).map(e=>{
    const job=byJob.get(e.jobId),customer=byCustomer.get(e.customerId||job?.customerId);
    return {id:'event:'+e.id,jobId:e.jobId,title:e.title||customer?.name||'Appointment',kind:e.eventType||'other',startAt:e.startAt,allDay:e.allDay,meta:[job?.jobNumber,e.location].filter(Boolean).join(' · '),to:'/calendar?event='+encodeURIComponent(e.id)};
  });
  for(const r of requests.filter(r=>allowed(r)&&(r.scheduledDate||r.proposedDate)===day)) {
    if(rows.some(e=>e.kind==='install'&&e.jobId===r.jobId))continue;
    const job=byJob.get(r.jobId),customer=byCustomer.get(job?.customerId);
    rows.push({id:'request:'+r.id,jobId:r.jobId,title:customer?.name||'Installation',kind:'install',startAt:null,meta:[job?.jobNumber,installers.find(i=>i.id===r.installerId)?.name,r.status].filter(Boolean).join(' · '),to:job?`/jobs/${job.id}?section=delivery&delivery=install`:'/calendar'});
  }
  return rows.sort((a,b)=>(a.allDay?-1:a.startAt?Date.parse(a.startAt):Infinity)-(b.allDay?-1:b.startAt?Date.parse(b.startAt):Infinity));
}
export function todayItemBucket(item,day) {
  if(item.kind==='reply')return 'reply';
  if(item.dueDate)return item.dueDate<day?'overdue':item.dueDate===day?'today':'work';
  return ['waiting','quotes','installer'].includes(item.kind||item.sectionKey)?'waiting':'work';
}
export const todayItemFingerprint=item=>JSON.stringify([item.id,item.to,item.meta,item.dueDate,item.updatedAt]);
export function isTodayReminderHidden(item,overrides,now) {
  const row=overrides[item.key];
  return !!row && row.fingerprint===todayItemFingerprint(item) && (row.reviewed || row.until>now);
}
const rank={reply:0,rework:1,tasks:2,leads:3,ordering:4,invoice:5,installer:6,toquote:7,booking:8,quotes:9,waiting:10,reviews:11};
export function planTodayItems(sections,day) {
  return sections.flatMap(section=>section.items.map((item,index)=>({...item,key:`${section.key}:${item.id}`,sectionKey:section.key,category:section.label,action:item.action||section.action||'Open',bucket:todayItemBucket({...item,sectionKey:section.key},day),rank:rank[item.kind||section.key]??20,index})))
    .sort((a,b)=>a.rank-b.rank||(a.dueDate||'').localeCompare(b.dueDate||'')||a.index-b.index);
}
export function filterTodayItems(items,{filter='all',search=''}={}) {
  const words=search.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return items.filter(item=>(filter==='all'||item.bucket===filter)&&words.every(word=>[item.title,item.meta,item.category,item.jobNumber].join(' ').toLowerCase().includes(word)));
}
