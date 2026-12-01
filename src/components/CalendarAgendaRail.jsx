import {format,addMonths,startOfMonth,endOfMonth,startOfWeek,endOfWeek,eachDayOfInterval,isSameDay,isSameMonth,parseISO} from 'date-fns';
import {CalendarDays,ChevronLeft,ChevronRight,Plus} from 'lucide-react';
import {calendarParts} from '../lib/calendarScheduling';

export default function CalendarAgendaRail({date,onDate,onBook,entries,range}) {
  const today = parseISO(calendarParts(new Date()).date);
  const days = eachDayOfInterval({start:startOfWeek(startOfMonth(date),{weekStartsOn:1}),end:endOfWeek(endOfMonth(date),{weekStartsOn:1})});
  return <aside className="lusso-calendar-rail min-w-0 border-r border-slate-200 bg-white" aria-label="Selected day agenda">
    <div className="px-3 py-3">
      <div className="mb-1 flex items-center justify-between gap-1">
        <strong className="text-sm">{format(date,'MMMM yyyy')}</strong>
        <div className="flex gap-1">
          <button type="button" aria-label="Previous month in date picker" onClick={()=>onDate(addMonths(date,-1))} className="rounded p-1 hover:bg-slate-100"><ChevronLeft size={15}/></button>
          <button type="button" aria-label="Next month in date picker" onClick={()=>onDate(addMonths(date,1))} className="rounded p-1 hover:bg-slate-100"><ChevronRight size={15}/></button>
        </div>
      </div>
      <div className="grid grid-cols-7 text-center text-[10px] text-slate-500" aria-hidden="true">
        {['M','T','W','T','F','S','S'].map((day,i)=><span key={i} className="py-1">{day}</span>)}
      </div>
      <div className="grid grid-cols-7 text-center" role="group" aria-label="Jump to a day">
        {days.map(day=><button key={day.toISOString()} type="button" aria-pressed={isSameDay(day,date)}
          aria-current={isSameDay(day,today)?'date':undefined} aria-label={format(day,'EEEE d MMMM yyyy')} onClick={()=>onDate(day)}
          data-in-period={range.some(d=>isSameDay(day,d))||undefined} data-other-month={!isSameMonth(day,date)||undefined}
          className="lusso-mini-day min-h-7 min-w-0 text-center text-xs">
          {format(day,'d')}
        </button>)}
      </div>
    </div>
    <div className="border-t border-slate-200 px-3 py-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold"><CalendarDays size={15} aria-hidden="true" className="text-blue-700"/> Daily agenda</h2>
      <p className="mt-1 text-xs text-slate-500">{format(date,'EEEE, d MMMM')}</p>
      <div className="mt-2 space-y-1">
        {entries.length ? [...entries].sort((a,b)=>(a.time||'').localeCompare(b.time||'')).map(e=>e.node)
          : <p className="text-xs text-slate-500">Nothing booked for this day.</p>}
      </div>
      <button type="button" onClick={()=>onBook(date)} className="mt-2 flex min-h-10 items-center gap-1.5 text-xs font-medium text-blue-700 hover:underline">
        <Plus size={15}/> Book this day
      </button>
    </div>
  </aside>;
}
