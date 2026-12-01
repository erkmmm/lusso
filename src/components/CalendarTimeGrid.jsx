import {useLayoutEffect,useRef} from 'react';
import {format, isSameDay, parseISO} from 'date-fns';
import {Plus} from 'lucide-react';
import {calendarParts} from '../lib/calendarScheduling';

const hours = Array.from({length:24}, (_,i)=>i);
const hourText = h => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`;
const hourTime = h => `${String(h).padStart(2,'0')}:00`;

export default function CalendarTimeGrid({days, getEntries, onBook}) {
  const scroller = useRef(null);
  const morning = useRef(null);
  useLayoutEffect(() => {
    if (scroller.current && morning.current) scroller.current.scrollTop = morning.current.offsetTop - 68;
  }, []);
  const today = parseISO(calendarParts(new Date()).date);
  const entries = days.map(day=>getEntries(day));
  const style = {gridTemplateColumns:`4rem repeat(${days.length}, minmax(${days.length === 1 ? '0' : '6.3rem'},1fr))`};
  return <div ref={scroller} className="relative max-h-[65vh] overflow-auto rounded-2xl border border-slate-200 bg-white shadow-sm" aria-label={days.length === 1 ? 'Daily schedule' : 'Weekly schedule'} tabIndex={0}>
    <div className="sticky top-0 z-10 grid border-b border-slate-200 bg-slate-50" style={style}>
      <div className="border-r border-slate-100 px-2 py-3 text-[10px] font-medium text-slate-500">Brisbane</div>
      {days.map(day => <div key={day.toISOString()} aria-current={isSameDay(day,today) ? 'date' : undefined} className="border-r border-slate-200 p-2 text-center aria-[current=date]:bg-blue-50">
        <div className="text-xs text-slate-600">{format(day,'EEE')}</div><div className="mx-auto mt-1 grid min-h-8 w-fit min-w-8 place-items-center rounded-full px-2 text-sm font-semibold" style={isSameDay(day,today)?{background:'#1d4ed8',color:'white'}:undefined}>{format(day,'d')}</div>
      </div>)}
    </div>
    <div className="grid border-b border-slate-200" style={style}>
      <span className="p-2 text-[10px] text-slate-500">All day</span>
      {entries.map((list,i) => <div key={days[i].toISOString()} className="space-y-1 border-l border-slate-100 p-1">
        {list.filter(e=>!e.time).map(e=>e.node)}
        {!list.some(e=>!e.time) && <span aria-hidden="true" className="text-slate-300">·</span>}
      </div>)}
    </div>
    {hours.map(hour => <div ref={hour===7 ? morning : null} className="grid border-b border-slate-100" key={hour} style={style}>
      <div className="px-2 py-2 text-xs text-slate-500">{hourText(hour)}</div>
      {entries.map((list,i) => <div key={days[i].toISOString()} className="relative min-h-12 border-l border-slate-100 px-1 pb-1 pt-0.5 odd:bg-slate-50/40 hover:bg-blue-50/60 focus-within:bg-blue-50/60">
        <button type="button" onClick={()=>onBook(days[i],hourTime(hour))}
          aria-label={`New entry for ${format(days[i],'EEEE d MMMM')} at ${hourText(hour)} Brisbane`}
          className="group grid min-h-11 w-full place-items-center rounded-md text-blue-500 hover:bg-blue-100 focus-visible:bg-blue-100">
          <Plus aria-hidden="true" size={14} className="opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"/>
        </button>
        {list.filter(e=>e.time && Number(e.time.slice(0,2))===hour).sort((a,b)=>a.time.localeCompare(b.time)).map(e=>e.node)}
      </div>)}
    </div>)}
  </div>;
}
