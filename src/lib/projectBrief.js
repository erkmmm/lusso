import { buildActivityFeed } from './activityFeed.js';
import { projectNextAction } from './projectWorkspace.js';
import { deliveryOverview } from './workflowOverview.js';
import { quoteFamilies, quoteReference, sentVersion, workingVersion } from './quoteVersions.js';
import { quoteAcceptedItems } from './quoteAcceptedItems.js';
import { hasRecordedMeasurements } from './projectLifecycle.js';

const time = value => Date.parse(value) || 0;
const latest = (rows, date) => [...rows].sort((a,b)=>time(date(b))-time(date(a)));
const row = (label, detail, target) => ({label,detail,target});
const quote = (q, mode='review') => ({section:'quote',quote:q.id,mode,ai:'0',panel:''});
const measure = s => ({section:'measurements',sheet:s?.id || 'new',view:'cards',panel:''});
const ordersTab = o => ({section:'delivery',delivery:'orders',order:o?.id || '',po:'',panel:''});
const installation = {section:'delivery',delivery:'install',order:'',po:'',panel:''};
const brisbaneDay = new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Brisbane',year:'numeric',month:'2-digit',day:'2-digit'});
const day = value => {
  const p=Object.fromEntries(brisbaneDay.formatToParts(new Date(value)).map(({type,value})=>[type,value]));
  return `${p.year}-${p.month}-${p.day}`;
};
const past = (value, today) => /^\d{4}-\d{2}-\d{2}/.test(value || '') && value.slice(0,10)<today;
const count = (n,name) => `${n} ${name}${n===1?'':'s'}`;
const closed = ['Completed','Cancelled','Lost'];
const orderingPassed = ['Ordered','Received','Installation Booked','Installed','Rework','Completed'];
const orderTypes = {sent:'Order emailed',downloaded:'Order PDF downloaded',printed:'Order printed',exported:'Order exported'};
const installTypes = {install_accepted:'Installer accepted',install_declined:'Installer declined',install_scheduled:'Installation scheduled'};

export function projectBrief({job,quotes=[],sheets=[],orders=[],requests=[],events=[],tasks=[],activity=[],messages=[],orderCheck=()=>[],now=Date.now()}) {
  const today=day(now);
  const jobQuotes=quotes.filter(q=>q.jobId===job.id);
  const families=quoteFamilies(jobQuotes.filter(q=>!q.deletedAt && !/^test\b/i.test(q.title || '')));
  const draft=latest(families.map(workingVersion).filter(Boolean),q=>q.updatedAt || q.createdAt)[0];
  const customerQuote=latest(families.map(sentVersion).filter(Boolean),q=>q.sentAt || q.updatedAt || q.createdAt)[0];
  const delivery=deliveryOverview(job,jobQuotes,sheets,orders,requests,events);
  const accepted=delivery.accepted;
  const issued=latest(delivery.issued,o=>o.sentAt || o.updatedAt || o.createdAt);
  const orderDraft=latest(orders.filter(o=>o.status==='draft'),o=>o.updatedAt || o.createdAt)[0];
  const isClosed=closed.includes(job.status);
  const preOrder=!orderingPassed.includes(job.status) && !delivery.received;
  const attention=[];
  let next;
  if(isClosed){
    next=row(job.status==='Completed'?'Project complete':`Project ${job.status.toLowerCase()}`);
  } else if(job.status==='Rework'){
    next=row('Review rework','Check what still needs fixing.',installation);
  } else if(job.status==='Installed'){
    next=row('Review installation','Check the installation before closing the project.',installation);
  } else if(delivery.booked){
    next=row('View installation','Check the booking and installer details.',installation);
  } else if(delivery.bookingPending){
    next=row('Check installer response','A request is recorded, but the booking isn’t confirmed.',installation);
  } else if(delivery.received){
    next=row('Book installation','Goods received is recorded.',installation);
  } else if(accepted || job.status==='Approved' || job.status==='Ordered' || issued.length){
    const choices=quoteAcceptedItems(accepted);
    const summary=accepted?[quoteReference(accepted),count(choices.accepted.reduce((n,{item})=>n+(Number(item.quantity)||1),0),'approved item')].filter(Boolean).join(' · '):'Check the supplier order for this project.';
    const mapped=new Map();
    for(const {source,ordered} of delivery.approvedItems) if(source && !ordered){
      const lines=mapped.get(source.sheetId) || new Map();
      lines.set(source.line.id,source.line);
      mapped.set(source.sheetId,lines);
    }
    const linked=sheets.find(s=>s.id===accepted?.measureSheetId);
    if(!mapped.size && linked && (!delivery.approvedItems.length || delivery.outstanding.length))
      mapped.set(linked.id,new Map((linked.lineItems || []).map(l=>[l.id,l])));
    const checks=preOrder?sheets.filter(s=>mapped.has(s.id)).map(s=>({sheet:s,count:orderCheck([...mapped.get(s.id).values()],s).length})).filter(x=>x.count):[];
    if(checks.length) {
      const n=checks.reduce((n,x)=>n+x.count,0);
      attention.push(row('Site check needed',`${count(n,'opening')} still ${n===1?'needs':'need'} verification before ordering.`,measure(checks[0].sheet)));
    }
    if(preOrder && accepted && choices.missingSelection)
      attention.push(row('Optional choices not recorded','Confirm what was selected before ordering.',quote(accepted)));
    if(preOrder && !issued.length && Number(accepted?.depositValue)>0 && !accepted.xeroInvoiceId)
      attention.push(row('Deposit not verified in Lusso','No invoice is linked. Check whether payment was recorded elsewhere.',quote(accepted)));
    if(job.status==='Ordered' || (issued.length && !delivery.outstanding.length)){
      const text=issued[0]?.poNumber || 'Marked ordered in Lusso';
      next=row('Check supplier delivery',`${text} · confirm receipt and timing with the supplier.`,ordersTab(issued[0]));
    } else if(checks.length) next=row('Review site check',summary,measure(checks[0].sheet));
    else if(choices.missingSelection) next=row('Review accepted choices',summary,quote(accepted));
    else if(orderDraft) next=row('Open order draft',`${summary} · ${orderDraft.poNumber || 'unsent order'}`,ordersTab(orderDraft));
    else next=row('Review approved items for ordering',summary,ordersTab());
  } else if(draft){
    const priced=Number(draft.grandTotal)>0;
    next=row(priced?'Review quote draft':'Continue quote draft',quoteReference(draft) || 'Open the current working draft.',quote(draft,priced?'review':'edit'));
  } else if(customerQuote){
    const valid=['Sent','Viewed','Waiting'].includes(customerQuote.status) && !past(customerQuote.expiryDate,today);
    const ref=quoteReference(customerQuote) || 'Current quote';
    const opened=customerQuote.firstOpenedAt || customerQuote.viewedAt || customerQuote.status==='Viewed';
    next=valid?row('Follow up on quote',`${ref} · ${opened?'opened, awaiting response':'no open recorded'}`,{panel:'comms'}):
      row('Review last quote',`${ref} · ${past(customerQuote.expiryDate,today) && customerQuote.status!=='Declined'?'expired':(customerQuote.status || 'sent').toLowerCase()}`,quote(customerQuote));
  } else {
    const fallback=projectNextAction(job,sheets,jobQuotes);
    const sheet=sheets.find(s=>s.id===fallback.sheetId) || latest(sheets,s=>s.updatedAt || s.createdAt)[0];
    if(fallback.section==='measurements') next=row(sheet && hasRecordedMeasurements(sheet)?'Finish measure details':'Record measurements',sheet?.title || 'Add the openings and sizes for this job.',measure(sheet));
    else next=row('Prepare quote','Use the recorded measurements to start a draft.',{section:'quote',mode:'review',quote:'new',ai:'0',panel:''});
  }

  if(!isClosed && !accepted && !customerQuote && preOrder && past(job.quoteDueDate,today))
    attention.push(row('Quote preparation overdue','The project’s quote due date has passed.',draft?quote(draft,'edit'):{panel:'details'}));
  const overdue=tasks.filter(t=>past(t.dueDate,today));
  if(!isClosed && overdue.length) attention.push(row(count(overdue.length,'overdue to-do'),overdue[0].text || overdue[0].title,{panel:'notes',noteView:'todo'}));

  const targets=new Map(quotes.map(q=>[q.id,quote(q)]));
  const recent=buildActivityFeed({quotes:jobQuotes,jobs:[job],activity})
    .filter(e=>e.quoteId && !e.routine)
    .map(e=>({id:e.id,kind:'quote',label:e.title,detail:e.detail,time:e.at,target:targets.get(e.quoteId)}));
  const reply=latest(messages.filter(m=>m.job_id===job.id && m.direction==='inbound'),m=>m.created_at)[0];
  if(reply) recent.push({id:`message:${reply.id}`,kind:'message',label:reply.customer_id && reply.customer_id===job.customerId?'Customer replied':'Incoming message',detail:reply.subject || reply.body,
    time:reply.created_at,href:`/inbox?message=${encodeURIComponent(reply.id)}`});
  for(const o of issued) recent.push({id:`order:${o.id}`,kind:'order',label:orderTypes[o.status],detail:o.poNumber,
    time:o.status==='sent'?o.sentAt || o.updatedAt:o.updatedAt || o.createdAt,target:ordersTab(o)});
  for(const a of activity.filter(a=>installTypes[a.type])) recent.push({id:`activity:${a.id}`,kind:'install',label:installTypes[a.type],
    detail:a.message,time:a.createdAt,target:installation});
  return {next,attention,recent:latest(recent.filter(r=>time(r.time)),r=>r.time).slice(0,5)};
}
