import { parseISO } from 'date-fns';
import { QUOTE_VIEWED_PROJECT_STATUS } from './projectLifecycle.js';
import { isJobOpen } from '../store/data.js';

export const WORK_STAGES = [
  { key: 'measure', label: 'To measure', statuses: ['New Enquiry', 'New', 'Measure Booked'] },
  { key: 'quote', label: 'To quote', statuses: ['Measured', 'Quote Required', 'Draft quote'] },
  { key: 'decision', label: 'With customer', statuses: ['Quoted', 'Awaiting Approval', 'Quoted — awaiting response', QUOTE_VIEWED_PROJECT_STATUS] },
  { key: 'order', label: 'To order', statuses: ['Approved'] },
  { key: 'supply', label: 'In supply', statuses: ['Ordered', 'Received'] },
  { key: 'install', label: 'Installation', statuses: ['Installation Booked', 'Installed', 'Rework'] },
];

export function activeWorkStages(jobs) {
  const active = jobs.filter(j => !j.deletedAt && isJobOpen(j));
  const stages = WORK_STAGES.map(stage => ({ ...stage, jobs: active.filter(j => stage.statuses.includes(j.status)) }));
  const known = new Set(WORK_STAGES.flatMap(s => s.statuses));
  const other = active.filter(j => !known.has(j.status));
  if (other.length) stages.push({ key: 'other', label: 'Other active', jobs: other });
  return { total: active.length, stages };
}

// Only records attached to projects already visible to this viewer are shown.
// A booking's date is a proposal until the installer has accepted it.
export function upcomingWork(jobs, events, requests, now = new Date()) {
  const visible = new Set(jobs.filter(j => !j.deletedAt && isJobOpen(j)).map(j => j.id));
  const start = new Date(now); start.setHours(0, 0, 0, 0);
  const end = new Date(start); end.setDate(end.getDate() + 7);
  const live = r => !r.deletedAt && !['Cancelled', 'cancelled', 'Declined', 'Completed', 'completed'].includes(r.status);
  const calendar = events.filter(e => visible.has(e.jobId) && live(e) && e.startAt).map(e => ({
    id: `event:${e.id}`, jobId: e.jobId, at: e.startAt, allDay: e.allDay,
    title: e.title || (e.eventType === 'measure' ? 'Measure appointment' : e.eventType === 'install' ? 'Installation' : 'Appointment'),
    kind: e.eventType === 'install' ? 'Installation' : e.eventType === 'measure' ? 'Measure' : 'Appointment',
    tentative: false,
  }));
  const dayKey = value => { const d = parseISO(value); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
  const booked = requests.filter(r => visible.has(r.jobId) && live(r) && r.proposedDate)
    // A calendar installation for this project on the same date is the same visit.
    .filter(r => !calendar.some(e => e.jobId === r.jobId && e.kind === 'Installation' && dayKey(e.at) === dayKey(r.proposedDate)))
    .map(r => ({ id: `request:${r.id}`, jobId: r.jobId, at: r.proposedDate, allDay: true, timeUnset: true,
      title: 'Installation', kind: 'Installation', tentative: !['Accepted', 'Scheduled', 'Confirmed'].includes(r.status) }));
  return [...calendar, ...booked].filter(e => {
    const ms = parseISO(e.at).getTime();
    return Number.isFinite(ms) && ms >= start.getTime() && ms < end.getTime();
  }).sort((a, b) => parseISO(a.at).getTime() - parseISO(b.at).getTime());
}
