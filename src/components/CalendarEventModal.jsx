import CalendarChoice from './CalendarChoice';
import {useCalendarDismiss} from '../hooks/useCalendarDismiss';
import {EVENT_TYPES, EVENT_TYPE_MAP} from '../lib/calendarEventTypes';
/**
 * CalendarEventModal — Create or edit a calendar entry.
 *
 * Props:
 *   initialDate        Date | string | null  — pre-fills the date field
 *   initialCustomerId  string | null
 *   initialJobId       string | null
 *   eventToEdit        object | null         — pass to edit an existing event
 *   onSave(event)      callback after save
 *   onClose()          callback to dismiss
 */

import { useState, useMemo, useEffect, useRef, useId, useCallback } from 'react';
import { createPortal } from 'react-dom';
import AddressAutocomplete from './AddressAutocomplete';
import { toast } from './ToastContainer';
import { format, parseISO, addWeeks } from 'date-fns';
import { v4 as uuidv4 } from 'uuid';
import { X } from 'lucide-react';
import {
  getCustomers, getJobs, getMeasureSheets, getJob, getCustomer,
  getActiveInstallers, getActiveEmployees, getCalendarEvents,
  saveCalendarEvent,
} from '../store/data';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { attendeeIds, calendarParts, calendarTimes, conflictsFor, nextClock, searchCalendarJobs } from '../lib/calendarScheduling';
import { useProfile } from '../contexts/UserProfileContext';

// ── Event type config ─────────────────────────────────────────────────────────
// ── Status options ────────────────────────────────────────────────────────────
const STATUSES = [
  { value: 'scheduled',   label: 'Scheduled'   },
  { value: 'completed',   label: 'Completed'   },
  { value: 'cancelled',   label: 'Cancelled'   },
  { value: 'rescheduled', label: 'Rescheduled' },
];

// ── Toggle component (reuse Dashboard pattern) ────────────────────────────────
function Toggle({ on, onChange }) {
  return (
    <button
      type="button"
      role="switch" aria-label="All day" aria-checked={on}
      onClick={() => onChange(!on)}
      className={`relative w-9 h-5 rounded-full transition-colors duration-200 flex-shrink-0 ${on ? 'bg-amber-500' : 'bg-slate-200'}`}
    >
      <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow-sm transition-transform duration-200 ${on ? 'translate-x-4' : 'translate-x-0.5'}`} />
    </button>
  );
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function toDateStr(value) {
  if (value instanceof Date) return format(value, 'yyyy-MM-dd');
  return calendarParts(value).date || calendarParts(new Date()).date;
}
function toTimeStr(value, fallback) { return calendarParts(value).time || fallback; }

// ── Component ─────────────────────────────────────────────────────────────────
export default function CalendarEventModal({
  initialDate       = null,
  initialTime       = null,
  initialType       = null,
  initialCustomerId = null,
  initialJobId      = null,
  eventToEdit       = null,
  proposedTime      = null,
  onSave,
  onClose,
}) {
  const { displayName } = useProfile() || {};
  const { user } = useAuth();
  const titleId = useId();
  const formRef = useRef(null);
  const linkPickerRef = useRef(null);
  const linkInputRef = useRef(null);
  const isEdit = Boolean(eventToEdit);

  // ── Form state ──────────────────────────────────────────────────────────────
  const [type,       setType]       = useState(eventToEdit?.eventType || initialType || 'install');
  const [title,      setTitle]      = useState(eventToEdit?.title        || '');
  const [custId,     setCustId]     = useState(eventToEdit?.customerId   || initialCustomerId || '');
  const [jobId,      setJobId]      = useState(eventToEdit?.jobId        || initialJobId      || '');
  const [msId,       setMsId]       = useState(eventToEdit?.measureSheetId || '');
  const [assignedTo, setAssignedTo] = useState(eventToEdit?.assignedTo  || '');
  const [date,       setDate]       = useState(
    eventToEdit?.startAt ? toDateStr(proposedTime?.startAt || eventToEdit.startAt) : toDateStr(initialDate)
  );
  const [startTime,  setStartTime]  = useState(toTimeStr(proposedTime?.startAt || eventToEdit?.startAt, initialTime || '09:00'));
  const [endTime,    setEndTime]    = useState(toTimeStr(proposedTime?.endAt || eventToEdit?.endAt, initialTime ? nextClock(initialTime) : initialType === 'check_measure' ? '09:30' : '11:00'));
  const [allDay,     setAllDay]     = useState(eventToEdit?.allDay   ?? false);
  const [location,   setLocation]   = useState(eventToEdit?.location ?? (getJob(initialJobId)?.siteAddress || getJob(initialJobId)?.address || getCustomer(initialCustomerId)?.address || ''));
  const [notes,      setNotes]      = useState(eventToEdit?.notes    ?? '');
  const [status,     setStatus]     = useState(eventToEdit?.status   || 'scheduled');
  const [saving,     setSaving]     = useState(false);
  const [errors,     setErrors]     = useState({});
  const [attendees, setAttendees] = useState(() => attendeeIds(eventToEdit).filter(id => id !== eventToEdit?.assignedTo));
  const [staffSearch, setStaffSearch] = useState('');
  const [jobQuery, setJobQuery] = useState('');
  const [jobPicker, setJobPicker] = useState(false);
  const dismissPicker = useCallback(()=>setJobPicker(false),[]);
  useCalendarDismiss(jobPicker,linkPickerRef,linkInputRef,dismissPicker);
  const [staff, setStaff] = useState([]);
  const [directoryState, setDirectoryState] = useState(supabase ? 'loading' : 'offline');
  useEffect(() => {
    let alive = true;
    if (supabase) Promise.resolve(supabase.rpc('calendar_staff_directory')).then(({data,error}) => {
      if (!alive) return;
      setStaff(error ? [] : data || []);
      setDirectoryState(error ? 'offline' : 'ready');
    }).catch(() => { if (alive) setDirectoryState('offline'); });
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    const previous = document.activeElement;
    const modal = formRef.current;
    const targets = () => [...modal.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)')].filter(el => el.getClientRects().length);
    targets()[0]?.focus();
    function keydown(event) {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); document.getElementById(`${modal.getAttribute('aria-labelledby')}-close`)?.click(); }
      if (event.key !== 'Tab') return;
      const nodes = targets(), first = nodes[0], last = nodes.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
    modal.addEventListener('keydown', keydown);
    return () => { modal.removeEventListener('keydown', keydown); previous?.focus(); };
  }, []);


  // ── Data for selectors ──────────────────────────────────────────────────────
  const customers = useMemo(() => getCustomers(), []);

  const jobs = useMemo(() => getJobs(), []);
  const names = useMemo(() => new Map(customers.map(c => [c.id, c.name])), [customers]);
  const jobResults = useMemo(() => searchCalendarJobs(jobs, names, jobQuery, ''), [jobs, names, jobQuery]);
  const customerResults = useMemo(()=>{
    const parts = jobQuery.toLowerCase().trim().split(/\s+/).filter(Boolean);
    return customers.filter(c=>!c.deletedAt && parts.every(term=>[c.name,c.address].join(' ').toLowerCase().includes(term))).slice(0,jobQuery.trim()?8:4);
  },[customers,jobQuery]);
  const measureSheets = useMemo(() => {
    const all = getMeasureSheets();
    if (jobId)  return all.filter(m => m.jobId === jobId);
    if (custId) return all.filter(m => m.customerId === custId);
    return all;
  }, [custId, jobId]);

  // Assignee options — filtered by event type
  const assigneeOptions = useMemo(() => {
    const employees  = getActiveEmployees();
    const installers = getActiveInstallers();

    if (type === 'install' || type === 'service') {
      const installerList = installers.map(i => ({
        id: i.id, name: i.name, role: 'Installer', source: 'installer',
      }));
      const installerEmpList = employees
        .filter(e => e.role === 'Installer' && !installers.find(i => i.email && i.email === e.email))
        .map(e => ({ id: e.id, name: e.fullName, role: e.role, source: 'employee' }));
      return [...installerList, ...installerEmpList];
    }
    if (type === 'measure' || type === 'check_measure') {
      return employees
        .filter(e => ['Measurer', 'Salesperson', 'Manager', 'Admin'].includes(e.role))
        .map(e => ({ id: e.id, name: e.fullName, role: e.role, source: 'employee' }));
    }
    if (type === 'consult') {
      return employees
        .filter(e => ['Salesperson', 'Manager', 'Admin', 'Office Staff'].includes(e.role))
        .map(e => ({ id: e.id, name: e.fullName, role: e.role, source: 'employee' }));
    }
    return employees.map(e => ({ id: e.id, name: e.fullName, role: e.role, source: 'employee' }));
  }, [type]);

  // Linked records for smart defaults
  const selectedJob  = useMemo(() => jobId  ? getJob(jobId)       : null, [jobId]);
  const selectedCust = useMemo(() => custId ? getCustomer(custId) : null, [custId]);

  // Auto-generate title placeholder
  const autoTitle = () => {
    const typeLabel = EVENT_TYPE_MAP[type]?.label || type;
    const name = selectedCust?.name || '';
    return name ? `${typeLabel} — ${name}` : typeLabel;
  };

  // ── Handlers ────────────────────────────────────────────────────────────────
  const selectLink = (customerId, projectId = '') => {
    const next = projectId ? getJob(projectId) : null;
    const addr = next?.siteAddress || next?.address || getCustomer(customerId)?.address;
    if (!location || location === addressSuggestion) setLocation(addr || '');
    setCustId(customerId);
    setJobId(projectId);
    setMsId('');
    dismissPicker();
    setJobQuery('');
  };
  const clearLink = () => {
    selectLink('');
    setJobPicker(true);
    requestAnimationFrame(()=>linkInputRef.current?.focus());
  };
  const handleLinkKeys = event => {
    if (!['ArrowDown','ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    const buttons = [...linkPickerRef.current.querySelectorAll('[data-calendar-link-option]')];
    const index = buttons.indexOf(document.activeElement);
    const next = event.key==='ArrowDown' ? Math.min(index+1,buttons.length-1) : Math.max(-1,index-1);
    if (next === -1) linkInputRef.current?.focus();
    else buttons[next]?.focus();
  };

  const handleFillAddress = () => {
    const addr = selectedJob?.siteAddress || selectedJob?.address || selectedCust?.address;
    if (addr) setLocation(addr);
  };

  const participantIds = [...new Set([assignedTo, ...attendees].filter(Boolean))];
  const conflicts = conflictsFor(getCalendarEvents(), participantIds, calendarTimes(date, startTime, endTime, allDay), eventToEdit?.id);
  const handleSave = async submit => {
    submit.preventDefault();
    if (saving) return;
    if (proposedTime) {
      const latest=getCalendarEvents().find(e=>e.id===eventToEdit.id);
      if(!latest || latest.startAt!==eventToEdit.startAt || latest.endAt!==eventToEdit.endAt || latest.status!==eventToEdit.status){
        setErrors({endTime:'This entry changed while you were editing. Close this form and reopen the latest entry.'});
        return;
      }
    }
    const fields = new FormData(submit.currentTarget);
    const savedDate = String(fields.get('entryDate') ?? date);
    const start = String(fields.get('entryStart') ?? startTime);
    const end = String(fields.get('entryEnd') ?? endTime);
    const times = calendarTimes(savedDate, start, end, allDay);
    if (!times) { setErrors({ endTime: 'Choose a valid date and an end time after the start.' }); return; }
    setErrors({});
    setSaving(true);

    const event = {
      id:              eventToEdit?.id || uuidv4(),
      title:           title.trim() || autoTitle(),
      eventType:       type,
      customerId:      custId      || null,
      jobId:           jobId       || null,
      measureSheetId:  msId        || null,
      assignedTo:      assignedTo  || null,
      assignees:       participantIds,
      ...times,
      allDay,
      location:        location.trim(),
      notes:           notes.trim(),
      status,
      createdBy:       eventToEdit?.createdBy || user?.id || displayName || 'System',
      isDeleted:       false,
    };

    const synced = await saveCalendarEvent(event, displayName);
    onSave?.(event);
    setSaving(false);
    const when = `${format(parseISO(savedDate), 'EEE d MMM yyyy')}, ${allDay ? 'all day' : `${start}–${end}`} Brisbane`;
    const count = staff.filter(person => participantIds.includes(person.id)).length;
    toast(`${synced ? 'Saved' : 'Saved on this device; calendar sync pending'}: ${when}.${!isEdit && count ? ` ${synced ? 'Confirmation requested from' : 'Confirmation requests pending sync for'} ${count} attendee${count === 1 ? '' : 's'}.` : ''}`);
    onClose();
  };

  const addressSuggestion = selectedJob?.siteAddress || selectedJob?.address || selectedCust?.address;

  // ── Render ───────────────────────────────────────────────────────────────────
  // Portalled to <body>: rendered in place, the overlay lands inside the page
  // root's stacking context and the mobile bottom nav paints over its footer,
  // burying Cancel / Create Entry.
  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <form ref={formRef} onSubmit={handleSave} role="dialog" aria-modal="true" aria-labelledby={titleId}
        className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[95vh]"
        onClick={e => e.stopPropagation()}
      >
        {/* ── Header ── */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 flex-shrink-0">
          <h2 id={titleId} className="font-bold text-slate-900 text-base">
            {isEdit ? 'Edit' : 'New'} Calendar Entry
          </h2>
          <button
            type="button"
            id={`${titleId}-close`} onClick={onClose} aria-label="Close calendar entry"
            className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition-colors"
          >
            <X size={18} />
          </button>
        </div>
        {proposedTime&&<p className="mx-5 mt-2 rounded-lg bg-blue-50 p-3 text-sm text-blue-900" role="status">Review the proposed time. Nothing changes until you save.</p>}

        {/* ── Scrollable body ── */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden px-5 py-4 space-y-5">

          {/* Event type selector — 2 cols on mobile, 3 cols on sm+ */}
          <div>
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Entry Type</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {EVENT_TYPES.map(t => (
                <button
                  key={t.value}
                  type="button"
                  aria-pressed={type === t.value}
                  onClick={() => { setType(t.value); if (!isEdit && !initialTime && startTime === '09:00') setEndTime(t.value === 'check_measure' ? '09:30' : '11:00'); }}
                  className={`flex items-center gap-1.5 px-2.5 py-2 rounded-xl border-2 text-xs font-medium transition-all ${
                    type === t.value
                      ? `${t.border} ${t.pill}`
                      : 'border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <span className="text-sm leading-none">{t.icon}</span>
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Title */}
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1.5">
              Title <span className="text-slate-300 font-normal normal-case">(optional — auto-generated if blank)</span>
            </label>
            <input
              type="text"
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder={autoTitle()}
              className="input-base"
            />
          </div>

          <div ref={linkPickerRef} className="relative" onKeyDown={handleLinkKeys}>
            <label className="mb-1.5 block text-xs font-semibold text-slate-600" htmlFor={`${titleId}-link`}>Project or customer</label>
            {selectedJob || selectedCust ? <div className="flex min-h-11 items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate">{selectedJob ? `${selectedJob.jobNumber} · ${selectedCust?.name || selectedJob.title || 'Project'}` : selectedCust.name}</span>
              <button type="button" className="rounded-md border border-slate-200 px-2 py-1 text-xs" onClick={clearLink}>Change</button>
            </div> : <input ref={linkInputRef} id={`${titleId}-link`} type="search" value={jobQuery} placeholder="Search by name, job number or address" className="input-base"
                aria-expanded={jobPicker} aria-controls={jobPicker?`${titleId}-matches`:undefined}
                onClick={()=>setJobPicker(true)} onFocus={()=>setJobPicker(true)} onChange={e => { setJobQuery(e.target.value); setJobPicker(true); }}/>}
            {!selectedJob && !selectedCust && jobPicker && <div id={`${titleId}-matches`} role="group" aria-label="Project and customer matches"
              className="relative z-10 mt-1 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-md">
              {jobResults.length > 0 && <><p className="px-3 pt-2 text-xs font-semibold text-slate-500">Projects</p>
              {jobResults.map(j => <button type="button" data-calendar-link-option key={j.id} onClick={() => selectLink(j.customerId || '',j.id)} className="block min-h-11 w-full px-3 py-2 text-left text-sm hover:bg-blue-50 focus-visible:bg-blue-50">
                <strong>{j.jobNumber}</strong> · {names.get(j.customerId) || j.title || 'Project'}
                <span className="block truncate text-xs text-slate-500">{j.siteAddress || j.address}</span>
              </button>)}</>}
              {customerResults.length > 0 && <><p className="px-3 pt-2 text-xs font-semibold text-slate-500">Customers without linking a project</p>
              {customerResults.map(c=><button type="button" data-calendar-link-option key={c.id} onClick={()=>selectLink(c.id)} className="block min-h-11 w-full px-3 py-2 text-left text-sm hover:bg-blue-50 focus-visible:bg-blue-50">
                <strong>{c.name}</strong><span className="block truncate text-xs text-slate-500">{c.address}</span>
              </button>)}</>}
              {!jobResults.length && !customerResults.length && <p className="px-3 py-2 text-sm text-slate-500">No matches.</p>}
            </div>}
          </div>

          {/* Measure sheet — only for measure/check_measure */}
          {(type === 'measure' || type === 'check_measure') && (
            <CalendarChoice label="Measure sheet" value={msId} onChange={setMsId} options={[
              {value:'',label:'None'},...measureSheets.map(m=>({value:m.id,label:`${m.measureDate || 'Undated sheet'} · ${m.title || m.id.slice(-6)}`}))
            ]}/>
          )}

          <CalendarChoice label={type==='install' || type==='service' ? 'Lead installer' : type==='measure' || type==='check_measure' ? 'Lead measurer' : type==='consult' ? 'Lead salesperson' : 'Lead assignee'}
            value={assignedTo} onChange={setAssignedTo} options={[
              {value:'',label:'Unassigned'},
              ...[...staff.map(p => ({id:p.id,name:p.display_name,role:p.employee_role})), ...assigneeOptions.filter(a => !staff.some(p => p.id === a.id)), ...(assignedTo && !staff.some(p => p.id === assignedTo) && !assigneeOptions.some(a => a.id === assignedTo) ? [{id:assignedTo,name:'Existing assignment'}] : [])].map(a=>({value:a.id,label:`${a.name}${a.role ? ` (${a.role})` : ''}`}))
            ]}/>

          <fieldset className="rounded-xl border border-slate-200 p-3">
            <legend className="px-1 text-sm font-semibold">Attendees</legend>
            <p className="mb-2 text-xs text-slate-600">Selected Lusso team members receive an in-app invitation to confirm. No customer message is sent.</p>
            {directoryState !== 'ready' && <p role="status" className="mb-2 text-xs text-slate-600">{directoryState === 'loading' ? 'Loading team…' : 'Team invitations are unavailable. Existing assignments are preserved.'}</p>}
            {staff.length > 0 && <><input type="search" className="input-base mb-2" aria-label="Search team members" placeholder="Search team members" value={staffSearch} onChange={e => setStaffSearch(e.target.value)}/>
              <div className="max-h-40 overflow-auto space-y-1">
              {staff.filter(person => person.display_name?.toLowerCase().includes(staffSearch.toLowerCase()) || participantIds.includes(person.id)).map(person =>
                <label key={person.id} className="flex items-center gap-2 px-2 py-2 text-sm">
                  <input type="checkbox" checked={participantIds.includes(person.id)} onChange={e => {
                    if (!e.target.checked && assignedTo === person.id) setAssignedTo('');
                    setAttendees(before => e.target.checked ? [...new Set([...before,person.id])] : before.filter(id => id !== person.id));
                  }}/>{person.display_name}{assignedTo === person.id ? ' (lead)' : ''}
                </label>)}
              </div></>}
            {conflicts.length > 0 && <p role="status" className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">Existing Lusso calendar entries overlap for selected staff. Check their availability before saving.</p>}
          </fieldset>

          {/* Date */}
          <div className="min-w-0">
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1.5">Date</label>
            <input
              type="date" name="entryDate" aria-label="Date"
              value={date}
              onChange={e => setDate(e.target.value)}
              className={`input-base max-w-full ${errors.date ? 'border-red-400' : ''}`}
            />
            {/* Quick-select shortcuts */}
            <div className="flex gap-2 mt-1.5">
              {[
                { label: '2 weeks', weeks: 2 },
                { label: '4 weeks', weeks: 4 },
              ].map(({ label, weeks }) => {
                const target = format(addWeeks(new Date(), weeks), 'yyyy-MM-dd');
                const active  = date === target;
                return (
                  <button
                    key={weeks}
                    type="button"
                    onClick={() => setDate(target)}
                    className={`text-xs px-2.5 py-1 rounded-full border font-medium transition-colors ${
                      active
                        ? 'bg-amber-500 text-white border-amber-500'
                        : 'border-slate-200 text-slate-500 hover:border-amber-400 hover:text-amber-600'
                    }`}
                  >
                    {label} · {format(addWeeks(new Date(), weeks), 'd MMM')}
                  </button>
                );
              })}
            </div>
            {errors.date && <p className="text-xs text-red-500 mt-1">{errors.date}</p>}
          </div>

          {/* All day toggle — its own row so it never overlaps the date input */}
          <div className="flex items-center justify-between py-0.5">
            <span className="text-sm font-medium text-slate-700">All day</span>
            <Toggle on={allDay} onChange={setAllDay} />
          </div>

          {/* Start / end time */}
          {!allDay && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1.5">Start Time</label>
                <input
                  type="time" name="entryStart" aria-label="Start time"
                  value={startTime}
                  onChange={e => setStartTime(e.target.value)}
                  className="input-base max-w-full"
                />
              </div>
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1.5">End Time <span className="normal-case">(Brisbane)</span></label>
                <input
                  type="time" name="entryEnd" aria-label="End time"
                  value={endTime}
                  onChange={e => setEndTime(e.target.value)}
                  className={`input-base max-w-full ${errors.endTime ? 'border-red-400' : ''}`}
                />
                {errors.endTime && <p role="alert" className="text-xs text-red-600 mt-1">{errors.endTime}</p>}
              </div>
            </div>
          )}

          {/* Location */}
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1.5">Location</label>
            <AddressAutocomplete
              value={location}
              onChange={setLocation}
              placeholder="Start typing an address…"
              inputClassName="py-2"
            />
            {addressSuggestion && !location && (
              <button
                type="button"
                onClick={handleFillAddress}
                className="text-xs text-amber-600 hover:underline mt-1"
              >
                Use {selectedJob?.address ? 'job' : 'customer'} address: {addressSuggestion}
              </button>
            )}
          </div>

          {/* Notes */}
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1.5">Notes</label>
            <textarea
              value={notes}
              onChange={e => setNotes(e.target.value)}
              rows={3}
              placeholder="Any notes for this entry..."
              className="input-base resize-none"
            />
          </div>

          {/* Status — show on edits or when not scheduled */}
          {(isEdit || status !== 'scheduled') && (
            <CalendarChoice label="Status" value={status} onChange={setStatus} options={STATUSES}/>
          )}

        </div>

        {/* ── Footer ── */}
        <div className="flex gap-3 px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-4 border-t border-slate-100 flex-shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 border border-slate-200 text-slate-600 hover:bg-slate-50 text-sm font-medium py-2.5 rounded-xl transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || !date}
            className="flex-1 bg-amber-500 hover:bg-amber-400 text-white text-sm font-semibold py-2.5 rounded-xl transition-colors disabled:opacity-60"
          >
            {saving ? 'Saving…' : isEdit ? 'Save Changes' : staff.some(person=>participantIds.includes(person.id)) ? 'Create & request confirmation' : 'Create Entry'}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
