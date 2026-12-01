import {format, addDays, isSameDay, parseISO} from 'date-fns';
import {CalendarDays,Plus} from 'lucide-react';
import {calendarParts} from '../lib/calendarScheduling';

export default function CalendarAgendaRail({date,onDate,onBook,entries}) {
  const today = parseISO(calendarParts(new Date()).date);
  const days = Array.from({length:7},(_,i)=>addDays(date,i-3));
  return <aside className="lusso-calendar-rail min-w-0 rounded-2xl border border-slate-200 bg-white" aria-label="Selected day agenda">
    <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 text-sm font-semibold">
      <CalendarDays size={16} aria-hidden="true" className="text-blue-700"/> Daily agenda
    </div>
    <div className="px-3 pt-3">
      <div className="grid grid-cols-7 gap-0.5" role="group" aria-label="Jump to a day">
        {days.map(day=><button key={day.toISOString()} type="button" aria-pressed={isSameDay(day,date)}
          aria-label={format(day,'EEEE d MMMM')} onClick={()=>onDate(day)}
          className="min-w-0 rounded-lg px-0.5 py-1 text-center text-xs hover:bg-slate-100 aria-pressed:bg-blue-700 aria-pressed:text-white">
          <span className="block text-[10px]">{format(day,'EEEEE')}</span>
          <span className={`block font-semibold ${isSameDay(day,today) ? 'underline underline-offset-2' : ''}`}>{format(day,'d')}</span>
        </button>)}
      </div>
      <p className="mt-4 text-xs text-slate-500">{format(date,'EEEE, d MMMM')}</p>
    </div>
    <div className="space-y-1 px-3 py-3">
      {entries.length ? [...entries].sort((a,b)=>(a.time||'').localeCompare(b.time||'')).map(e=>e.node)
        : <p className="rounded-lg bg-slate-50 px-3 py-3 text-xs text-slate-500">Nothing booked for this day.</p>}
    </div>
    <button type="button" onClick={()=>onBook(date)} className="flex min-h-11 w-full items-center justify-center gap-2 border-t border-slate-100 px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50">
      <Plus size={15} aria-hidden="true"/> Book this day
    </button>
  </aside>;
}
