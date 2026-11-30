// All reads go through the requesting user's Supabase client. No service-role
// client, dynamic SQL, arbitrary field selections, or mutation tools.
import type {SupabaseClient} from 'https://esm.sh/@supabase/supabase-js@2'

type Row = Record<string, any>
type Client = SupabaseClient
const dueDay = (now: Date) => new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Brisbane',year:'numeric',month:'2-digit',day:'2-digit'}).format(now)
const afterDays = (day: string,n: number) => new Date(Date.parse(day+'T00:00:00+10:00')+n*86400000).toISOString()
const jobPath = (id: string,query='') => '/jobs/'+encodeURIComponent(id)+query
const clean = (s: unknown,n=250) => typeof s==='string'?s.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,n):''
const test = (s: unknown) => /^(?:zz\s+)?(?:\[test\]|test\b|fixture\b|fictional\b)/i.test(clean(s))
const closed = new Set(['completed','cancelled','canceled','lost','archived'])
const low = (s: unknown) => clean(s).toLowerCase()
const isUuid = (s: unknown): s is string => typeof s==='string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s)
const safeTerm = (s: unknown) => clean(s,100).replace(/[^\p{L}\p{N}\s&'-]/gu,' ').replace(/\s+/g,' ').trim().slice(0,80)
const copyFields = (row: Row, keys: string[]) => Object.fromEntries(keys.flatMap(k=>{
 const v=row[k];return typeof v==='number' || typeof v==='boolean' || typeof v==='string' && clean(v) ? [[k,typeof v==='string'?clean(v,k==='body'||k==='description'||k==='message'?420:160):v]]:[]
}))
const specs = (row: Row) => copyFields(row,['location','productNameSnapshot','productType','widthMm','dropMm','quantity','fabricColour','operationRequest','control','trackType','fixing','heading','motorPower','motorSide','supplier'])
const jobColumns = 'id,job_number,title,status,assigned_staff,assigned_to_profile,measure_date,quote_due_date,install_date,updated_at'
const quoteColumns = 'id,job_id,quote_number,title,status,grand_total,sent_at,first_opened_at,last_follow_up_at,accepted_at,updated_at'
const valid = (q: Row) => q && !test(q.title)
const jobLabel = (j: Row) => [j.job_number,clean(j.title,100)].filter(Boolean).join(' · ')
const maybe = async (p: PromiseLike<{data:unknown;error:unknown}>,name: string,warnings: string[]):Promise<Row[]> => {
 try {
  const {data,error}=await p
  if(!error && Array.isArray(data))return data as Row[]
 }catch{/* Keep unaffected sources usable. */}
 warnings.push(name)
 return []
}
type WorkItem = {kind:string; title:string; detail:string; path:string; score:number; urgency?:string}
const full = (a: Row) => !closed.has(low(a.status)) && valid(a)
const personMatch = (v: unknown,user: {id:string;name?:string}) => v === user.id || Boolean(user.name && low(v)===low(user.name))
const ownBonus = (j: Row | undefined,user: {id:string;name?:string}) => j && (personMatch(j.assigned_to_profile,user) || personMatch(j.assigned_staff,user))?9:0

export function rankWork(input: {jobs:Row[]; tasks:Row[]; installs:Row[]; messages:Row[]; leads:Row[]; quotes:Row[]},user:{id:string;name?:string},now: Date): WorkItem[] {
 const day=dueDay(now), todayStart=afterDays(day,0), tomorrowStart=afterDays(day,1)
 const jobs=new Map(input.jobs.filter(full).map(j=>[j.id,j]))
 const items:WorkItem[]=[]
 const add=(kind:string,title:string,detail:string,path:string,score:number,urgency?:string)=>items.push({kind,title,detail,path,score,urgency})
 for(const e of input.installs){
  if(test(e.title) || closed.has(low(e.status)) || low(e.status)==='declined' || e.job_id && !jobs.has(e.job_id))continue
  const ms=Date.parse(e.start_at)
  if(ms>=Date.parse(todayStart) && ms<Date.parse(tomorrowStart)){
   const j=jobs.get(e.job_id)
   const time=e.all_day?'all day':new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Brisbane',hour:'numeric',minute:'2-digit'}).format(new Date(ms))
   add('calendar',j?jobLabel(j):clean(e.title)||'Scheduled event',`${clean(e.event_type)||'Event'} today at ${time}`,j?jobPath(j.id,'?section=delivery&delivery=install'):'/calendar',96+ownBonus(j,user),'today')
  }
 }
 for(const t of input.tasks){
  if(!t.due_date || t.due_date>day || t.completed_at || closed.has(low(t.status)) || test(t.title) || t.job_id && !jobs.has(t.job_id))continue
  const j=jobs.get(t.job_id)
  const status=t.due_date<day?'overdue':'due today'
  const my=personMatch(t.assigned_to,user)
  add('to-do',clean(t.title,120)||'To-do',`${status} (${t.due_date})${j?' · '+jobLabel(j):''}`,j?jobPath(j.id,'?section=overview&panel=notes&noteView=todo'):'/today',
    (status==='overdue'?89:83)+(my?12:0)+(low(t.priority)==='high'?4:0),status)
 }
 for(const q of input.messages){
  const j=jobs.get(q.job_id)
  if(q.job_id && !j || test(q.subject) || q.read_at || low(q.direction)!=='inbound')continue
  add('inbox',clean(q.subject,100) || 'Unread '+(clean(q.channel)||'message'),j?jobLabel(j)+' · unread inbound message':'Unread inbound message',j?jobPath(j.id,'?section=overview&panel=messages'):'/inbox',75+ownBonus(j,user),'unread')
 }
 for(const l of input.leads){
  if(!['','new','unread','open','pending'].includes(low(l.status)) || test(l.name) || test(l.interest))continue
  add('new lead',clean(l.interest)||'Website enquiry',[clean(l.suburb,70),'not yet triaged'].filter(Boolean).join(' · '),'/inbox',78,'new')
 }
 for(const j of jobs.values()){
  if(j.quote_due_date && j.quote_due_date<=day && ['measured','quote required','new enquiry','measure booked'].includes(low(j.status))){
   add('quote due',jobLabel(j),`Quote ${j.quote_due_date<day?'overdue':'due today'} (${j.quote_due_date}) · ${j.status}`,jobPath(j.id,'?section=quote'),87+ownBonus(j,user),j.quote_due_date<day?'overdue':'today')
  }else if(['measured','quote required'].includes(low(j.status))){
   add('pricing',jobLabel(j),'Measured or awaiting a draft quote',jobPath(j.id,'?section=quote'),59+ownBonus(j,user))
  }
 }
 // Quote lists can include superseded revisions. At most one follow-up per project.
 const relevant=new Map<string,Row>()
 for(const q of input.quotes)if(q.job_id && q.sent_at && valid(q) && (!relevant.has(q.job_id)||q.sent_at>relevant.get(q.job_id)?.sent_at))relevant.set(q.job_id,q)
 for(const q of relevant.values()){
  const j=jobs.get(q.job_id)
  if(!j || !['sent','viewed'].includes(low(q.status)))continue
  const days=Math.floor((now.getTime()-Date.parse(q.last_follow_up_at||q.sent_at))/86400000)
  if(days<3 || !Number.isFinite(days))continue
  add('follow-up',`${q.quote_number} · ${jobLabel(j)}`,`Sent ${q.sent_at.slice(0,10)} · ${q.first_opened_at?'viewed':'not recorded as opened'}${q.last_follow_up_at?' · last follow-up '+q.last_follow_up_at.slice(0,10):''}`,jobPath(j.id,`?section=quote&mode=review&quote=${q.id}`),63+Math.min(days,8)+ownBonus(j,user))
 }
 const seen=new Set<string>(), result: WorkItem[]=[]
 for(const item of items.sort((a,b)=>b.score-a.score||a.title.localeCompare(b.title))){
  const key=item.kind+'|'+item.title+'|'+item.path
  if(!seen.has(key)){seen.add(key);result.push(item)}
 }
 return result
}

export async function getWork(client:Client,user:{id:string;name?:string},now=new Date()){
 const warnings:string[]=[]
 const day=dueDay(now), since=afterDays(day,-14)
 const [tasks,installs,messages,leads,quotes,queueJobs]=await Promise.all([
  maybe(client.from('tasks').select('id,title,status,priority,job_id,due_date,assigned_to,completed_at').is('deleted_at',null).is('completed_at',null).lte('due_date',day).order('due_date').limit(60),'To-dos',warnings),
  maybe(client.from('calendar_events').select('id,title,event_type,job_id,start_at,status,all_day').is('deleted_at',null).not('is_deleted','is',true).gte('start_at',afterDays(day,0)).lt('start_at',afterDays(day,1)).order('start_at').limit(40),'Calendar',warnings),
  maybe(client.from('communications').select('id,job_id,enquiry_id,subject,channel,direction,read_at,created_at').eq('direction','inbound').is('read_at',null).gte('created_at',since).order('created_at',{ascending:false}).limit(36),'Inbox',warnings),
  maybe(client.from('web_enquiries').select('id,name,suburb,interest,status,created_at').is('deleted_at',null).gte('created_at',since).order('created_at',{ascending:false}).limit(30),'Website leads',warnings),
  maybe(client.from('quotes').select(quoteColumns).is('deleted_at',null).not('sent_at','is',null).gte('sent_at',afterDays(day,-75)).order('sent_at',{ascending:false}).limit(120),'Quotes',warnings),
  maybe(client.from('jobs').select(jobColumns).is('deleted_at',null).in('status',['New Enquiry','Measure Booked','Measured','Quote Required']).order('updated_at',{ascending:false}).limit(100),'Projects',warnings),
 ])
 const linked=[...new Set([...tasks,...installs,...messages,...quotes].map(r=>r.job_id).filter(isUuid))]
 const known=new Set(queueJobs.map(j=>j.id)), extra=linked.filter(id=>!known.has(id))
 const jobs=extra.length?[...queueJobs,...await maybe(client.from('jobs').select(jobColumns).is('deleted_at',null).in('id',extra),'Linked projects',warnings)]:queueJobs
 return {day,warnings,items:rankWork({jobs,tasks,installs,messages,leads,quotes},user,now)}
}

const categories={
 projects:{table:'jobs',cols:jobColumns,terms:['title','job_number','site_address'],to:(r:Row)=>jobPath(r.id)},
 customers:{table:'customers',cols:'id,name,business_name,lead_source,updated_at',terms:['name','business_name'],to:(r:Row)=>'/customers/'+r.id},
 quotes:{table:'quotes',cols:quoteColumns,terms:['title','quote_number'],to:(r:Row)=>r.job_id?jobPath(r.job_id,`?section=quote&mode=review&quote=${r.id}`):'/quotes/'+r.id},
 inbox:{table:'communications',cols:'id,job_id,subject,channel,direction,created_at,read_at,body',terms:['subject','body'],date:'created_at',to:(r:Row)=>r.job_id?jobPath(r.job_id,'?section=overview&panel=messages'):'/inbox'},
 leads:{table:'web_enquiries',cols:'id,name,interest,suburb,status,created_at',terms:['name','interest','suburb'],date:'created_at',to:()=>'/inbox'},
 calendar:{table:'calendar_events',cols:'id,title,event_type,job_id,start_at,end_at,status,all_day',terms:['title'],date:'start_at',to:()=>'/calendar'},
 todos:{table:'tasks',cols:'id,job_id,title,description,kind,status,priority,due_date,updated_at',terms:['title','description'],to:(r:Row)=>r.job_id?jobPath(r.job_id,'?section=overview&panel=notes&noteView=todo'):'/today'},
 orders:{table:'purchase_orders',cols:'id,job_id,job_number,po_number,status,date_ordered,date_required,updated_at',terms:['po_number','job_number'],to:(r:Row)=>r.job_id?jobPath(r.job_id,`?section=delivery&delivery=orders&order=${r.id}`):'/purchase-orders'},
 catalogue:{table:'priced_items',cols:'id,item_name,item_code,category,supplier,sell_price,unit,updated_at',terms:['item_name','item_code','supplier'],to:()=>'/priced-items'},
 documents:{table:'product_documents',cols:'id,title,doc_type,supplier,product_code,version,issued,updated_at',terms:['title','product_code','supplier'],to:()=>'/product-docs'},
 activity:{table:'notifications',cols:'id,job_id,type,title,message,is_read,created_at',terms:['title','message'],date:'created_at',to:()=>'/activity'},
} as const
export const searchKinds=Object.keys(categories)

export async function workspaceSearch(client:Client,input:Row){
 const kind=String(input.kind)
 if(!Object.hasOwn(categories,kind))return {error:'Unsupported search category'}
 const cfg=categories[kind as keyof typeof categories]
 const query=safeTerm(input.query)
 const day=/^\d{4}-\d{2}-\d{2}$/.test(String(input.day))?String(input.day):''
 if(day && !Number.isFinite(Date.parse(day)))return {error:'Invalid calendar day'}
 if(query.length<2 && kind!=='activity' && !(kind==='calendar'&&day))return {error:'Use a specific name, quote number, keyword, or calendar day.'}
 let req=client.from(cfg.table).select(cfg.cols)
 if(kind!=='inbox')req=req.is('deleted_at',null)
 if(kind==='catalogue')req=req.eq('is_active',true)
 if(kind==='calendar')req=req.not('is_deleted','is',true)
 if(query.length>=2)req=req.or(cfg.terms.map(k=>`${k}.ilike.%${query}%`).join(','))
 if(kind==='calendar' && day)req=req.gte('start_at',afterDays(day,0)).lt('start_at',afterDays(day,1))
 const warnings:string[]=[]
 const rows=await maybe(req.order('date' in cfg?cfg.date:'updated_at',{ascending:false}).limit(9),kind,warnings)
 return {results:rows.slice(0,8).map(row=>({...copyFields(row,Object.keys(row)),path:cfg.to(row)})),limited:rows.length>8,warnings}
}

export async function projectDetails(client:Client,input:Row){
 const id=input.job_id
 if(!isUuid(id))return {error:'Find the project first and use its visible ID.'}
 const warnings:string[]=[]
 const [job]=await maybe(client.from('jobs').select(jobColumns).eq('id',id).is('deleted_at',null).limit(1),'Project',warnings)
 if(!job)return {error:'Project not available.',warnings}
 const include=String(input.include || 'summary')
 const outputs:Row={project:{...copyFields(job,Object.keys(job)),path:jobPath(id)}}
 const get=async (key:string,query:PromiseLike<{data:unknown;error:unknown}>,cleanRow=(r:Row)=>copyFields(r,Object.keys(r)))=>{
  outputs[key]=(await maybe(query,key,warnings)).map(cleanRow)
 }
 if(include==='measurements')await get('measure sheets',client.from('measure_sheets').select('id,status,measure_date,measurement_source,updated_at,line_items').eq('job_id',id).is('deleted_at',null).order('updated_at',{ascending:false}).limit(3),r=>({...copyFields(r,['id','status','measure_date','measurement_source','updated_at']),totalOpenings:Array.isArray(r.line_items)?r.line_items.length:0,openings:Array.isArray(r.line_items)?r.line_items.slice(0,32).map(specs):[],path:jobPath(id,`?section=measurements&sheet=${r.id}`)}))
 else if(include==='inbox')await get('messages',client.from('communications').select('id,subject,body,direction,channel,created_at,read_at').eq('job_id',id).order('created_at',{ascending:false}).limit(8),r=>({...copyFields(r,Object.keys(r)),path:jobPath(id,'?section=overview&panel=messages')}))
 else if(include==='notes')await get('notes and to-dos',client.from('tasks').select('id,title,description,kind,status,priority,due_date,updated_at').eq('job_id',id).is('deleted_at',null).order('updated_at',{ascending:false}).limit(10),r=>({...copyFields(r,Object.keys(r)),path:jobPath(id,'?section=overview&panel=notes')}))
 else if(include==='documents')await get('project document index',client.from('job_ai_knowledge').select('id,filename,file_type,created_at').eq('job_id',id).order('created_at',{ascending:false}).limit(10),r=>({...copyFields(r,Object.keys(r)),path:jobPath(id,'?section=overview&panel=documents')}))
 else await Promise.all([
   get('quotes',client.from('quotes').select(quoteColumns).eq('job_id',id).is('deleted_at',null).order('updated_at',{ascending:false}).limit(8),r=>({...copyFields(r,Object.keys(r)),path:jobPath(id,`?section=quote&mode=review&quote=${r.id}`)})),
   get('orders',client.from('purchase_orders').select('id,po_number,status,date_ordered,date_required,updated_at').eq('job_id',id).is('deleted_at',null).order('updated_at',{ascending:false}).limit(6),r=>({...copyFields(r,Object.keys(r)),path:jobPath(id,`?section=delivery&delivery=orders&order=${r.id}`)})),
   get('calendar',client.from('calendar_events').select('id,title,event_type,start_at,end_at,status').eq('job_id',id).is('deleted_at',null).not('is_deleted','is',true).order('start_at',{ascending:false}).limit(6),r=>({...copyFields(r,Object.keys(r)),path:jobPath(id,'?section=delivery&delivery=install')})),
 ])
 return {...outputs,warnings}
}

export function looksLikePriority(v: string){
 return /(?:what (?:should|do|can) (?:i|we) (?:do|work on|tackle|focus on)|what(?:'s| is) (?:next|urgent|on today)|prioriti[sz]e (?:my|our|the) (?:day|work)|what needs (?:my |our )?attention|what(?:'s| is) on (?:my |our )?(?:plate|today))/i.test(v.replace(/[’‘]/g,"'"))
}
export function priorityReply(work:Awaited<ReturnType<typeof getWork>>,inboxOnly=false){
 const items=work.items.filter(item=>!inboxOnly || ['inbox','new lead'].includes(item.kind)).slice(0,5)
 if(inboxOnly && !items.length)return work.warnings.some(s=>['Inbox','Website leads','Linked projects'].includes(s))
   ?'I couldn’t check every inbox source. See [Inbox](/inbox) for the current queue.'
   :'No unread inbound messages or new leads surfaced in the last 14 days. Open [Inbox](/inbox) to check older conversations.'
 const safe=(v:string)=>v.replace(/[\[\]()\r\n]/g,' ').replace(/\s+/g,' ').trim()
 if(!items.length)return work.warnings.length
  ?`I couldn’t check ${work.warnings.join(', ')}. No priority items surfaced in the sources I could read. Check [Today](/today) before assuming you’re clear.`
  :'No urgent items surfaced in the work I checked. See [Today](/today) for the wider list.'
 const headings:Record<string,string>={
  calendar:'Today’s appointments','to-do':'Due to-dos',inbox:'Unread messages','new lead':'New leads',
  'quote due':'Quotes due',pricing:'Ready to quote','follow-up':'Quote follow-ups',
 }
 const groups=new Map<string,typeof items>()
 for(const item of items){
  const heading=headings[item.kind] || 'Other priorities'
  groups.set(heading,[...(groups.get(heading)||[]),item])
 }
 const list=[...groups].flatMap(([heading,rows])=>['',`## ${heading}`,...rows.map(item=>`- [${safe(item.title)}](${item.path}) · ${safe(item.detail)}`)])
 return [inboxOnly?'Here are recent unread messages and new leads worth checking. Unread does not necessarily mean unanswered.':'Here’s what I’d do first, based on Lusso right now:',...list,...(work.warnings.length?['',`Couldn’t check: ${work.warnings.join(', ')}.`]:[])].join('\n')
}
