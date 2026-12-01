import {useLayoutEffect,useRef,useState,useEffect} from 'react';
import {format,isSameDay,parseISO} from 'date-fns';
import {CalendarPlus,Plus} from 'lucide-react';
import {calendarParts} from '../lib/calendarScheduling';
import {layoutCalendarBlocks, minuteOfDay} from '../lib/calendarTimeLayout';

const hourText = minute => {
  const h=Math.floor(minute/60), m=minute%60;
  return `${h % 12 || 12}${m ? ':'+String(m).padStart(2,'0') : ''} ${h < 12 ? 'am' : 'pm'}`;
};
const timeFor = minute => `${String(Math.floor(minute/60)).padStart(2,'0')}:${String(minute%60).padStart(2,'0')}`;
const offset = minutes => `calc(var(--lusso-slot-height) * ${minutes/30})`;
const gridDirections={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]};

export default function CalendarTimeGrid({days, getEntries, onBook, onDay, selected, onMove, minuteScale=30}) {
  const scroller = useRef(null), sheet = useRef(null), moving = useRef(null);
  const [dropSlot,setDropSlot] = useState(null);
  const [now,setNow] = useState(()=>new Date());
  const isCompact=days.length<=3;
  const [phone,setPhone]=useState(()=>window.matchMedia('(max-width: 699px)').matches);
  const scale=phone?30:minuteScale;
  const slots=Array.from({length:1440/scale},(_,i)=>i*scale);
  useEffect(()=>{
    const m=window.matchMedia('(max-width: 699px)');
    const change=()=>setPhone(m.matches);
    m.addEventListener('change',change);
    return ()=>m.removeEventListener('change',change);
  },[]);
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
      scroller.current.scrollTop = Math.max(0,(currentSlot!=null && todayInView ? Math.min(540,currentSlot-(phone?155:110)) : 420)*rowHeight/30);
    }
  // Only scroll the first time a view mounts, not on each clock tick.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const entries = days.map(day=>getEntries(day));
  const landing=Math.max(0,Math.min(1410,Math.floor((currentSlot!=null&&todayInView?currentSlot:480)/scale)*scale));
  const selectedIndex=Math.max(0,days.findIndex(day=>isSameDay(day,selected)));
  const [focusSlot,setFocusSlot]=useState(null);
  const focused=focusSlot&&focusSlot.index<days.length&&focusSlot.minute%scale===0?focusSlot:{index:selectedIndex,minute:landing};
  const navigateSlots=(event,index,minute)=>{
    const direction=gridDirections[event.key];
    if(!direction)return;
    event.preventDefault();
    const nextIndex=index+direction[0],nextMinute=minute+direction[1]*scale;
    const target=sheet.current?.querySelector(`[data-day-index="${nextIndex}"][data-minute="${nextMinute}"]`);
    if(target){setFocusSlot({index:nextIndex,minute:nextMinute});target.focus();}
  };
  const style = {'--lusso-grid-days':days.length,'--lusso-column-min':isCompact?'0px':'5.4rem'};
  return <div ref={scroller} className="lusso-time-scroll" style={style} data-compact={isCompact||undefined} aria-label={days.length === 1 ? 'Daily schedule' : days.length===3 ? '3-day schedule' : 'Weekly schedule'} tabIndex={0}>
    <div className="lusso-cal-sticky sticky top-0 z-10">
      <div className="lusso-time-columns lusso-time-date-head">
        <div className="lusso-time-zone" title="Brisbane time">AEST</div>
        {days.map(day => <div key={day.toISOString()} className="lusso-time-date-cell"><button type="button" onClick={()=>onDay(day)}
          aria-current={isSameDay(day,today)?'date':undefined} aria-pressed={isSameDay(day,selected)}
          className="lusso-day-heading border-r border-slate-200 px-2 py-1.5 text-left hover:bg-blue-50">
          <span>{format(day,'d')}</span><small>{format(day,'EEE')}</small>
        </button>{days.length===1&&<button type="button" className="lusso-time-quick-add" aria-label="New entry for selected day" onClick={()=>onBook(day)}><CalendarPlus size={17} aria-hidden="true"/></button>}</div>)}
      </div>
      <div className="lusso-time-columns lusso-all-day">
        <span>All day</span>
        {entries.map((list,i) => <div key={days[i].toISOString()} className="lusso-all-day-cell">
          {list.filter(e=>!e.time).map(e=>e.node)}
        </div>)}
      </div>
    </div>
    <div ref={sheet} className="lusso-time-columns lusso-time-sheet">
      <div className="lusso-time-hours">{slots.map(i=><div key={i} style={{height:offset(scale)}} className="lusso-time-label">{i%60===0 && <span data-near-now={todayInView&&currentSlot!=null&&Math.abs(i-currentSlot)<12||undefined}>{hourText(i)}</span>}</div>)}</div>
      {entries.map((list,index)=>{
        const day=days[index];
        const present=isSameDay(day,today);
        return <div key={day.toISOString()} className="lusso-time-day relative min-w-0" data-weekend={[0,6].includes(day.getDay())||undefined}>
          {slots.map(i=><button type="button" key={i} style={{height:offset(scale)}} onClick={()=>onBook(day,timeFor(i))}
            data-day-index={index} data-minute={i} data-move-target={dropSlot===`${index}:${i}`||undefined}
            onDragOver={onMove?event=>{
              if(!moving.current)return;
              event.preventDefault();event.dataTransfer.dropEffect='move';setDropSlot(`${index}:${i}`);
            }:undefined}
            onDragLeave={onMove?()=>setDropSlot(null):undefined}
            onDrop={onMove?event=>{
              if(!moving.current)return;
              event.preventDefault();
              const id=moving.current;
              moving.current=null;setDropSlot(null);
              onMove(id,day,timeFor(i));
            }:undefined}
            tabIndex={focused.index===index&&focused.minute===i?0:-1}
            onKeyDown={event=>navigateSlots(event,index,i)}
            aria-label={`New entry for ${format(day,'EEEE d MMMM')} at ${hourText(i)} Brisbane`}
            className={`lusso-time-slot group block w-full ${(i+scale)%60 ? 'lusso-half-hour' : ''}`} data-off-hours={i<420 || i>=1080 || undefined}>
            <Plus aria-hidden="true" size={12} className="mx-auto opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"/>
          </button>)}
          {layoutCalendarBlocks(list).map(({entry,start,end,lane,lanes})=><div key={entry.node.key} className="lusso-time-event absolute overflow-hidden"
            draggable={Boolean(onMove&&entry.moveId)}
            onDragStart={onMove&&entry.moveId?event=>{moving.current=entry.moveId;event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain','Calendar entry');}:undefined}
            onDragEnd={onMove?()=>{moving.current=null;setDropSlot(null);}:undefined}
            style={{top:offset(start),left:`calc(${lane/lanes*100}% + 2px)`,width:`calc(${100/lanes}% - 4px)`,height:`max(22px, calc(${offset(end-start)} - 2px))`}}>
            {entry.grid||entry.node}
          </div>)}
          {present && currentSlot!=null && <div aria-hidden="true" className="lusso-now-line pointer-events-none absolute inset-x-0" style={{top:offset(currentSlot)}}>{(isCompact)&&<span>{time}</span>}</div>}
        </div>;
      })}
    </div>
  </div>;
}
