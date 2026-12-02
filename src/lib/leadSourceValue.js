import {leadSource, summariseLeadSources} from './leadSource.js';
import {leadOwners} from './customerConversation.js';
import {reportingQuotes} from './quoteVersions.js';

const stamp=v=>Date.parse(v)||0;
export function buildLeadSourceValue({leads=[],customers=[],jobs=[],quotes=[],messages=[],since=0,until=Infinity,quoteAmount=q=>Number(q.grandTotal)||0}) {
  leads=leads.filter(l=>!l.deleted_at);
  jobs=jobs.filter(j=>!j.deletedAt);
  const ownership=leadOwners(customers.filter(c=>!c.deletedAt),jobs,leads,messages);
  const owners=new Map(leads.map(l=>[String(l.id),ownership.get(String(l.id))?.id]));
  const result=new Map(leads.map(l=>[String(l.id),{...l,origin:leadSource(l),projects:[],quotedValue:0,acceptedValue:0,quoted:false,won:false}]));
  const direct=new Map();
  for(const m of messages){
    const job=jobs.find(j=>j.id===m.job_id);
    if(!job || !result.has(String(m.enquiry_id)) || owners.get(String(m.enquiry_id))!==job.customerId || (m.customer_id && m.customer_id!==job.customerId))continue;
    const set=direct.get(job.id)||new Set();set.add(String(m.enquiry_id));direct.set(job.id,set);
  }
  const candidates=new Map();
  for(const job of jobs){
    if(/^(lost|cancell?ed)$/i.test(job.status||''))continue;
    const explicit=direct.get(job.id);
    if(explicit?.size){if(explicit.size===1)result.get([...explicit][0]).projects.push({...job,match:'Linked project'});continue;}
    const preceding=leads.filter(l=>owners.get(String(l.id))===job.customerId && stamp(l.created_at)>0 && stamp(l.created_at)<=stamp(job.createdAt)).sort((a,b)=>stamp(b.created_at)-stamp(a.created_at)||String(a.id).localeCompare(String(b.id)));
    if(!preceding.length)continue;
    // Equal timestamps are ambiguous too. Never select a source arbitrarily.
    if(preceding[1] && stamp(preceding[0].created_at)===stamp(preceding[1].created_at))continue;
    const key=String(preceding[0].id);candidates.set(key,[...(candidates.get(key)||[]),job]);
  }
  for(const [id,rows] of candidates){
    // Several later jobs for one contact could be repeat business. Require a
    // direct project link in that case rather than crediting lifetime revenue.
    if(rows.length===1 && !result.get(id).projects.length)result.get(id).projects.push({...rows[0],match:'Contact + single new project'});
  }
  const byJob=new Map();
  for(const q of reportingQuotes(quotes)){
    if(!q.sentAt && !q.acceptedAt && !['Sent','Viewed','Waiting','Accepted','Expired','Declined'].includes(q.status))continue;
    const list=byJob.get(q.jobId)||[];list.push(q);byJob.set(q.jobId,list);
  }
  for(const row of result.values())for(const job of row.projects){
    for(const q of byJob.get(job.id)||[]){
      if(q.customerId && q.customerId!==job.customerId)continue;
      const value=Number(quoteAmount(q));if(!Number.isFinite(value) || value<0)continue;
      row.quoted=true;row.quotedValue+=value;
      if(q.status==='Accepted'||q.acceptedAt){row.won=true;row.acceptedValue+=value;}
    }
  }
  const scoped=[...result.values()].filter(l=>stamp(l.created_at)>=since && stamp(l.created_at)<=until);
  const summary=summariseLeadSources(scoped);
  const augment=(rows,keyOf)=>rows.map(r=>{
    const members=scoped.filter(l=>keyOf(l)===r.key);
    return {...r,quotedValue:members.reduce((s,l)=>s+l.quotedValue,0),acceptedValue:members.reduce((s,l)=>s+l.acceptedValue,0),won:members.filter(l=>l.won).length,matched:members.filter(l=>l.projects.length).length};
  });
  return {...summary,leads:scoped,matched:scoped.filter(l=>l.projects.length).length,won:scoped.filter(l=>l.won).length,
    quotedValue:scoped.reduce((s,l)=>s+l.quotedValue,0),acceptedValue:scoped.reduce((s,l)=>s+l.acceptedValue,0),
    sources:augment(summary.sources,l=>l.origin.sourceLabel),
    entryPages:augment(summary.entryPages,l=>l.origin.firstTouchKnown?l.origin.entryPath:'__unknown__'),
    formPages:augment(summary.formPages,l=>l.origin.submitPath||'__unknown__')};
}
