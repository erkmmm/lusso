const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const CALENDAR_ZONE = 'Australia/Brisbane';
const local = new Intl.DateTimeFormat('en-CA', {
  timeZone: CALENDAR_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const clock = new Intl.DateTimeFormat('en-AU', { timeZone: CALENDAR_ZONE, hour: 'numeric', minute: '2-digit' });
export function calendarParts(value) {
  if (!value || Number.isNaN(new Date(value).getTime())) return {};
  if (typeof value === 'string' && !/(Z|[+-]\d\d:\d\d)$/.test(value) && value.length >= 10) {
    return { date: value.slice(0, 10), time: value.slice(11, 16) };
  }
  const p = Object.fromEntries(local.formatToParts(new Date(value)).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
export function calendarTimes(date, start, end, allDay) {
  if (!DAY.test(date) || (!allDay && (!TIME.test(start) || !TIME.test(end) || end <= start))) return null;
  // Brisbane is UTC+10 year-round. Never interpret a site time as the browser timezone.
  const at = (time, seconds) => new Date(`${date}T${time}:${seconds}+10:00`).toISOString();
  const normalized = new Date(`${date}T00:00:00+10:00`);
  if (!Number.isFinite(+normalized) || calendarParts(normalized).date !== date) return null;
  return { startAt: at(allDay ? '00:00' : start, '00'), endAt: at(allDay ? '23:59' : end, allDay ? '59' : '00') };
}
export function calendarClock(value) {
  const { date, time } = calendarParts(value);
  return date && time ? clock.format(new Date(`${date}T${time}:00+10:00`)) : '';
}
export function nextClock(time, minutes = 30) {
  if (!TIME.test(time || '')) return '09:30';
  const [h, m] = time.split(':').map(Number);
  const n = Math.min(h * 60 + m + minutes, 1439);
  return [Math.floor(n / 60), n % 60].map(x => String(x).padStart(2, '0')).join(':');
}
export function attendeeIds(event) {
  return [...new Set([event?.assignedTo, ...(event?.assignees || [])].filter(Boolean))];
}
export function conflictsFor(events, ids, times, eventId) {
  if (!times || !ids.length) return [];
  const from = Date.parse(times.startAt), to = Date.parse(times.endAt);
  return events.filter(e => e.id !== eventId && !['cancelled', 'completed'].includes(e.status) &&
    attendeeIds(e).some(id => ids.includes(id)) &&
    Date.parse(e.startAt) < to && (Date.parse(e.endAt) || Date.parse(e.startAt) + 30 * 60000) > from);
}
export function searchCalendarJobs(jobs, customers, query, customerId) {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return jobs.filter(j => !j.deletedAt && (!customerId || j.customerId === customerId) &&
    terms.every(term => [j.jobNumber, j.title, j.siteAddress, j.address, customers.get(j.customerId)].join(' ').toLowerCase().includes(term)))
    .sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '')).slice(0, 15);
}

/** Build a review-only move, preserving duration in the Brisbane time zone.
 * The editor only supports entries that start and end on the same local day.
 */
export function proposeCalendarTime(event,date,time) {
  if(!event || event.allDay || ['cancelled','completed'].includes(event.status))return null;
  const oldStart=calendarParts(event.startAt),oldEnd=calendarParts(event.endAt);
  if(!oldStart.date || oldStart.date!==oldEnd.date || !TIME.test(time||''))return null;
  const duration=(Date.parse(event.endAt)-Date.parse(event.startAt))/60000;
  const [hh,mm]=time.split(':').map(Number);
  if(!Number.isInteger(duration) || duration<=0 || hh*60+mm+duration>=1440)return null;
  if(oldStart.date===date&&oldStart.time===time)return null;
  return calendarTimes(date,time,nextClock(time,duration),false);
}
