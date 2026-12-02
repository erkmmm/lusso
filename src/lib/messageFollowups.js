import {conversationEmail, conversationPhone, leadOwners} from './customerConversation.js';
const zone = new Intl.DateTimeFormat('en-CA', {timeZone:'Australia/Brisbane',year:'numeric',month:'2-digit',day:'2-digit'});
const ms = value => Date.parse(value) || 0;
const text = row => String(row.body || '').split(/\n(?:On .{1,250} wrote:|From:|>)/i)[0].replace(/\s+/g,' ').trim();
const quoteRef = row => String(row.subject || row.body || '').match(/\b(?:QT|QNT)-\d+(?:-R\d+)?\b/i)?.[0]?.toUpperCase();
const followup = /\b(just checking|just following up|following up on|quick follow.up)\b/i;
const ask = /\?|\b(could you|can you|please (send|let me know|confirm|reply|share)|let me know|send (me|through))\b/i;
const contact = row => {
  const raw = row.direction === 'inbound' ? row.from_address : row.to_address;
  return row.channel === 'email' ? conversationEmail(String(raw || '').match(/<([^<>]+)>/)?.[1] || raw) : conversationPhone(raw);
};
export function elapsedBusinessDays(start, end) {
  const from = new Date(zone.format(start) + 'T00:00:00Z');
  const until = new Date(zone.format(end) + 'T00:00:00Z');
  let days = 0;
  for (let t = +from + 86400000; t <= +until; t += 86400000) {
    const day = new Date(t).getUTCDay();
    if (day !== 0 && day !== 6) days++;
  }
  return days;
}
const ignoredInbound = row => /^(auto(matic)?[ -]?reply|out of office|undeliverable|delivery status notification)/i.test(row.subject || '')
  || /^\s*(unsubscribe|stop|opt out|cancel|quit|end|revoke)\b/i.test(text(row))
  || /^(?:(?:ok(?:ay)?|great|perfect|all good|got it|found it|no worries|will do)[,.!\s]*)?(?:thank(?:s| you)(?: [\w]+)?)?[\s.!👍😊]*$/i.test(text(row));
const usefulInbound = row=>{
  const body=text(row);
  return !ignoredInbound(row) && !/^(?:sms |mms |email |photo )?test(?: message)?[.! ]*$/i.test(body)
    && (ask.test(body) || /\b(would you|can i|should i|how (long|much|soon)|please|not working|not received|still waiting|need to|looking for|not happy|doesn.t|attached|my availability|happy to (proceed|go ahead)|can go ahead|like to (proceed|go ahead|book)|ready to proceed)\b/i.test(body)
      || /\b\d{2,5}\s*(?:mm|cm|metres|meters)\b|\b\d{2,5}\s*[x×]\s*\d{2,5}\b/i.test(body)
      || (!body && /^(?:mms|email)$/.test(row.channel) && row.has_attachments));
};
const eligibleMessage = row => row.id && ms(row.created_at) && ['email','sms','mms'].includes(row.channel)
  && !row.customers?.deleted_at && !row.jobs?.deleted_at && !row.web_enquiries?.deleted_at
  && !(row.customer_id && row.jobs?.customer_id && row.customer_id !== row.jobs.customer_id);
export function buildMessageFollowups({rows=[],customers=[],jobs=[],now=Date.now(),overrides={},quotes=[]}={}) {
  const leads = [...new Map(rows.filter(r=>r.web_enquiries?.id).map(r=>[String(r.web_enquiries.id),r.web_enquiries])).values()];
  const owners = leadOwners(customers,jobs,leads,rows);
  const jobMap = new Map(jobs.map(j=>[j.id,j]));
  const scoped = r => r.customer_id || r.jobs?.customer_id || jobMap.get(r.job_id)?.customerId || owners.get(String(r.enquiry_id))?.id;
  const group = r=>scoped(r)?'customer:'+scoped(r):r.enquiry_id?'lead:'+r.enquiry_id:r.job_id?'job:'+r.job_id:contact(r)?'contact:'+contact(r):'';
  const alias = new Map();
  for (const r of rows.filter(eligibleMessage)) {
    const g=group(r);if(!g||g.startsWith('contact:'))continue;
    for(const a of [contact(r),conversationEmail(r.customers?.email),conversationPhone(r.customers?.phone),
      conversationEmail(r.web_enquiries?.email),conversationPhone(r.web_enquiries?.phone)].filter(Boolean)){
      const ids=alias.get(a)||new Set();ids.add(g);alias.set(a,ids);
    }
  }
  const groups=new Map();
  for(const r of rows.filter(eligibleMessage)) {
    let k=group(r);if(k.startsWith('contact:') && alias.get(contact(r))?.size===1) k=[...alias.get(contact(r))][0];
    if(k)groups.set(k,[...(groups.get(k)||[]),r]);
  }
  const result=[];
  for(const messages of groups.values()){
    const ordered=[...messages].sort((a,b)=>ms(b.created_at)-ms(a.created_at) || Number(b.direction==='inbound')-Number(a.direction==='inbound') || String(b.id).localeCompare(String(a.id)));
    const row=ordered[0], inbound=row.direction==='inbound';
    const days=elapsedBusinessDays(ms(row.created_at),now);
    const ref=quoteRef(row);
    const quote=ref && quotes.find(q=>(q.quoteNumber||'').toUpperCase()===ref && ((scoped(row)&&q.customerId===scoped(row))||(row.job_id&&q.jobId===row.job_id)));
    const quoteDelivery=!!ref && (/^(your quote from lusso|quote\s)/i.test(row.subject||'') || /\b(lusso quote|quote (?:has been )?(?:sent|emailed))\b/i.test(text(row)));
    if(inbound ? !usefulInbound(row) : row.direction!=='outbound' || !['sent','delivered'].includes(row.status)
      || (!row.created_by && !quoteDelivery) || followup.test(text(row)) || (!quoteDelivery && !ask.test(text(row)))
      || days<2 || (quoteDelivery && (!quote || !['Sent','Viewed','Opened'].includes(quote.status) || quote.acceptedAt || quote.declinedAt)))continue;
    if(overrides[row.id]==='done'||Number(overrides[row.id])>now)continue;
    const name=row.customers?.name||customers.find(c=>c.id===scoped(row))?.name||row.web_enquiries?.name||'Customer';
    result.push({id:row.id,name,kind:inbound?'reply':'waiting',at:row.created_at,days,channel:row.channel,
      preview:text(row).slice(0,150)||String(row.subject||''),row,quote:quoteDelivery?quote:null});
  }
  return result.sort((a,b)=>a.kind.localeCompare(b.kind) || ms(a.at)-ms(b.at));
}
export function followupDraft(item,sender,quoteUrl='') {
  const first=item.name==='Customer'?'':item.name.trim().split(/\s+/)[0];
  const greeting=first?'Hi '+first+',':'Hi,';
  let body;
  if(item.kind==='reply'){
    const incoming=text(item.row);
    if(/\b(how long|lead time|how soon|when).{0,45}\b(install|fit|deliver)/i.test(incoming))body='Thanks for your message. I’ll check the lead time and come back to you with an update on installation.';
    else if(/\b\d{2,5}\s*(?:mm|cm|metres|meters)\b|\b(measurements|rough sizes|dimensions)\b/i.test(incoming))body='Thanks for sending the measurements through. I’ll check them against what you’re after and come back to you with the next step.';
    else body='Thanks for your message. I’ll check that for you and get back to you.';
  }
  else if(item.quote){
    const viewed=item.quote.firstOpenedAt||item.quote.viewedAt||['Viewed','Opened'].includes(item.quote.status);
    body=viewed?'Just checking whether you had any questions about your Lusso quote or wanted to change anything.':'Just checking whether your Lusso quote came through. If you can’t see the email, it may have landed in junk.';
    if(!viewed&&quoteUrl)body+=' You can also view it here: '+quoteUrl;
  }else if(/\b(width|height|dimensions|measurements|rough sizes)\b/i.test(text(item.row))){
    body='Just checking if you had a chance to get the rough width and height. Approximate sizes are fine and will help me put together a provisional quote.';
  }else if(/\b(photo|photos|pictures)\b/i.test(text(item.row))){
    body='Just checking if you had a chance to send through a photo. It’ll help me see what would suit.';
  }else body='Just following up on my last message. Let me know if you have any questions or if you’d like to go ahead.';
  return greeting+'\n\n'+body+'\n\nThanks'+(sender?',\n'+sender:'');
}
const fields='id,enquiry_id,job_id,customer_id,channel,direction,subject,body,from_address,to_address,status,created_at,created_by,customers!left(name,email,phone,deleted_at),jobs!left(customer_id,deleted_at)';
export async function fetchFollowupRows(client,anchor) {
  const since=anchor?anchor.created_at:new Date(Date.now()-21*86400000).toISOString();
  const rows=[];
  const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),12000);
  try {
    for(let offset=0;offset<1200;offset+=200){
      const {data,error}=await client.from('communications').select(fields).in('channel',['email','sms','mms'])
        .gte('created_at',since).order('created_at',{ascending:false}).order('id',{ascending:false})
        .range(offset,offset+199).abortSignal(controller.signal);
      if(error)throw Error('Could not check the latest messages. Please try again.');
      rows.push(...(data||[]));
      if(!data||data.length<200)break;
      if(offset===1000&&anchor)throw Error('Could not check all newer messages. Nothing was sent.');
    }
    const ids=[...new Set(rows.map(row=>row.enquiry_id).filter(Boolean))];
    const leads=new Map();
    for(let offset=0;offset<ids.length;offset+=80){
      const {data,error}=await client.from('web_enquiries').select('id,name,email,phone,deleted_at')
        .in('id',ids.slice(offset,offset+80)).abortSignal(controller.signal);
      if(error)throw Error('Could not check the enquiry. Please try again.');
      for(const lead of data||[])leads.set(lead.id,lead);
    }
    return rows.filter(row=>!row.enquiry_id||leads.has(row.enquiry_id))
      .map(row=>({...row,web_enquiries:leads.get(row.enquiry_id)}));
  } finally {clearTimeout(timer);}
}
