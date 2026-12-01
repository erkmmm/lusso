import '../styles/calendar-workspace.css';
import CalendarChoice from '../components/CalendarChoice';
import CalendarSearch from '../components/CalendarSearch';
import CalendarAgendaRail from '../components/CalendarAgendaRail';
import {CalendarDateStrip,CalendarMobileAgenda} from '../components/CalendarMobile';
import {useCalendarSlide} from '../hooks/useCalendarSlide';
import {supabase} from '../lib/supabase';
import CalendarTimeGrid from '../components/CalendarTimeGrid';
import CalendarAttendance from '../components/CalendarAttendance';
import {calendarParts,calendarClock,attendeeIds,proposeCalendarTime} from '../lib/calendarScheduling';
import {useCalendarInvitations} from '../hooks/useCalendarInvitations';
import {useAuth} from '../contexts/AuthContext';
import { HeaderFilters, HeaderFilterSelect } from '../components/WorkspaceHeaderControls';
import { DashboardViews } from '../components/WorkspaceDashboard';
import { useDataRefresh } from '../hooks/useDataRefresh';
import { useState, useMemo, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  format, startOfMonth, endOfMonth, startOfWeek, endOfWeek,
  addDays, addMonths, addWeeks,
  isSameMonth, isSameDay, parseISO, eachDayOfInterval,
} from 'date-fns';
import {
  ChevronLeft, ChevronRight, CalendarDays, CalendarPlus, LayoutList, HardHat,
  Clock, X, AlertTriangle, Package,
  Trash2, ExternalLink, MapPin, User, Edit3,
} from 'lucide-react';
import {
  getInstallRequests, getInstallers, getJobs,
  getInstaller, getJob, getCustomer, INSTALL_REQUEST_STATUS_COLORS,
  getCalendarEvents, deleteCalendarEvent,
  deleteInstallRequest, dismissJobScheduling, getDismissedSchedulingIds, getActiveEmployees,
} from '../store/data';
import CalendarEventModal from '../components/CalendarEventModal';
import {EVENT_TYPES, EVENT_TYPE_MAP} from '../lib/calendarEventTypes';
import { useProfile } from '../contexts/UserProfileContext';

// ── Helpers ───────────────────────────────────────────────────────────────────
const pickupBadge = (req) => {
  const t = req.pickupType || '';
  if (t === 'Pickup from Lusso warehouse')     return { label: 'Lusso WH',     cls: 'bg-purple-100 text-purple-700' };
  if (t === 'Pickup from one supplier')         return { label: 'Supplier',      cls: 'bg-purple-100 text-purple-700' };
  if (t === 'Pickup from multiple suppliers')   return { label: `${req.pickupLocations?.length || ''}× Pickups`, cls: 'bg-purple-100 text-purple-700' };
  if (t === 'Products already onsite')          return { label: 'Onsite',        cls: 'bg-teal-100 text-teal-700' };
  if (t === 'Service-only job')                 return { label: 'Service Only',  cls: 'bg-slate-100 text-slate-600' };
  return null;
};

const STATUS_DOT = {
  Accepted:    'bg-green-500',
  Sent:        'bg-blue-500',
  Declined:    'bg-red-400',
  Draft:       'bg-slate-400',
  Completed:   'bg-teal-500',
  Rescheduled: 'bg-amber-500',
  Cancelled:   'bg-slate-300',
  Expired:     'bg-orange-400',
  scheduled:   'bg-blue-400',
  completed:   'bg-teal-500',
  cancelled:   'bg-slate-300',
  rescheduled: 'bg-amber-500',
};

const PHONE_LAYOUT='(max-width: 699px)';
function PhoneFilterChoice({label,value,onChange,options,first}) {
  return <HeaderFilterSelect label={label} value={value} onChange={onChange} first={first}>
    {options.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
  </HeaderFilterSelect>;
}

function CalendarLegend() {
  return <div className="workspace-dashboard-legend">
        {Object.entries(STATUS_DOT).slice(0,5).map(([s, cls]) => (
          <div key={s} className="flex items-center gap-1.5 text-xs text-slate-500">
            <div className={`w-2.5 h-2.5 rounded-full ${cls}`} />
            {s}
          </div>
        ))}
        <div className="w-px bg-slate-200 mx-1 h-4 self-center" />
        {EVENT_TYPES.slice(0,4).map(t => (
          <div key={t.value} className="flex items-center gap-1.5 text-xs text-slate-500">
            <span className="text-sm leading-none">{t.icon}</span>
            {t.label}
          </div>
        ))}
      </div>;
}

const VIEW_MODES = ['Day', '3-Day', 'Work week', 'Week', 'Month', 'Agenda', 'List'];
const VIEW_LABELS = {List:'Schedule'};
const WEEK = {weekStartsOn:1};
const indexByDate=(items,keyFor)=>{
  const index=new Map();
  for(const item of items){
    const key=keyFor(item);
    if(!index.has(key))index.set(key,[]);
    index.get(key).push(item);
  }
  return index;
};
const isTimeView = mode => ['Day','3-Day','Work week','Week'].includes(mode);

// ── Main component ────────────────────────────────────────────────────────────
export default function InstallationCalendar() {
  useDataRefresh();
  const navigate = useNavigate();
  const [params,setParams] = useSearchParams();
  const { user } = useAuth();
  const { rows: invitations } = useCalendarInvitations(user?.id);
  const today = () => parseISO(calendarParts(new Date()).date);
  const linkedId = params.get('event');

  const { displayName } = useProfile() || {};

  const [current, setCurrent]   = useState(today);
  const [datesExpanded,setDatesExpanded] = useState(false);
  const [phone,setPhone] = useState(()=>window.matchMedia(PHONE_LAYOUT).matches);
  useEffect(()=>{
    const media=window.matchMedia(PHONE_LAYOUT);
    const sync=()=>setPhone(media.matches);
    media.addEventListener('change',sync);
    return ()=>media.removeEventListener('change',sync);
  },[]);
  const [agendaJump,setAgendaJump] = useState(current);
  const [minuteScale,setMinuteScale] = useState(30);
  const preferenceKey = `lusso-calendar-view-v2:${user?.id || 'staff'}`;
  const [view, updateView] = useState(() => {
    try {
      const saved = localStorage.getItem(preferenceKey);
      if (VIEW_MODES.includes(saved)) return saved;
    } catch { /* use the device default */ }
    return window.matchMedia(PHONE_LAYOUT).matches ? 'Day' : 'Week';
  });
  const setView = (mode, remember = true) => {
    updateView(mode);
    if (remember) try { localStorage.setItem(preferenceKey,mode); } catch { /* preference optional */ }
  };
  const [filterInstaller, setFilterInstaller] = useState('');
  const [filterStatus,    setFilterStatus]    = useState('');
  const [filterType,      setFilterType]      = useState('');
  const [categories,setCategories] = useState([]); // 'installs' | 'events' | ''

  // Modal / selection state
  const [selectedInstall,  setSelectedInstall]  = useState(null);
  const [activeEvent, setActiveEvent] = useState(null);
  const [newEventTime, setNewEventTime] = useState(null);
  const [staffFilter, setStaffFilter] = useState('');
  const [staffDirectory, setStaffDirectory] = useState([]);
  const [agendaRange,setAgendaRange] = useState('month');
  useEffect(()=>{
    let active = true;
    if (supabase) Promise.resolve(supabase.rpc('calendar_staff_directory')).then(({data})=>{
      if (active && data) setStaffDirectory(data);
    }).catch(()=>{});
    return ()=>{active=false;};
  },[]);
  const changeDate = (d, v) => {
    setCurrent(d); setAgendaJump(d);
    if (v) setView(v,false);
  };
  const setSelectedCalEvent = (event) => {
    if (linkedId) { const next = new URLSearchParams(params); next.delete('event'); setParams(next,{replace:true}); }
    setActiveEvent(event);
  };
  const [showNewEventModal, setShowNewEventModal] = useState(false);
  const [newEventDate,      setNewEventDate]      = useState(null);
  const [newEventJob,       setNewEventJob]       = useState(null); // { jobId, customerId } when booking from a recommendation
  const [editingEvent,      setEditingEvent]      = useState(null);
  const [proposedTime,setProposedTime] = useState(null);
  const [showDeleteInstall, setShowDeleteInstall] = useState(false);
  const [showDeleteCal,     setShowDeleteCal]     = useState(false);

  // Refresh trigger
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const refresh = () => setTick(t => t + 1);
    window.addEventListener('lusso:data-changed', refresh);
    return () => window.removeEventListener('lusso:data-changed', refresh);
  }, []);

  const installRequests = useMemo(() => getInstallRequests(),  [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const calendarEvents  = useMemo(() => getCalendarEvents(),   [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const installers      = useMemo(() => getInstallers(),       [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const employees = getActiveEmployees();
  const selectedCalEvent = (linkedId ? calendarEvents.find(e=>e.id===linkedId) : calendarEvents.find(e=>e.id===activeEvent?.id)) || activeEvent;
  const staffId = staffFilter === 'mine' ? user?.id : staffFilter;
  const visibleCalEvents = useMemo(()=>calendarEvents.filter(e=>(!categories.length||categories.includes(e.eventType||'other')) &&
    (!staffId || attendeeIds(e).includes(staffId) || (staffFilter==='mine'&&e.createdBy===staffId))),
    [calendarEvents,staffId,staffFilter,categories]);


  // ── Filter install requests ─────────────────────────────────────────────────
  const filteredInstalls = useMemo(() => installRequests.filter(r => {
    if (categories.length && !categories.includes('install')) return false;
    if (staffId && r.installerId !== staffId) return false;
    if (!r.proposedDate)                              return false;
    if (filterInstaller && r.installerId !== filterInstaller) return false;
    if (filterStatus    && r.status !== filterStatus) return false;
    return true;
  }), [installRequests, filterInstaller, filterStatus, staffId, categories]);

  // ── Get all events for a specific day ──────────────────────────────────────
  const installsByDate = useMemo(()=>indexByDate(filteredInstalls,r=>r.proposedDate.slice(0,10)),[filteredInstalls]);
  const eventsByDate = useMemo(()=>indexByDate(visibleCalEvents,e=>calendarParts(e.startAt).date),[visibleCalEvents]);
  const getInstallsForDay = day=>installsByDate.get(format(day,'yyyy-MM-dd'))||[];
  const getCalEventsForDay = day=>eventsByDate.get(format(day,'yyyy-MM-dd'))||[];

  // ── Calendar grid days ─────────────────────────────────────────────────────
  const monthDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(current), WEEK);
    const end   = endOfWeek(endOfMonth(current), WEEK);
    return eachDayOfInterval({ start, end });
  }, [current]);

  const weekDays = useMemo(() => {
    const start = startOfWeek(current, WEEK);
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }, [current]);

  const activeDays = view === 'Day' ? [current] : view === '3-Day' ? [current,addDays(current,1),addDays(current,2)] : view === 'Work week' ? weekDays.slice(0,5) : weekDays;
  const nav = dir => {
    const next = view === 'Day' || view === 'Agenda' ? addDays(current,dir)
      : view === '3-Day' ? addDays(current,dir*3)
      : view === 'Week' || view === 'Work week' ? addWeeks(current,dir)
      : view === 'Month' || agendaRange === 'month' ? addMonths(current,dir) : null;
    if (next) changeDate(next);
  };
  const stripeExpanded=datesExpanded||view==='Month';
  const stripSwipe=dir=>changeDate(stripeExpanded?addMonths(current,dir):addWeeks(current,dir));
  const swipe=useCalendarSlide({onPage:nav,enabled:phone&&['Day','3-Day'].includes(view),
    pageKey:`${view}:${format(current,'yyyy-MM-dd')}`});
  const choosePhoneDate = (day,collapse=true) => {
    changeDate(day);
    if(collapse&&view!=='Month') setDatesExpanded(false);
  };
  const phoneMainView=['Day','3-Day','Month','Agenda'].includes(view);
  const phoneWeek=phone&&['Work week','Week'].includes(view);
  const showTimeGrid=isTimeView(view)&&!phoneWeek;
  const FilterChoice=phone?PhoneFilterChoice:CalendarChoice;
  const title = view === 'Day' || view === 'Agenda' ? format(current,'EEEE d MMMM yyyy') : view === 'Month' ? format(current, 'MMMM yyyy')
    : isTimeView(view) ? `${format(activeDays[0], 'd MMM')} – ${format(activeDays.at(-1), 'd MMM yyyy')}`
    : view === 'List' && agendaRange === 'upcoming' ? 'Upcoming' : format(current, 'MMMM yyyy');

  const handleDayClick = (day, time = null) => {
    setNewEventDate(day);
    setNewEventTime(time);
    setShowNewEventModal(true);
  };

  const reviewMove = (id,day,time) => {
    const event=calendarEvents.find(item=>item.id===id);
    const proposed=proposeCalendarTime(event,format(day,'yyyy-MM-dd'),time);
    if(!proposed) return;
    setProposedTime(proposed);
    setEditingEvent(event);
  };

  const handleDeleteInstall = () => {
    if (!selectedInstall) return;
    deleteInstallRequest(selectedInstall.id); // remove only this booking, NOT the whole job
    setShowDeleteInstall(false);
    setSelectedInstall(null);
  };

  const handleDeleteCalEvent = () => {
    if (!selectedCalEvent) return;
    deleteCalendarEvent(selectedCalEvent.id, displayName);
    setShowDeleteCal(false);
    setSelectedCalEvent(null);
  };

  // ── Event pill — install request ────────────────────────────────────────────
  const InstallPill = ({ ev, compact = false, context = 'normal' }) => {
    const inst = getInstaller(ev.installerId);
    const badge = pickupBadge(ev);
    const job = getJob(ev.jobId);
    const customer = job ? getCustomer(job.customerId) : null;
    const label = customer?.name || inst?.name || 'Install';
    if(context==='agenda') return <button type="button" className="lusso-phone-agenda-event" onClick={()=>setSelectedInstall(ev)}>
      <span>{ev.arrivalTime||'All day'}</span><span className="lusso-phone-agenda-info" data-tone="install"><strong>{label}</strong><small>{[inst?.name,job?.jobNumber,ev.status].filter(Boolean).join(' · ')}</small></span>
    </button>;
    return (
      <button
        onClick={e => { e.stopPropagation(); setSelectedInstall(ev); }}
        className="lusso-calendar-event w-full text-left"
      >
        <div className={`lusso-calendar-event-card flex items-start gap-1 px-1.5 py-0.5 rounded text-xs truncate hover:opacity-80 transition-opacity ${INSTALL_REQUEST_STATUS_COLORS[ev.status] || 'bg-slate-100 text-slate-600'}`}>
          <div className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${STATUS_DOT[ev.status] || 'bg-slate-400'}`} />
          <span className="min-w-0"><strong className={context==='grid'?"lusso-grid-title":"block truncate"}>{compact ? (inst?.name?.split(' ')[0] || label) : context==='grid' ? label : (inst?.name || label)}</strong>
            {context==='grid' && inst?.name && inst.name!==label && <small className="lusso-grid-meta">{inst.name}</small>}</span>
          {badge && <Package size={9} className="flex-shrink-0 opacity-70" />}
        </div>
      </button>
    );
  };

  // ── Event pill — calendar event ─────────────────────────────────────────────
  const CalEventPill = ({ ev, compact = false, context = 'normal' }) => {
    const cfg = EVENT_TYPE_MAP[ev.eventType] || EVENT_TYPE_MAP.other;
    const label = ev.title || cfg.label;
    const clock=ev.allDay?'All day':calendarClock(ev.startAt);
    if(context==='agenda') return <button type="button" className="lusso-phone-agenda-event" onClick={()=>setSelectedCalEvent(ev)}>
      <span>{clock}</span><span className="lusso-phone-agenda-info" data-tone={ev.eventType}><strong>{label}</strong><small>{ev.location||cfg.label}</small></span>
    </button>;
    return (
      <button
        onClick={e => { e.stopPropagation(); setSelectedCalEvent(ev); }}
        className="lusso-calendar-event w-full text-left"
      >
        <div className={`lusso-calendar-event-card flex items-start gap-1 px-1.5 py-0.5 rounded text-xs truncate hover:opacity-80 transition-opacity ${cfg.pill}`} data-tone={ev.eventType} data-state={ev.status}>
          {context!=='grid' && <span className="text-[10px] leading-none flex-shrink-0">{cfg.icon}</span>}
          <span className="min-w-0"><strong className={context==='grid'?"lusso-grid-title":"block truncate"}>{context!=='grid' && !compact && !ev.allDay && `${clock} · `}{label}</strong>
          {context==='grid' && ev.location && <small className="lusso-grid-meta">{ev.location}</small>}</span>
        </div>
      </button>
    );
  };

  const timeEntries = day => [
    ...(filterType === 'events' ? [] : getInstallsForDay(day).map(ev => ({
      time: /^([01]\d|2[0-3]):[0-5]\d$/.test(ev.arrivalTime || '') ? ev.arrivalTime : '',
      endTime: ev.endTime || '',
      node: <InstallPill key={ev.id} ev={ev}/>,
      grid: <InstallPill key={ev.id} ev={ev} context="grid"/>,
      agenda: <InstallPill key={ev.id} ev={ev} context="agenda"/>,
    }))),
    ...(filterType === 'installs' ? [] : getCalEventsForDay(day).map(ev => ({
      time: ev.allDay ? '' : calendarParts(ev.startAt).time,
      endTime: calendarParts(ev.endAt).time,
      moveId: !ev.allDay && !['completed','cancelled'].includes(ev.status) ? ev.id : null,
      crossesMidnight: Boolean(ev.endAt && calendarParts(ev.endAt).date !== calendarParts(ev.startAt).date),
      node: <CalEventPill key={ev.id} ev={ev}/>,
      grid: <CalEventPill key={ev.id} ev={ev} context="grid"/>,
      agenda: <CalEventPill key={ev.id} ev={ev} context="agenda"/>,
    }))),
  ];

  const searchRecord = (event,kind) => {
    const job=getJob(event.jobId);
    const customer=getCustomer(event.customerId||job?.customerId);
    const title=event.title||customer?.name||job?.title||(kind==='install'?'Installation':'Calendar entry');
    const location=event.location||job?.siteAddress||customer?.address;
    const date=kind==='install'?event.proposedDate?.slice(0,10):calendarParts(event.startAt).date;
    const time=kind==='install'?event.arrivalTime:event.allDay?'All day':calendarClock(event.startAt);
    const category=kind==='install'?'Install':EVENT_TYPE_MAP[event.eventType]?.label;
    const names=kind==='install'?[getInstaller(event.installerId)?.name]:attendeeIds(event).map(id=>
      staffDirectory.find(p=>p.id===id)?.display_name || employees.find(p=>p.id===id)?.fullName || getInstaller(id)?.name);
    return {id:kind+':'+event.id,event,kind,date,title,detail:[date&&format(parseISO(date),'d MMM yyyy'),time,job?.jobNumber,location].filter(Boolean).join(' · '),
      search:[title,location,customer?.name,job?.jobNumber,job?.title,date,category,event.status,event.notes,...names].filter(Boolean).join(' ').toLowerCase()};
  };
  const searchRecords = ()=>[
    ...calendarEvents.map(e=>searchRecord(e,'event')),
    ...installRequests.filter(e=>e.proposedDate).map(e=>searchRecord(e,'install')),
  ].sort((a,b)=>(a.date||'').localeCompare(b.date||''));
  const selectSearchRecord = r=>{
    if(r.date)changeDate(parseISO(r.date));
    if(r.kind==='install')setSelectedInstall(r.event);else setSelectedCalEvent(r.event);
  };

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <div className="workspace-dashboard mail-workspace lusso-outlook-calendar">
      <header className="lusso-calendar-header">
        <div className="lusso-calendar-ribbon">
          <div className="lusso-calendar-identity">
            <CalendarDays size={20} aria-hidden="true" className="lusso-desktop-title-icon"/>
            <div className="lusso-calendar-name">
              <h1>Calendar</h1>
              <p>{filteredInstalls.length} install{filteredInstalls.length!==1?'s':''} · {calendarEvents.length} event{calendarEvents.length!==1?'s':''}</p>
            </div>
            <button type="button" className="lusso-phone-month-heading" aria-expanded={datesExpanded||view==='Month'} aria-controls="lusso-phone-dates"
              onClick={()=>{if(view==='Month'){setAgendaJump(current);setView('Agenda');}setDatesExpanded(view!=='Month'&&!datesExpanded);}}><span>{format(current,'MMMM')}</span></button>
          </div>
          <div className="lusso-calendar-ribbon-actions">
          <button type="button" className="lusso-new-event lusso-desktop-new-event" aria-label="New entry" onClick={() => handleDayClick(current)}>
            <CalendarPlus size={17} aria-hidden="true" /><span>New event</span>
          </button>
          <div className="lusso-calendar-quick-tools"><div className="lusso-phone-view-menu"><CalendarChoice compact icon={LayoutList} label="Calendar view" value={view}
            onChange={mode=>{setAgendaJump(current);setView(mode);setDatesExpanded(false);}} options={['Agenda','Day','3-Day','Month','Work week','Week','List'].map(value=>({value,label:VIEW_LABELS[value]||value}))}/></div>
          <CalendarSearch records={searchRecords} onOpen={selectSearchRecord}/></div>
          <HeaderFilters active={Boolean(filterInstaller || filterStatus || filterType || staffFilter || categories.length)} reset={() => { setCategories([]); setFilterInstaller(''); setFilterStatus(''); setFilterType(''); setStaffFilter(''); }}>
            <FilterChoice first label="Installer" value={filterInstaller} onChange={setFilterInstaller}
              options={[{value:'',label:'All installers'},...installers.map(i=>({value:i.id,label:i.name}))]}/>
            <FilterChoice label="Installation status" value={filterStatus} onChange={setFilterStatus}
              options={[{value:'',label:'All statuses'},...['Draft','Sent','Accepted','Declined','Completed','Rescheduled','Cancelled'].map(value=>({value,label:value}))]}/>
            <FilterChoice label="Entries" value={filterType} onChange={setFilterType}
              options={[{value:'',label:'All entries'},{value:'installs',label:'Installer requests'},{value:'events',label:'Calendar entries'}]}/>
            <FilterChoice label="Staff calendar" value={staffFilter} onChange={setStaffFilter}
              options={[{value:'',label:'Team calendar'},{value:'mine',label:'My calendar'},...staffDirectory.map(p=>({value:p.id,label:p.display_name}))]}/>
            <details className="lusso-calendar-categories">
              <summary>Event categories{categories.length>0 ? ` (${categories.length})` : ''}</summary>
              <div role="group" aria-label="Event categories">
                {EVENT_TYPES.map(type=><label key={type.value}><input type="checkbox" checked={categories.includes(type.value)}
                  onChange={event=>{const checked=event.target.checked;setCategories(items=>checked ? [...items,type.value] : items.filter(id=>id!==type.value));}}/>
                  <i aria-hidden="true" className={type.dot}/><span>{type.label}</span>
                </label>)}
              </div>
            </details>
            {phone&&<details className="lusso-phone-calendar-key"><summary>Calendar key</summary><CalendarLegend/></details>}
          </HeaderFilters>
          </div>
        </div>
        <div className="lusso-calendar-phone-only">
          <CalendarDateStrip date={current} today={today()} expanded={stripeExpanded} setExpanded={setDatesExpanded}
            onDate={choosePhoneDate} onSwipe={stripSwipe} locked={view==='Month'}
            onNavigate={phoneMainView?nav:undefined} onToday={()=>choosePhoneDate(today())}
            hasEntries={d=>(filterType!=='events'&&getInstallsForDay(d).length>0)||(filterType!=='installs'&&getCalEventsForDay(d).length>0)}/>
        </div>
      </header>
      <div className="workspace-dashboard-body space-y-4">
      {invitations.some(r=>r.response==='pending') && <section className="rounded-xl border border-blue-100 bg-blue-50 px-3 py-2" aria-label="Calendar invitations">
        <h2 className="text-sm font-semibold">Awaiting your confirmation</h2>
        {invitations.filter(r=>r.response==='pending').map(r=><button key={r.event_id} type="button"
          className="block min-h-11 text-left text-sm text-blue-800 underline"
          onClick={()=>setParams({event:r.event_id})}>{r.title} · {calendarParts(r.starts_at).date} {calendarClock(r.starts_at)}</button>)}
      </section>}
      {linkedId && !selectedCalEvent && <p role="status" className="text-sm text-slate-600">This entry is not available yet, or it was removed.</p>}

      <div className="lusso-calendar-shell">
      <div className="lusso-calendar-rail-wrap"><CalendarAgendaRail date={current} onDate={changeDate} onBook={handleDayClick} entries={timeEntries(current)} range={activeDays}/></div>
      <div className="lusso-calendar-content min-w-0">
      <div className="lusso-calendar-period" data-phone-core={phoneMainView||undefined}>
        <div className="lusso-calendar-period-leading">
          <button type="button" onClick={() => changeDate(today())} className="lusso-calendar-today">Today</button>
          <button type="button" aria-label="Previous period" disabled={view==='List' && agendaRange==='upcoming'} onClick={() => nav(-1)} className="lusso-calendar-arrow"><ChevronLeft size={17}/></button>
          <button type="button" aria-label="Next period" disabled={view==='List' && agendaRange==='upcoming'} onClick={() => nav(1)} className="lusso-calendar-arrow"><ChevronRight size={17}/></button>
          <h2 aria-live="polite">{title}</h2>
        </div>
        <div className="lusso-calendar-period-trailing">
          {view === 'List' && <div className="lusso-calendar-range"><CalendarChoice label="List range" value={agendaRange} onChange={setAgendaRange}
            options={[{value:'month',label:'Selected month'},{value:'upcoming',label:'Upcoming'}]}/></div>}
          {isTimeView(view) && <div className="lusso-desktop-view-menu"><CalendarChoice compact label="Time scale" value={minuteScale}
            onChange={setMinuteScale} options={[{value:30,label:'30 min'},{value:15,label:'15 min'}]}/></div>}
          <div className="lusso-desktop-view-menu"><DashboardViews fixed label="Calendar view" value={view} onChange={mode=>{setAgendaJump(current);setView(mode);}}
            views={VIEW_MODES.map(mode=>[mode,VIEW_LABELS[mode]||mode])}/></div>
        </div>
      </div>
      <div className="lusso-calendar-view-body" data-view={view}>
      <div className="lusso-time-pane" hidden={!showTimeGrid} {...swipe}>
      {showTimeGrid && <CalendarTimeGrid key={view} days={activeDays} selected={current} onDay={changeDate}
        getEntries={timeEntries} onBook={handleDayClick} onMove={phone?undefined:reviewMove} minuteScale={minuteScale}/>}
      </div>
      {/* ── Month view ── */}
      {view === 'Month' && (
        <div className="lusso-desktop-month overflow-hidden">
          <div className="lusso-cal-sticky grid grid-cols-7 border-b border-slate-200">
            {['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d => (
              <div key={d} className="py-2.5 text-center text-xs font-semibold text-slate-500">{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {monthDays.map((day, i) => {
              const installs = filterType === 'events' ? [] : getInstallsForDay(day);
              const calEvs = filterType === 'installs' ? [] : getCalEventsForDay(day);
              const total     = installs.length + calEvs.length;
              const inMonth   = isSameMonth(day, current);
              const todayDay  = isSameDay(day,today());
              return (
                <div
                  key={i}
                  onClick={() => handleDayClick(day)}
                  className={`min-h-[90px] p-1.5 border-b border-r border-slate-100 last:border-r-0 cursor-pointer hover:bg-slate-50/50 transition-colors ${!inMonth ? 'bg-slate-50/70' : todayDay ? 'bg-blue-50/60' : ''}`}
                >
                  <button type="button" aria-label={`Open ${format(day,'EEEE d MMMM')}`} onClick={e=>{e.stopPropagation();changeDate(day,'Day');}} className={`w-8 h-8 flex items-center justify-center text-xs font-semibold rounded-full mb-1 ${
                    todayDay ? 'bg-blue-700 text-white' : inMonth ? 'text-slate-700' : 'text-slate-300'
                  }`}>
                    {format(day, 'd')}
                  </button>
                  <div className="space-y-0.5">
                    {installs.slice(0, 2).map(ev => <InstallPill key={ev.id} ev={ev} compact />)}
                    {calEvs.slice(0, Math.max(0, 3 - installs.length)).map(ev => <CalEventPill key={ev.id} ev={ev} compact />)}
                    {total > Math.min(installs.length,2) + Math.min(calEvs.length,Math.max(0,3-installs.length)) && <button type="button" className="text-xs text-blue-700 pl-1" onClick={e=>{e.stopPropagation();changeDate(day,'Day');}}>View all {total}</button>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {phoneWeek && <CalendarMobileAgenda days={activeDays} getEntries={timeEntries} onBook={handleDayClick}
        onDay={day=>changeDate(day,'Day')} label={view==='Week'?'Weekly schedule':'Work week schedule'}/>}
      {view==='Month' && <div className="lusso-calendar-phone-only"><CalendarMobileAgenda days={[current]} getEntries={timeEntries} onBook={handleDayClick}/></div>}
      {view==='Agenda' && (phone ? <div className="lusso-agenda-pane"><CalendarMobileAgenda key="continuous" jumpDate={agendaJump} onScrollDate={setCurrent} getEntries={timeEntries} onBook={handleDayClick}/></div>
        : <CalendarMobileAgenda key="desktop" days={Array.from({length:7},(_,i)=>addDays(current,i))} getEntries={timeEntries} onBook={handleDayClick}/>)}

      {/* ── List view ── */}
      {view === 'List' && (() => {
        const listInstalls = (filterType === 'events' ? [] : filteredInstalls)
          .filter(r => r.proposedDate && (agendaRange==='upcoming' ? r.proposedDate.slice(0,10)>=format(today(),'yyyy-MM-dd') : isSameMonth(parseISO(r.proposedDate), current)))
          .sort((a, b) => new Date(a.proposedDate) - new Date(b.proposedDate));

        const listCalEvs = (filterType === 'installs' ? [] : visibleCalEvents)
          .filter(e => e.startAt && (agendaRange==='upcoming' ? calendarParts(e.startAt).date >= format(today(),'yyyy-MM-dd') : calendarParts(e.startAt).date?.slice(0,7) === format(current,'yyyy-MM')))
          .sort((a, b) => new Date(a.startAt) - new Date(b.startAt));

        if (listInstalls.length === 0 && listCalEvs.length === 0) {
          return (
            <div className="p-12 text-center">
              <CalendarDays size={32} className="text-slate-300 mx-auto mb-3" />
              <p className="text-slate-500 text-sm">No entries scheduled for this period.</p>
              <button
                onClick={() => { handleDayClick(current); }}
                className="mt-3 text-sm text-amber-600 hover:underline"
              >
                + Create new entry
              </button>
            </div>
          );
        }

        return (
          <div className="lusso-row-stack lusso-calendar-list">
            {[...listInstalls.map(req => {
              const inst = getInstaller(req.installerId);
              const job  = getJob(req.jobId);
              const cust = job ? getCustomer(job.customerId) : null;
              return {at:`${req.proposedDate.slice(0,10)}T${req.arrivalTime || '00:00'}`, node:(
                <button key={req.id} onClick={() => setSelectedInstall(req)}
                  className="lusso-row-hit w-full flex items-center gap-3 px-3 py-2.5 text-left group">
                  <div className="w-10 text-center shrink-0">
                    <div className="text-xs text-slate-400 uppercase">{format(parseISO(req.proposedDate), 'EEE')}</div>
                    <div className="lusso-row-primary text-lg leading-tight">{format(parseISO(req.proposedDate), 'd')}</div>
                    <div className="text-xs text-slate-500">{format(parseISO(req.proposedDate), 'MMM')}</div>
                  </div>
                  <div className="w-px self-stretch bg-slate-100" />
                  <div className="lusso-row-icon">
                    <HardHat size={14} className="text-slate-500" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-0.5">
                      <span className="font-semibold text-slate-900 text-sm">{cust?.name || 'Install'}</span>
                      {job && <span className="text-slate-400 text-xs">{job.jobNumber}</span>}
                      <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${INSTALL_REQUEST_STATUS_COLORS[req.status] || 'bg-slate-100'}`}>{req.status}</span>
                    </div>
                    <div className="text-xs text-slate-500 flex flex-wrap gap-3">
                      {inst && <span className="flex items-center gap-1"><HardHat size={11} />{inst.name}</span>}
                      {req.arrivalTime && <span className="flex items-center gap-1"><Clock size={11} />{req.arrivalTime}</span>}
                    </div>
                  </div>
                  <ChevronRight size={16} className="text-slate-300 group-hover:text-amber-500 flex-shrink-0 transition-colors" />
                </button>
              )};
            }),
            ...listCalEvs.map(ev => {
              const cfg  = EVENT_TYPE_MAP[ev.eventType] || EVENT_TYPE_MAP.other;
              const cust = ev.customerId ? getCustomer(ev.customerId) : null;
              const job  = ev.jobId ? getJob(ev.jobId) : null;
              const parts = calendarParts(ev.startAt);
              return {at:`${parts.date}T${ev.allDay ? '00:00' : parts.time}`, node:(
                <button key={ev.id} onClick={() => setSelectedCalEvent(ev)}
                  className="lusso-row-hit w-full flex items-center gap-3 px-3 py-2.5 text-left group">
                  <div className="w-10 text-center shrink-0">
                    <div className="text-xs text-slate-400 uppercase">{format(parseISO(calendarParts(ev.startAt).date), 'EEE')}</div>
                    <div className="lusso-row-primary text-lg leading-tight">{format(parseISO(calendarParts(ev.startAt).date), 'd')}</div>
                    <div className="text-xs text-slate-500">{format(parseISO(calendarParts(ev.startAt).date), 'MMM')}</div>
                  </div>
                  <div className="w-px self-stretch bg-slate-100" />
                  <div className={`lusso-row-icon ${cfg.pill}`}>
                    <span className="text-base leading-none">{cfg.icon}</span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-0.5">
                      <span className="font-semibold text-slate-900 text-sm">{ev.title || cfg.label}</span>
                      <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${cfg.pill}`}>{cfg.label}</span>
                      <span className="text-xs text-slate-400 px-2 py-0.5 rounded-full bg-slate-100 capitalize">{ev.status}</span>
                    </div>
                    <div className="text-xs text-slate-500 flex flex-wrap gap-3">
                      {cust && <span className="flex items-center gap-1"><User size={11} />{cust.name}</span>}
                      {job  && <span className="flex items-center gap-1">{job.jobNumber}</span>}
                      {!ev.allDay && ev.startAt && <span className="flex items-center gap-1"><Clock size={11} />{calendarClock(ev.startAt)}</span>}
                      {ev.location && <span className="flex items-center gap-1"><MapPin size={11} />{ev.location}</span>}
                    </div>
                  </div>
                  <ChevronRight size={16} className="text-slate-300 group-hover:text-amber-500 flex-shrink-0 transition-colors" />
                </button>
              )};
            })].sort((a,b)=>a.at.localeCompare(b.at)).map(e=>e.node)}
          </div>
        );
      })()}

      </div>
      </div>
      <button type="button" className="lusso-new-event lusso-phone-new-event" aria-label="New entry" onClick={()=>handleDayClick(current)}>
        <CalendarPlus size={19} aria-hidden="true"/><span>New entry</span>
      </button>
      </div>
      <div className="lusso-calendar-desktop-legend"><CalendarLegend/></div>

      {/* Unscheduled installs reminder */}
      <NeedsInstaller phone={phone} navigate={navigate} onSchedule={(job) => {
        setNewEventJob({ jobId: job.id, customerId: job.customerId });
        setNewEventDate(null);
        setShowNewEventModal(true);
      }} />

      {/* ── Install request detail modal ── */}
      {selectedInstall && !showDeleteInstall && (() => {
        const job  = getJob(selectedInstall.jobId);
        const cust = job ? getCustomer(job.customerId) : null;
        const inst = getInstaller(selectedInstall.installerId);
        return (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setSelectedInstall(null)}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 space-y-4" onClick={e => e.stopPropagation()}>
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-xs font-semibold bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full">🔧 Install</span>
                  </div>
                  <h3 className="font-bold text-slate-900 text-base truncate">{cust?.name || 'Customer'}</h3>
                  <div className="flex items-center gap-2 mt-1">
                    {job && <span className="text-xs text-slate-400">{job.jobNumber}</span>}
                    <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${INSTALL_REQUEST_STATUS_COLORS[selectedInstall.status] || 'bg-slate-100 text-slate-600'}`}>
                      {selectedInstall.status}
                    </span>
                  </div>
                </div>
                <button onClick={() => setSelectedInstall(null)} className="text-slate-400 hover:text-slate-600 flex-shrink-0">
                  <X size={18} />
                </button>
              </div>
              <div className="text-sm text-slate-600 space-y-1.5">
                {selectedInstall.proposedDate && (
                  <div className="flex items-center gap-2">
                    <CalendarDays size={14} className="text-slate-400" />
                    <span>{format(parseISO(selectedInstall.proposedDate), 'EEEE, d MMMM yyyy')}</span>
                  </div>
                )}
                {inst && <div className="flex items-center gap-2"><HardHat size={14} className="text-slate-400" /><span>{inst.name}</span></div>}
                {selectedInstall.arrivalTime && (
                  <div className="flex items-center gap-2"><Clock size={14} className="text-slate-400" /><span>{selectedInstall.arrivalTime}</span></div>
                )}
                {selectedInstall.suburb && <div className="text-xs text-slate-500">{selectedInstall.suburb}</div>}
              </div>
              <div className="flex gap-2 pt-1">
                <button onClick={() => { setSelectedInstall(null); navigate(`/jobs/${selectedInstall.jobId}`); }}
                  className="flex-1 flex items-center justify-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-white text-sm font-semibold py-2.5 rounded-xl transition-colors">
                  <ExternalLink size={14} /> View Job
                </button>
                <button onClick={() => setShowDeleteInstall(true)}
                  className="flex items-center justify-center gap-1.5 border border-red-200 text-red-500 hover:bg-red-50 text-sm font-medium px-4 py-2.5 rounded-xl transition-colors">
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── Calendar event detail modal ── */}
      {selectedCalEvent && !showDeleteCal && (() => {
        const cfg  = EVENT_TYPE_MAP[selectedCalEvent.eventType] || EVENT_TYPE_MAP.other;
        const cust = selectedCalEvent.customerId ? getCustomer(selectedCalEvent.customerId) : null;
        const job  = selectedCalEvent.jobId ? getJob(selectedCalEvent.jobId) : null;
        return (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setSelectedCalEvent(null)}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 space-y-4" onClick={e => e.stopPropagation()}>
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${cfg.pill}`}>
                    {cfg.icon} {cfg.label}
                  </span>
                  <h3 className="font-bold text-slate-900 text-base mt-1.5">{selectedCalEvent.title || cfg.label}</h3>
                  {(cust || job) && (
                    <p className="text-sm text-slate-500 mt-0.5">
                      {cust?.name}{job ? ` · ${job.jobNumber}` : ''}
                    </p>
                  )}
                </div>
                <button aria-label="Close entry" onClick={() => setSelectedCalEvent(null)} className="text-slate-400 hover:text-slate-600 flex-shrink-0"><X size={18} /></button>
              </div>
              <div className="text-sm text-slate-600 space-y-1.5">
                {selectedCalEvent.startAt && (
                  <div className="flex items-center gap-2">
                    <CalendarDays size={14} className="text-slate-400" />
                    <span>
                      {format(parseISO(calendarParts(selectedCalEvent.startAt).date), 'EEEE, d MMMM yyyy')}
                      {!selectedCalEvent.allDay && (
                        <span className="ml-1 text-slate-400">
                          {calendarClock(selectedCalEvent.startAt)}
                          {selectedCalEvent.endAt && ` – ${calendarClock(selectedCalEvent.endAt)}`}
                        </span>
                      )}
                    </span>
                  </div>
                )}
                {selectedCalEvent.location && (
                  <div className="flex items-center gap-2"><MapPin size={14} className="text-slate-400" /><span>{selectedCalEvent.location}</span></div>
                )}
                {selectedCalEvent.notes && (
                  <div className="bg-slate-50 rounded-lg px-3 py-2 text-xs text-slate-600 mt-2">{selectedCalEvent.notes}</div>
                )}
                <span className={`inline-block text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 capitalize`}>{selectedCalEvent.status}</span>
              </div>
              <CalendarAttendance key={selectedCalEvent.id} event={selectedCalEvent} fallbackNames={attendeeIds(selectedCalEvent).map(id=>({
                id, name: employees.find(p=>p.id===id)?.fullName || getInstaller(id)?.name || 'Team member',
              }))}/>
              <div className="flex gap-2 pt-1">
                {job && (
                  <button onClick={() => { setSelectedCalEvent(null); navigate(`/jobs/${job.id}`); }}
                    className="flex-1 flex items-center justify-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-white text-sm font-semibold py-2.5 rounded-xl transition-colors">
                    <ExternalLink size={14} /> View Job
                  </button>
                )}
                <button aria-label="Edit calendar entry" onClick={() => { setEditingEvent(selectedCalEvent); setSelectedCalEvent(null); }}
                  className="flex items-center justify-center gap-1.5 border border-slate-200 text-slate-600 hover:bg-slate-50 text-sm font-medium px-4 py-2.5 rounded-xl transition-colors">
                  <Edit3 size={14} />
                </button>
                <button aria-label="Delete calendar entry" onClick={() => setShowDeleteCal(true)}
                  className="flex items-center justify-center gap-1.5 border border-red-200 text-red-500 hover:bg-red-50 text-sm font-medium px-4 py-2.5 rounded-xl transition-colors">
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── Delete install confirm ── */}
      {selectedInstall && showDeleteInstall && (() => {
        const job  = getJob(selectedInstall.jobId);
        const cust = job ? getCustomer(job.customerId) : null;
        return (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center flex-shrink-0">
                  <Trash2 size={18} className="text-red-500" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900">Remove this booking?</h3>
                  <p className="text-sm text-slate-500 mt-1">
                    This removes the installation booking for <strong>{cust?.name || 'this job'}</strong>{job?.jobNumber ? ` (${job.jobNumber})` : ''} from the calendar. The job and everything else on it stay.
                  </p>
                </div>
              </div>
              <div className="flex gap-3">
                <button onClick={() => setShowDeleteInstall(false)} className="flex-1 border border-slate-200 text-slate-600 hover:bg-slate-50 text-sm font-medium py-2.5 rounded-xl">Cancel</button>
                <button onClick={handleDeleteInstall} className="flex-1 bg-red-500 hover:bg-red-600 text-white text-sm font-semibold py-2.5 rounded-xl">Remove booking</button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── Delete calendar event confirm ── */}
      {selectedCalEvent && showDeleteCal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center flex-shrink-0">
                <Trash2 size={18} className="text-red-500" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900">Delete this entry?</h3>
                <p className="text-sm text-slate-500 mt-1">
                  "{selectedCalEvent.title || EVENT_TYPE_MAP[selectedCalEvent.eventType]?.label}" will be permanently removed.
                </p>
              </div>
            </div>
            <div className="flex gap-3">
              <button onClick={() => setShowDeleteCal(false)} className="flex-1 border border-slate-200 text-slate-600 hover:bg-slate-50 text-sm font-medium py-2.5 rounded-xl">Cancel</button>
              <button onClick={handleDeleteCalEvent} className="flex-1 bg-red-500 hover:bg-red-600 text-white text-sm font-semibold py-2.5 rounded-xl">Delete</button>
            </div>
          </div>
        </div>
      )}

      {/* ── New / Edit calendar event modal ── */}
      {(showNewEventModal || editingEvent) && (
        <CalendarEventModal
          initialDate={newEventDate}
          initialTime={newEventTime}
          initialJobId={newEventJob?.jobId || null}
          initialCustomerId={newEventJob?.customerId || null}
          eventToEdit={editingEvent}
          proposedTime={proposedTime}
          onSave={event => { changeDate(parseISO(calendarParts(event.startAt).date)); setSelectedCalEvent(event); }}
          onClose={() => { setShowNewEventModal(false); setNewEventDate(null); setNewEventTime(null); setNewEventJob(null); setEditingEvent(null); setProposedTime(null); }}
        />
      )}
      </div>
    </div>
  );
}

// ── Unscheduled jobs widget ───────────────────────────────────────────────────
// Strip the boilerplate quote prefix so each job shows its distinguishing detail
// (e.g. the order number / unit) — the same customer can have several jobs.
const jobDetail = (job) =>
  (job.title || '').replace(/^Lusso Fashion for Windows\s*(Quotation)?\s*(for|\/)?\s*/i, '').trim();

function NeedsInstaller({ phone, navigate, onSchedule }) {
  useDataRefresh();
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [confirm, setConfirm]   = useState(null); // null | string[] (job ids pending dismissal)

  const jobs = getJobs().filter(j => ['Received','Approved','Ordered'].includes(j.status));
  const requests = getInstallRequests();
  // A job counts as scheduled once it has an install request OR an install entry
  // booked on the calendar (so booking via the quick popup clears it from here).
  const installEvents = getCalendarEvents().filter(e => e.eventType === 'install' && !e.deletedAt);
  const dismissedIds = getDismissedSchedulingIds();
  const unscheduled = jobs.filter(j =>
    !dismissedIds.has(j.id) &&
    !requests.some(r => r.jobId === j.id && r.status !== 'Declined' && r.status !== 'Cancelled') &&
    !installEvents.some(e => e.jobId === j.id)
  );
  if (unscheduled.length === 0) return null;

  // Selection only counts jobs that are still visible (one scheduled/dismissed
  // elsewhere shouldn't linger as a phantom selection).
  const visibleIds = new Set(unscheduled.map(j => j.id));
  const selectedVisible = [...selected].filter(id => visibleIds.has(id));
  const allSelected = selectedVisible.length === unscheduled.length;

  const toggle = (id) => setSelected(prev => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(unscheduled.map(j => j.id)));
  const exitSelect = () => { setSelectMode(false); setSelected(new Set()); };

  const runDismiss = () => {
    dismissJobScheduling(confirm);
    exitSelect();
    setConfirm(null);
  };

  const confirmCount = confirm?.length || 0;
  const confirmName = confirmCount === 1
    ? (() => { const j = unscheduled.find(x => x.id === confirm[0]); const c = j && getCustomer(j.customerId); return c?.name || j?.jobNumber || 'this job'; })()
    : '';

  const panel = (
    <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
      <div className="flex items-center gap-2 mb-3">
        <AlertTriangle size={15} className="text-amber-600" />
        <h3 className="font-semibold text-amber-800 text-sm flex-1">{unscheduled.length} job{unscheduled.length !== 1 ? 's' : ''} needing installation scheduling</h3>
        {selectMode ? (
          <button onClick={toggleAll}
            className="flex-shrink-0 text-xs font-medium text-amber-700 hover:text-amber-900 transition-colors">
            {allSelected ? 'Clear all' : 'Select all'}
          </button>
        ) : (
          <button onClick={() => setSelectMode(true)}
            className="flex-shrink-0 text-xs font-medium text-amber-700 hover:text-amber-900 transition-colors">
            Select
          </button>
        )}
      </div>

      {/* Bulk action bar — only while in select mode */}
      {selectMode && (
        <div className="flex items-center gap-2 mb-2.5 bg-white/60 border border-amber-200 rounded-lg px-3 py-2">
          <span className="text-xs font-medium text-amber-800 flex-1">
            {selectedVisible.length ? `${selectedVisible.length} selected` : 'Tap jobs to select'}
          </span>
          <button onClick={exitSelect}
            className="text-xs font-medium text-slate-500 hover:text-slate-800 px-2 py-1">Cancel</button>
          <button onClick={() => setConfirm(selectedVisible)} disabled={!selectedVisible.length}
            className="flex items-center gap-1 text-xs font-semibold text-white bg-red-500 hover:bg-red-600 disabled:opacity-40 disabled:hover:bg-red-500 rounded-lg px-2.5 py-1.5 transition-colors">
            <Trash2 size={13} /> Dismiss{selectedVisible.length ? ` (${selectedVisible.length})` : ''}
          </button>
        </div>
      )}

      <div className="space-y-1.5">
        {unscheduled.map(job => {
          const cust = getCustomer(job.customerId);
          const raw = jobDetail(job);
          const detail = raw && raw !== cust?.name ? raw : ''; // hide when it just repeats the name
          const isSel = selected.has(job.id);
          return (
            <div key={job.id}
              onClick={selectMode ? () => toggle(job.id) : undefined}
              className={`flex items-center gap-2 rounded-lg px-3 py-2 border transition-colors ${
                selectMode ? 'cursor-pointer bg-white ' + (isSel ? 'ring-2 ring-inset ring-amber-500 border-amber-500' : 'border-amber-100 hover:border-amber-300') : 'bg-white border-amber-100'
              }`}>
              {selectMode && (
                <input type="checkbox" checked={isSel} readOnly tabIndex={-1}
                  className="flex-shrink-0 w-4 h-4 accent-amber-500 pointer-events-none"
                  aria-label={`Select ${cust?.name || job.jobNumber}`} />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-xs text-amber-900">
                  <span className="font-semibold flex-shrink-0">{job.jobNumber}</span>
                  <span className="truncate">{cust?.name}</span>
                </div>
                {detail && <p className="text-[11px] text-amber-500 truncate mt-0.5">{detail}</p>}
              </div>
              {!selectMode && (
                <>
                  <button onClick={() => navigate(`/jobs/${job.id}`)}
                    className="flex-shrink-0 text-xs font-medium text-slate-500 hover:text-slate-800 border border-slate-200 hover:bg-slate-50 rounded-lg px-2.5 py-1.5 transition-colors">
                    View
                  </button>
                  <button onClick={() => onSchedule(job)}
                    className="flex-shrink-0 text-xs font-semibold text-white bg-amber-500 hover:bg-amber-400 rounded-lg px-2.5 py-1.5 transition-colors">
                    Schedule
                  </button>
                  <button onClick={() => setConfirm([job.id])} title="Dismiss from this list"
                    className="flex-shrink-0 text-slate-300 hover:text-red-500 p-1.5 transition-colors">
                    <X size={15} />
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>

      {/* ── Dismiss confirmation ── */}
      {confirm && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setConfirm(null)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 space-y-4" onClick={e => e.stopPropagation()}>
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center flex-shrink-0">
                <AlertTriangle size={18} className="text-amber-600" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900">
                  {confirmCount > 1 ? `Dismiss ${confirmCount} jobs?` : 'Dismiss this job?'}
                </h3>
                <p className="text-sm text-slate-500 mt-1">
                  {confirmCount > 1
                    ? <>These <strong>{confirmCount}</strong> jobs will be removed from the scheduling reminder. Their status isn't changed — booking an install later still works normally.</>
                    : <><strong>{confirmName}</strong> will be removed from the scheduling reminder. Its status isn't changed — you can still book an install later.</>}
                </p>
              </div>
            </div>
            <div className="flex gap-3">
              <button onClick={() => setConfirm(null)} className="flex-1 border border-slate-200 text-slate-600 hover:bg-slate-50 text-sm font-medium py-2.5 rounded-xl">Cancel</button>
              <button onClick={runDismiss} className="flex-1 bg-amber-500 hover:bg-amber-400 text-white text-sm font-semibold py-2.5 rounded-xl">
                {confirmCount > 1 ? `Dismiss ${confirmCount}` : 'Dismiss'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
  return phone ? <details className="lusso-phone-scheduling">
    <summary>{unscheduled.length} job{unscheduled.length===1?'':'s'} to schedule</summary>
    <div className="lusso-phone-scheduling-panel">{panel}</div>
  </details> : panel;
}
