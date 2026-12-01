import {useLayoutEffect,useRef,useState,useEffect} from 'react';
import {format,isSameDay,parseISO} from 'date-fns';
import {Plus} from 'lucide-react';
import {calendarParts} from '../lib/calendarScheduling';
import {layoutCalendarBlocks, minuteOfDay} from '../lib/calendarTimeLayout';

const slots = Array.from({length:48}, (_,i)=>i);
const hourText = h => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`;
const labelFor = i => i%2 ? `${Math.floor(i/2)%12 || 12}:30 ${i<24?'am':'pm'}` : hourText(i/2);
const timeFor = i => `${String(Math.floor(i/2)).padStart(2,'0')}:${i%2?'30':'00'}`;
const slotLength=30;
const offset = minutes => `calc(var(--lusso-slot-height) * ${minutes / slotLength})`;

export default function CalendarTimeGrid({days, getEntries, onBook, onDay, selected}) {
  const scroller = useRef(null), sheet = useRef(null);
  const [now,setNow] = useState(()=>new Date());
  useEffect(()=>{
    const interval=setInterval(()=>setNow(new Date()),60000);
    return ()=>clearInterval(interval);
  },[]);
  const {date,time}=calendarParts(now);
  const today = parseISO(date);
  const currentSlot = minuteOfDay(time);
  const todayInView=days.some(day=>isSameDay(day,today));
  useLayoutEffect(() => {
    if (scroller.current && sheet.current) {
      const rowHeight = parseFloat(getComputedStyle(scroller.current).getPropertyValue('--lusso-slot-height')) || 26;
      scroller.current.scrollTop = Math.max(0,(currentSlot && todayInView ? currentSlot-85 : 420)*rowHeight/slotLength);
    }
  // Only scroll the first time a view mounts, not on each clock tick.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const entries = days.map(day=>getEntries(day));
  const style = {gridTemplateColumns:`3.2rem repeat(${days.length}, minmax(${days.length === 1 ? '0' : '5.4rem'},1fr))`};
  return <div ref={scroller} className="lusso-time-scroll relative max-h-[70vh] overflow-auto" aria-label={days.length === 1 ? 'Daily schedule' : 'Weekly schedule'} tabIndex={0}>
    <div className="lusso-cal-sticky sticky top-0 z-10">
      <div className="grid border-b border-slate-200" style={style}>
        <div className="flex items-end border-r border-slate-200 px-1.5 pb-2 text-[10px] text-slate-500">AEST</div>
        {days.map(day => <button type="button" key={day.toISOString()} onClick={()=>onDay(day)}
          aria-current={isSameDay(day,today)?'date':undefined} aria-pressed={isSameDay(day,selected)}
          className="lusso-day-heading border-r border-slate-200 px-2 py-1.5 text-left hover:bg-blue-50">
          <span className="block text-xl leading-6">{format(day,'d')}</span><span className="block text-xs">{format(day,'EEE')}</span>
        </button>)}
      </div>
      <div className="grid border-b border-slate-200" style={style}>
        <span className="p-1.5 text-[10px] text-slate-500">All day</span>
        {entries.map((list,i) => <div key={days[i].toISOString()} className="min-h-7 space-y-1 border-l border-slate-200 p-1">
          {list.filter(e=>!e.time).map(e=>e.node)}
        </div>)}
      </div>
    </div>
    <div ref={sheet} className="grid" style={style}>
      <div>{slots.map(i=><div key={i} style={{height:offset(30)}} className="lusso-time-label px-1.5 text-[11px] text-slate-500">{i%2===0 && labelFor(i)}</div>)}</div>
      {entries.map((list,index)=>{
        const day=days[index];
        const present=isSameDay(day,today);
        return <div key={day.toISOString()} className="relative min-w-0 border-l border-slate-200">
          {slots.map(i=><button type="button" key={i} style={{height:offset(30)}} onClick={()=>onBook(day,timeFor(i))}
            aria-label={`New entry for ${format(day,'EEEE d MMMM')} at ${labelFor(i)} Brisbane`}
            className={`lusso-time-slot group block w-full ${i%2 ? 'lusso-half-hour' : ''}`}>
            <Plus aria-hidden="true" size={12} className="mx-auto opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"/>
          </button>)}
          {layoutCalendarBlocks(list).map(({entry,start,end,lane,lanes})=><div key={entry.node.key} className="lusso-time-event absolute overflow-hidden"
            style={{top:offset(start),left:`calc(${lane/lanes*100}% + 2px)`,width:`calc(${100/lanes}% - 4px)`,height:`max(22px, calc(${offset(end-start)} - 2px))`}}>
            {entry.node}
          </div>)}
          {present && currentSlot!=null && <div aria-hidden="true" className="lusso-now-line pointer-events-none absolute inset-x-0" style={{top:offset(currentSlot)}}/>}
        </div>;
      })}
    </div>
  </div>;
}
