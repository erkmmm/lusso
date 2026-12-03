import { isOpenTodo } from '../lib/workNotes';
import { DashboardHeader, DashboardViews } from '../components/WorkspaceDashboard';
import {reportingQuotes} from '../lib/quoteVersions';
import {groupTodayByJob, projectReminderFilter, TODAY_ACTIONS} from '../lib/workflowOverview';
import {useAuth} from '../contexts/AuthContext';
import {useProfile} from '../contexts/UserProfileContext';
import {useTodayMessageFollowups} from '../hooks/useTodayMessageFollowups';
import {buildTodayAgenda,isTodayTest,isMyTodayWork,quoteViewingLabel,todayDay,tomorrowStart,planTodayItems,filterTodayItems,isTodayReminderHidden,todayItemFingerprint} from '../lib/todayPlan';
import QuoteFollowUpDialog from '../components/QuoteFollowUpDialog';
import {toast} from '../components/ToastContainer';
import {EVENT_TYPE_MAP} from '../lib/calendarEventTypes';
import '../styles/today-plan.css';
/** Today keeps actionable work and scheduled visits separate from the backlog.
 * Counts reflect the current scope and reminder preferences; the morning brief
 * remains a separate snapshot of the business at its scheduled run time.
 */

import { useDataRefresh } from '../hooks/useDataRefresh';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { format, parseISO, differenceInDays, differenceInHours } from 'date-fns';
import {
  CalendarDays, Clock, Star, FileText, ChevronRight, CheckCircle2, ListChecks, Search, MoreHorizontal,
  Globe, AlertTriangle, Receipt, Package, Ruler,
} from 'lucide-react';
import {
  getJobs, getCustomers, getQuotes, getTasks, getCalendarEvents,
  getInstallRequests, getReviewRequests, getDismissedSchedulingIds, getInstallers,
  getMeasureSheets, getDismissedFollowUpIds,
} from '../store/data';
import Card from '../components/Card';
import CollapsibleSection from '../components/CollapsibleSection';
import useCollapsedSections from '../hooks/useCollapsedSections';
import { supabase } from '../lib/supabase';

const phoneOf = (c) => c?.mobile || c?.phone || '';
const dayLabel = (d) => (d ? format(typeof d === 'string' ? parseISO(d) : d, 'd MMM') : '');

export default function Today() {
  const {user}=useAuth();
  const {displayName=''}=useProfile()||{};
  const [scope,setScope]=useState('all'),[filter,setFilter]=useState('all'),[search,setSearch]=useState('');
  const [expanded,setExpanded]=useState(false),[followUpId,setFollowUpId]=useState(null);
  const identity=useMemo(()=>({id:user?.id,email:user?.email,name:displayName}),[user?.id,user?.email,displayName]);
  const [now,setNow]=useState(()=>Date.now());
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),60000);return()=>clearInterval(timer);},[]);
  const day=todayDay(new Date(now));
  const storageKey='lusso:today-plan:'+user?.id;
  const [reminders,setReminders]=useState(()=>readReminders(storageKey));
  const storedReminders=useMemo(()=>readReminders(storageKey),[storageKey]);
  const [undo,setUndo]=useState(null);
  const overrides=reminders.key===storageKey?reminders.values:storedReminders.values;
  const tick = useDataRefresh();
  const navigate = useNavigate();

  const {
    agenda, tasksDue, awaitingInstaller, needsBooking, quotesToChase, reviewReady,
    rework, notOrdered, notInvoiced, toQuote, jobLabels, matchesScope, allJobs, allCustomers,
  } = useMemo(() => {
    const at = new Date(now);
    const todayStr = day;
    const allJobs = getJobs().filter(j=>!isTodayTest(j));
    const customers = getCustomers().filter(c=>!isTodayTest(c));
    const customerMap = new Map(customers.map(c=>[c.id,c]));
    const allJobMap = new Map(allJobs.map(j=>[j.id,j]));
    const validProject=projectReminderFilter(allJobs);
    const matchesScope=record=>scope==='all'||isMyTodayWork(record,allJobMap.get(record.jobId),customerMap.get(record.customerId||allJobMap.get(record.jobId)?.customerId),identity);
    const eligible=record=>validProject(record)&&!isTodayTest(record)&&(!record.jobId||allJobMap.has(record.jobId))&&(!record.customerId||customerMap.has(record.customerId))&&matchesScope(record);
    const jobs = allJobs.filter(j=>!['Lost','Cancelled'].includes(j.status)&&customerMap.has(j.customerId)&&(scope==='all'||isMyTodayWork(j,null,customerMap.get(j.customerId),identity)));
    const quotes    = reportingQuotes(getQuotes()).filter(eligible);
    const bookingReqs = getInstallRequests().filter(r=>validProject(r)&&!isTodayTest(r)&&(!r.jobId||allJobMap.has(r.jobId)));
    const reqs = bookingReqs.filter(matchesScope);
    const installers= getInstallers();
    const reviews   = getReviewRequests();
    const dismissed = getDismissedSchedulingIds();
    const allSheets = getMeasureSheets();
    const sheets = allSheets.filter(eligible);
    const events = getCalendarEvents().filter(e=>validProject(e)&&!e.isDeleted&&!['Cancelled','cancelled'].includes(e.status)&&!isTodayTest(e)&&e.eventType==='install');

    const custOf  = (id) => customers.find(c => c.id === id);
    const jobsById = new Map(jobs.map(job => [job.id, job]));
    const jobOf   = (id) => jobsById.get(id);
    const sheetJobIds = new Map(allSheets.map(sheet => [sheet.id, sheet.jobId]));
    const nameFor = (job) => custOf(job?.customerId)?.name || 'Customer';
    const jobLabels = new Map(jobs.map(job => [job.id, {name: nameFor(job), number: job.jobNumber}]));
    const live    = (r) => !['Declined', 'Cancelled'].includes(r.status);

    // Booked = an install request that's still alive, or an install on the
    // calendar. Mirrors InstallationCalendar's "needing scheduling" panel.
    const isBooked = (jobId) =>
      bookingReqs.some(r => r.jobId === jobId && live(r)) || events.some(e => e.jobId === jobId);

    const agenda=buildTodayAgenda({events:getCalendarEvents(),requests:getInstallRequests(),jobs:allJobs,customers,installers,now,scope,identity});

    // Only explicit to-dos enter this queue. Documents and context notes stay out.
    const tasksDue = getTasks()
      .map(task=>({...task,jobId:task.jobId||sheetJobIds.get(task.measureSheetId)}))
      .filter(eligible)
      .filter(t => isOpenTodo(t) && t.dueDate && t.dueDate <= todayStr)
      .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''))
      .map(t => ({
        id: t.id,
        jobId: t.jobId || sheetJobIds.get(t.measureSheetId),
        title: t.title || 'Task',
        dueDate: t.dueDate,
        meta: [t.dueDate < todayStr ? `overdue · due ${dayLabel(t.dueDate)}` : 'due today', t.priority]
          .filter(Boolean).join(' · '),
        urgent: t.dueDate < todayStr,
        // Land on the record the note is about. There is no global notes
        // page to fall back to any more — and landing there was never much
        // use when the note was written against a specific measure sheet.
        to: t.jobId ? `/jobs/${t.jobId}?section=overview&panel=notes&noteView=todo`
          : t.measureSheetId ? `/measure-sheets/${t.measureSheetId}`
          : t.customerId ? `/customers/${t.customerId}`
          : '/today',
      }));

    const awaitingInstaller = reqs
      .filter(r => r.status === 'Sent' && !r.respondedAt && r.sentAt
        && differenceInHours(at, parseISO(r.sentAt)) >= 24)
      .map(r => {
        const job = jobOf(r.jobId);
        return {
          id: r.id,
          jobId: r.jobId,
          title: installers.find(i => i.id === r.installerId)?.name || 'Installer',
          meta: [job && nameFor(job), job?.jobNumber, `sent ${dayLabel(r.sentAt)} — no reply`]
            .filter(Boolean).join(' · '),
          to: '/calendar',
        };
      });

    const needsBooking = jobs
      .filter(j => ['Approved', 'Ordered', 'Received'].includes(j.status)
        && !dismissed.has(j.id) && !isBooked(j.id))
      .map(j => ({
        id: j.id,
        jobId: j.id,
        title: nameFor(j),
        meta: [j.jobNumber, j.status, j.updatedAt && `since ${dayLabel(j.updatedAt)}`]
          .filter(Boolean).join(' · '),
        to: `/jobs/${j.id}?section=delivery&delivery=install`,
      }));

    const dismissedFollowUps=getDismissedFollowUpIds();
    const quotesToChase = quotes
      .filter(q=>!dismissedFollowUps.has(q.id)&&(!q.lastFollowUpAt||differenceInDays(at,parseISO(q.lastFollowUpAt))>=7))
      .filter(q => ['Sent', 'Viewed', 'Waiting'].includes(q.status) && !q.acceptedAt
        && differenceInDays(at, parseISO(q.sentAt || q.createdAt)) >= 3)
      .sort((a, b) => new Date(a.sentAt || a.createdAt) - new Date(b.sentAt || b.createdAt))
      .map(q => ({
        id: q.id,
        jobId: q.jobId,
        quoteId: q.id,
        title: custOf(q.customerId)?.name || 'Customer',
        meta: [q.quoteNumber, quoteViewingLabel(q),
          `${differenceInDays(at, parseISO(q.sentAt || q.createdAt))} days`,
          ].filter(Boolean).join(' · '),
        to: `/quotes/${q.id}`,
      }));

    // Measured, and nothing has gone out yet — the gap where a job goes quiet
    // between the tape measure and the customer hearing a price.
    //
    // Keyed on whether a quote was actually SENT, not on whether one exists: a
    // draft sitting in the builder is exactly the case worth chasing, so it
    // stays on the list and says so. The job reaches 'Measured' inside
    // saveMeasureSheet, so a sheet saved on site shows up here immediately.
    const sentQuoteJobIds = new Set(
      quotes
        .filter(q => q.sentAt || ['Sent', 'Viewed', 'Accepted', 'Declined', 'Completed'].includes(q.status))
        .map(q => q.jobId)
        .filter(Boolean),
    );
    const draftQuoteJobIds = new Set(
      quotes.filter(q => q.status === 'Draft').map(q => q.jobId).filter(Boolean),
    );
    const measuredOn = (jobId) => {
      const ms = sheets.filter(m => m.jobId === jobId)
        .map(m => m.measureDate || m.updatedAt || m.createdAt).filter(Boolean).sort();
      return ms.length ? ms[ms.length - 1] : null;
    };
    const toQuote = jobs
      .filter(j => ['Measured', 'Quote Required'].includes(j.status) && !sentQuoteJobIds.has(j.id))
      .map(j => ({ job: j, on: measuredOn(j.id) || j.updatedAt }))
      .sort((a, b) => new Date(a.on || 0) - new Date(b.on || 0))   // longest wait first
      .map(({ job: j, on }) => {
        const waited = on ? differenceInDays(at, parseISO(on)) : null;
        return {
          id: j.id,
        jobId: j.id,
          title: nameFor(j),
          meta: [j.jobNumber, on && `measured ${dayLabel(on)}`,
            waited >= 1 ? `${waited} day${waited === 1 ? '' : 's'} ago` : null,
            draftQuoteJobIds.has(j.id) ? 'draft started' : 'no quote yet'].filter(Boolean).join(' · '),
          urgent: waited != null && waited >= 3,
          // The project, not straight into a new quote: some of these already
          // have a draft on the go, and the job is where you can see the
          // measure sheet and whatever is already started before deciding.
          to: `/jobs/${j.id}?section=quote`,
        };
      });

    const askedJobIds = new Set(reviews.map(r => r.jobId));
    const reviewReady = jobs
      .map(j => ({ job: j, finishedAt: j.completedAt || j.updatedAt }))
      .filter(({ job: j, finishedAt }) => ['Completed', 'Installed'].includes(j.status) && finishedAt
        && differenceInDays(at, parseISO(finishedAt)) <= 60
        && !askedJobIds.has(j.id)
        && phoneOf(custOf(j.customerId)))
      .sort((a, b) => new Date(b.finishedAt) - new Date(a.finishedAt))
      .map(({ job: j, finishedAt }) => ({
        id: j.id,
        jobId: j.id,
        title: nameFor(j),
        meta: [j.jobNumber, j.status, `finished ${dayLabel(finishedAt)}`].filter(Boolean).join(' · '),
        to: '/reviews',
      }));

    // Customer is waiting on a fix — the most expensive thing to leave sitting.
    const rework = jobs
      .filter(j => j.status === 'Rework')
      .map(j => ({
        id: j.id,
        jobId: j.id,
        title: nameFor(j),
        meta: [j.jobNumber, j.updatedAt && `in rework since ${dayLabel(j.updatedAt)}`]
          .filter(Boolean).join(' · '),
        urgent: true,
        to: `/jobs/${j.id}?section=delivery&delivery=install`,
      }));

    // Approved a week ago and still not Ordered — usually a forgotten supplier
    // order, which only shows up later as a blown install date.
    const notOrdered = jobs
      .filter(j => j.status === 'Approved' && j.updatedAt
        && differenceInDays(at, parseISO(j.updatedAt)) >= 7)
      .map(j => ({
        id: j.id,
        jobId: j.id,
        title: nameFor(j),
        meta: [j.jobNumber, `approved ${differenceInDays(at, parseISO(j.updatedAt))} days ago`, 'not ordered']
          .filter(Boolean).join(' · '),
        to: `/jobs/${j.id}?section=delivery&delivery=orders`,
      }));

    // Work committed, money not yet asked for. Bounded to 30 days on purpose —
    // unbounded this is 2,000+ rows of legacy imports, which is noise, not a job.
    const notInvoiced = quotes
      .filter(q => q.status === 'Accepted' && !q.xeroInvoiceId && q.acceptedAt
        && differenceInDays(at, parseISO(q.acceptedAt)) <= 30)
      .sort((a, b) => new Date(a.acceptedAt) - new Date(b.acceptedAt))
      .map(q => ({
        id: q.id,
        jobId: q.jobId,
        title: custOf(q.customerId)?.name || 'Customer',
        meta: [q.quoteNumber, `accepted ${dayLabel(q.acceptedAt)}`,
          q.grandTotal ? `$${Number(q.grandTotal).toLocaleString()}` : null].filter(Boolean).join(' · '),
        to: `/quotes/${q.id}`,
      }));

    return { agenda, tasksDue, awaitingInstaller, needsBooking, quotesToChase, reviewReady,
             rework, notOrdered, notInvoiced, toQuote, jobLabels, matchesScope, allJobs, allCustomers: customers };
  // `tick` looks unused to the linter because every list is read straight out
  // of localStorage rather than from a prop — but it is the whole point: it
  // changes on 'lusso:data-changed', and without it this memo runs once at
  // mount and the page never notices anything that happens afterwards.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick,scope,identity,now,day]);

  // Website leads are the one list that isn't mirrored into localStorage (the
  // Inbox reads them straight from Supabase too), so they load on their own.
  const [leads, setLeads] = useState([]);
  useEffect(() => {
    if (!supabase) return;
    let cancelled = false;
    supabase.from('web_enquiries')
      .select('*')
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(50)
      .then(({ data }) => {
        if (cancelled || !data) return;
        setLeads(data
          .filter(l => (l.status || 'new') === 'new')
          .map(l => ({
            id: l.id,
            record: l,
            title: l.name || 'Website enquiry',
            meta: [l.suburb, l.interest, l.phone, l.created_at && `came in ${dayLabel(l.created_at)}`]
              .filter(Boolean).join(' · '),
            urgent: true,
            to: `/inbox?lead=${encodeURIComponent(l.id)}`,
          })));
      });
    return () => { cancelled = true; };
  }, []);

  const messages=useTodayMessageFollowups(user?.id,tick);
  const jobsById=new Map(allJobs.map(j=>[j.id,j]));
  const customersById=new Map(allCustomers.map(c=>[c.id,c]));
  const messageItems=messages.items.filter(item=>{
    const record=item.row,job=jobsById.get(record.job_id||item.quote?.jobId),customer=customersById.get(record.customer_id||job?.customerId);
    return !isTodayTest({name:item.name})&&!isTodayTest(item.quote)&&!isTodayTest(job)&&!isTodayTest(customer)&&!['Lost','Cancelled'].includes(job?.status)&&(!record.job_id||jobsById.has(record.job_id))&&(!record.customer_id||customersById.has(record.customer_id))
      &&(scope==='all'||isMyTodayWork(record,job,customer,identity));
  }).map(item=>({id:item.id,kind:item.kind,title:item.name,jobId:item.row.job_id||item.quote?.jobId,
    meta:`${item.channel.toUpperCase()} · ${dayLabel(item.at)} · ${item.preview}`,action:item.kind==='reply'?'Review reply':'Review follow-up',
    to:'/inbox?message='+encodeURIComponent(item.id)+'&prepareFollowup=1'}));

  const sections = [
    {key:'messages',label:'Messages',hint:'Replies and conversations to follow up',icon:FileText,tone:'text-sky-600',items:messageItems},
    { key: 'leads',     label: 'Leads to call',       hint: 'Website enquiries nobody has picked up',  icon: Globe,        tone: 'text-amber-600',  items: leads.filter(l=>!isTodayTest(l.record)&&matchesScope(l.record)) },
    { key: 'toquote',   label: 'To quote',            hint: 'Measured, nothing sent to the customer yet', icon: Ruler,    tone: 'text-cyan-600',   items: toQuote },
    { key: 'rework',    label: 'Rework',              hint: 'Customer waiting on a fix',               icon: AlertTriangle,tone: 'text-rose-500',   items: rework },
    { key: 'tasks',     label: 'To-dos due',          hint: 'To-dos due today or overdue',  icon: Clock,        tone: 'text-orange-500', items: tasksDue },
    { key: 'invoice',   label: 'Accepted, not invoiced', hint: 'Work committed, money not asked for',  icon: Receipt,      tone: 'text-green-600',  items: notInvoiced },
    { key: 'installer', label: 'Awaiting installer',  hint: 'Sent over a day ago, still no answer',    icon: CalendarDays, tone: 'text-blue-600',   items: awaitingInstaller },
    { key: 'booking',   label: 'Ready to book',       hint: 'Approved with nothing in the diary',      icon: CalendarDays, tone: 'text-indigo-600', items: needsBooking },
    { key: 'ordering',  label: 'Not ordered yet',     hint: 'Approved a week ago, still not ordered',  icon: Package,      tone: 'text-purple-600', items: notOrdered },
    { key: 'quotes',    label: 'Quotes to chase',     hint: 'Sent 3+ days ago, no answer yet',         icon: FileText,     tone: 'text-amber-600',  items: quotesToChase },
    { key: 'reviews',   label: 'Review asks ready',   hint: 'Finished jobs worth asking',              icon: Star,         tone: 'text-yellow-500', items: reviewReady },
  ].filter(s => s.items.length > 0);

  const items=planTodayItems(sections.map(section=>({...section,action:TODAY_ACTIONS[section.key]})),day).map(item=>({...item,jobNumber:jobLabels.get(item.jobId)?.number})).filter(item=>!isTodayReminderHidden(item,overrides,now));
  const filtered=filterTodayItems(items,{filter,search});
  const groups=groupTodayByJob(filtered);
  const counts=Object.fromEntries(['reply','today','overdue','waiting'].map(key=>[key,items.filter(item=>item.bucket===key).length]));
  const collapse=useCollapsedSections('today-plan');
  const filterViews=[['all','All actions'],['reply',`Needs reply · ${counts.reply}`],['today',`Due today · ${counts.today}`],['overdue',`Overdue · ${counts.overdue}`],['waiting',`Waiting · ${counts.waiting}`]];
  function changeFilter(value){setFilter(value);setExpanded(false);}
  function updateReminder(item,reviewed=false){
    const previous=overrides[item.key];
    const values={...overrides,[item.key]:{fingerprint:todayItemFingerprint(item),...(reviewed?{reviewed:true}:{until:tomorrowStart(now)})}};
    setReminders({key:storageKey,values});setUndo({key:item.key,previous});
    try{localStorage.setItem(storageKey,JSON.stringify(values));}catch{toast('Reminder hidden for this visit. This device could not save the preference.','info');}
  }
  function undoReminder(){
    const values={...overrides};if(undo.previous)values[undo.key]=undo.previous;else delete values[undo.key];
    setReminders({key:storageKey,values});setUndo(null);try{localStorage.setItem(storageKey,JSON.stringify(values));}catch{/* current session works */}
  }
  function openItem(item){if(item.quoteId)setFollowUpId(item.quoteId);else navigate(item.to);}
  const agendaItems=agenda.filter(item=>!search.trim()||[item.title,item.meta,EVENT_TYPE_MAP[item.kind]?.label].join(' ').toLowerCase().includes(search.toLowerCase().trim()));
  const nextAppointment=agenda.find(item=>!item.allDay&&item.startAt&&Date.parse(item.startAt)>=now)?.id;
  const queueTitle=filter==='all'?'Do first':filter==='reply'?'Needs your reply':filter==='today'?'Due today':filter==='overdue'?'Overdue to-dos':'Waiting on a response';

  return <div className="workspace-dashboard mail-workspace today-plan">
    <DashboardHeader title="Today" icon={ListChecks} subtitle={`${format(new Date(now),'EEEE d MMMM')} · ${agenda.length} appointment${agenda.length===1?'':'s'} · ${items.length} open actions`} actions={
      <DashboardViews label="Work ownership" value={scope} onChange={value=>{setScope(value);setExpanded(false);}} views={[[ 'mine','My work' ],[ 'all','All work' ]]} />
    } />
    <div className="workspace-dashboard-body space-y-4">
      <div className="today-plan-controls">
        <nav aria-label="Filter Today" className="today-plan-filters">{filterViews.map(([value,label])=><button key={value} type="button" aria-pressed={filter===value} onClick={()=>changeFilter(value)}>{label}</button>)}</nav>
        <label className="today-plan-search"><Search size={15} aria-hidden="true"/><input type="search" aria-label="Search today's work" placeholder="Find customer or project" value={search} onChange={event=>{setSearch(event.target.value);setExpanded(false);}}/></label>
      </div>
      {scope==='mine'&&<p className="text-xs text-slate-500">Work assigned to you. Unassigned items are available in All work.</p>}
      {undo&&<div role="status" className="today-plan-notice">Reminder hidden. Project and task status stays unchanged. <button type="button" onClick={undoReminder} className="workspace-text-link font-semibold">Undo</button></div>}
      <div className="today-plan-columns">
        <Card className="today-plan-queue overflow-hidden">
          <div className="today-plan-card-heading"><h2>{queueTitle}</h2><p>{filter==='all'?'Customer replies, fixes and due work first. One next action per project.':`${groups.length} matching project${groups.length===1?'':'s'} or conversation${groups.length===1?'':'s'}${search?' for your search':''}.`}</p></div>
          {messages.loading&&<p role="status" className="px-5 py-2 text-xs text-slate-500">Checking messages…</p>}
          {messages.error&&<p role="status" className="px-5 py-3 text-xs text-amber-700">Messages could not be checked. <button type="button" onClick={messages.refresh} className="workspace-text-link">Retry</button></p>}
          {!groups.length?<div className="today-plan-empty"><CheckCircle2 size={24}/><h3>{search?'No matching work':filter==='all'?'You’re clear for now':'Nothing in this view'}</h3><p>{search?'Try another customer, project or task.':'Other work is still available in the filters and categories below.'}</p></div>:<ul className="divide-y divide-slate-100">
            {groups.slice(0,expanded?groups.length:6).map(group=>{
              const job=jobLabels.get(group.jobId),primary=group.items[0];
              return <li key={group.key} className="today-plan-group">
                <TodayAction item={primary} job={job} onOpen={openItem} onSnooze={item=>updateReminder(item)} onReviewed={item=>updateReminder(item,true)}/>
                {group.items.length>1&&<details className="today-plan-related"><summary>{group.items.length-1} other action{group.items.length===2?'':'s'} for this project</summary><div>{group.items.slice(1).map(item=><TodayAction key={item.key} item={item} onOpen={openItem} onSnooze={item=>updateReminder(item)} onReviewed={item=>updateReminder(item,true)}/>)}</div></details>}
              </li>;
            })}
          </ul>}
          {groups.length>6&&<button type="button" onClick={()=>setExpanded(value=>!value)} className="today-plan-show workspace-text-link">{expanded?'Show the first 6':`Show all ${groups.length} projects and conversations`}</button>}
        </Card>
        <Card className="today-plan-agenda overflow-hidden">
          <div className="today-plan-card-heading"><div className="flex items-center justify-between gap-2"><h2>Today’s appointments</h2><button type="button" className="workspace-text-link text-xs" onClick={()=>navigate('/calendar')}>Calendar <ChevronRight size={12} className="inline"/></button></div><p>Measures, installations and visits · Brisbane time</p></div>
          {!agendaItems.length?<div className="today-plan-empty"><CalendarDays size={24}/><h3>{search?'No matching appointments':'No appointments today'}</h3><p>Scheduled visits will appear here in time order.</p></div>:<ol className="today-plan-agenda-list">{agendaItems.map(item=><li key={item.id} data-next={item.id===nextAppointment||undefined}>
            <button type="button" onClick={()=>navigate(item.to)} className="today-plan-appointment">
              <span className="today-plan-clock">{item.allDay?'All day':item.startAt?new Date(item.startAt).toLocaleTimeString('en-AU',{timeZone:'Australia/Brisbane',hour:'numeric',minute:'2-digit'}):'Time TBC'}</span>
              <span className="min-w-0"><span className="block text-xs text-slate-500">{EVENT_TYPE_MAP[item.kind]?.label||'Appointment'}{item.id===nextAppointment?' · Up next':''}</span><strong className="mt-1 block text-sm">{item.title}</strong>{item.meta&&<span className="mt-1 block text-xs text-slate-500">{item.meta}</span>}</span><ChevronRight size={15} aria-hidden="true"/>
            </button>
          </li>)}</ol>}
        </Card>
      </div>
      <section className="space-y-2" aria-label="Remaining work by category">
        <div className="flex items-baseline justify-between gap-3 px-1"><h2 className="text-sm font-semibold text-slate-800">Work by category</h2><span className="text-xs text-slate-500">Includes backlog, not all due today</span></div>
        {sections.map(section=>{
          const categoryItems=filtered.filter(item=>item.sectionKey===section.key);if(!categoryItems.length)return null;
          return <CollapsibleSection key={section.key} id={section.key} collapse={collapse} defaultOpen={false} icon={section.icon} iconClass={section.tone} title={section.label} count={categoryItems.length} hint={section.hint} bodyClass="divide-y divide-slate-100">
            {categoryItems.map(item=><TodayAction key={item.key} item={item} job={jobLabels.get(item.jobId)} onOpen={openItem} onSnooze={item=>updateReminder(item)} onReviewed={item=>updateReminder(item,true)}/>)}
          </CollapsibleSection>;
        })}
      </section>
      <p className="px-1 text-xs text-slate-500">Snooze hides a reminder until tomorrow. Mark reviewed hides it until its details change. Neither completes the underlying work.</p>
    </div>
    {followUpId&&<QuoteFollowUpDialog quoteId={followUpId} user={displayName||'Admin'} onClose={()=>setFollowUpId(null)} onSent={result=>{toast(result.unconfirmed?'Follow-up accepted by the mail service but not confirmed.':'Follow-up sent.',result.unconfirmed?'info':'success');messages.refresh();window.dispatchEvent(new Event('lusso:data-changed'));}}/>}
  </div>;
}
function readReminders(key){try{return {key,values:JSON.parse(localStorage.getItem(key)||'{}')||{}};}catch{return {key,values:{}};}}
function TodayAction({item,job,onOpen,onSnooze,onReviewed}) {
  const details=job?.number?String(item.meta||'').split(' · ').filter(part=>part!==job.number).join(' · '):item.meta;
  return <div className="today-plan-action">
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-baseline gap-x-2"><h3 className="text-sm font-semibold text-slate-900">{job?.name||item.title}</h3>{job?.number&&<span className="text-xs text-slate-500">{job.number}</span>}{item.bucket==='overdue'&&<span className="text-xs font-medium text-rose-600">Overdue</span>}</div>
      <p className="mt-1 text-xs font-medium text-slate-700">{item.category}{job&&item.title!==job.name?' · '+item.title:''}</p>
      <p className="today-plan-reason">{details}</p>
    </div>
    <div className="today-plan-action-buttons">
      <button type="button" className="today-plan-primary" onClick={()=>onOpen(item)}>{item.action}</button>
      <details className="today-plan-more"><summary aria-label={`More actions for ${item.title}`}><MoreHorizontal size={17}/></summary><div>
        <button type="button" aria-label="Snooze until tomorrow" onClick={event=>{event.currentTarget.closest('details').open=false;onSnooze(item);}}>Snooze until tomorrow</button>
        <button type="button" aria-label="Mark reviewed" onClick={event=>{event.currentTarget.closest('details').open=false;onReviewed(item);}}>Mark reviewed</button>
      </div></details>
    </div>
  </div>;
}
