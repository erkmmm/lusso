import {useLayoutEffect,useRef,useState} from 'react';
import {useCalendarSwipe} from '../hooks/useCalendarSwipe';
import {addDays,eachDayOfInterval,endOfMonth,endOfWeek,format,isSameDay,isSameMonth,startOfMonth,startOfWeek} from 'date-fns';
import {ChevronLeft,ChevronRight,CalendarDays} from 'lucide-react';

const week={weekStartsOn:1};
const dayKey=day=>format(day,'yyyy-MM-dd');

export function CalendarDateStrip({date,today,expanded,setExpanded,onDate,onSwipe,hasEntries,locked=false,onNavigate,onToday}) {
  const start = startOfWeek(expanded ? startOfMonth(date) : date,week);
  const end = endOfWeek(expanded ? endOfMonth(date) : date,week);
  const swipeDate=useCalendarSwipe((dir,axis)=>axis==='vertical' ? setExpanded(dir>0) : onSwipe(dir),{vertical:!locked&&!expanded});
  const swipeGrip=useCalendarSwipe((dir,axis)=>axis==='vertical'&&setExpanded(dir>0),{vertical:true});
  return <div className="lusso-phone-date-strip" data-expanded={expanded||undefined}>
    <div className="lusso-phone-weekdays" aria-hidden="true">
      {['M','Tu','W','Th','F','Sa','Su'].map(d=><span key={d}>{d}</span>)}
    </div>
    <div id="lusso-phone-dates" role="group" aria-label={expanded?'Choose a date this month':'Choose a date this week'} className="lusso-phone-dates" {...swipeDate}>
      {eachDayOfInterval({start,end}).map(day=>{
        const current=isSameDay(day,today);
        const selected=isSameDay(day,date);
        return <button type="button" key={dayKey(day)} aria-label={format(day,'EEEE d MMMM yyyy')}
          aria-current={current?'date':undefined} aria-pressed={selected}
          data-outside-month={!isSameMonth(day,date)||undefined} data-has-events={hasEntries(day)||undefined}
          onClick={()=>onDate(day)} onKeyDown={e=>{
            const directions={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
            if(!directions[e.key]) return;
            e.preventDefault(); const next=addDays(day,directions[e.key]); onDate(next,false);
            requestAnimationFrame(()=>document.getElementById('lusso-phone-dates')
              ?.querySelector('[aria-pressed="true"]')?.focus());
          }}><span>{format(day,'d')}</span></button>;
      })}
    </div>
    {(onNavigate||!locked)&&<div className="lusso-phone-date-controls">
      {onNavigate&&<button type="button" aria-label="Previous period" onClick={()=>onNavigate(-1)}><ChevronLeft size={16}/></button>}
      {!locked&&<button type="button" className="lusso-phone-date-grip" aria-expanded={expanded} aria-controls="lusso-phone-dates"
        aria-label={expanded?'Collapse date picker':'Expand date picker'} onClick={()=>setExpanded(!expanded)} {...swipeGrip}>
        <span/>
      </button>}
      {onNavigate&&<>
        <button type="button" className="lusso-phone-today" onClick={onToday}>Today</button>
        <button type="button" aria-label="Next period" onClick={()=>onNavigate(1)}><ChevronRight size={16}/></button>
      </>}
    </div>}
  </div>;
}

const windowAround=day=>({start:addDays(day,-14),end:addDays(day,20)});
export function CalendarMobileAgenda({days,jumpDate,onScrollDate,getEntries,onBook,onDay,label="Agenda"}) {
  const scroller=useRef(null);
  const anchor=useRef(null);
  const lastReported=useRef('');
  const lastJump=useRef(null);
  const [range,setRange]=useState(()=>jumpDate ? windowAround(jumpDate) : null);
  const jumpKey=jumpDate&&dayKey(jumpDate);
  const loading=useRef(false);

  useLayoutEffect(()=>{
    const el=scroller.current;
    if(!range||!el||!jumpKey)return;
    const item=el.querySelector(`[data-agenda-date="${jumpKey}"]`);
    if(!item && lastJump.current!==jumpDate){
      anchor.current=null;
      setRange(windowAround(jumpDate));
      return;
    }
    if(lastJump.current!==jumpDate){
      lastJump.current=jumpDate;
      lastReported.current=jumpKey;
      el.scrollTop=item.offsetTop;
    }else if(anchor.current!=null){
      el.scrollTop+=el.scrollHeight-anchor.current;
      anchor.current=null;
    }
    loading.current=false;
  },[jumpDate,jumpKey,range]);

  const extend=dir=>{
    if(!range||loading.current)return;
    loading.current=true;
    const el=scroller.current;
    if(dir<0)anchor.current=el.scrollHeight;
    setRange(r=>dir<0?{...r,start:addDays(r.start,-14)}:{...r,end:addDays(r.end,14)});
  };
  const handleScroll=()=>{
    const el=scroller.current;
    if(!range||!el.clientHeight)return;
    const top=el.scrollTop;
    if(top<90)extend(-1);
    else if(el.scrollHeight-top-el.clientHeight<180)extend(1);
    const sections=el.querySelectorAll('[data-agenda-date]');
    let lo=0,hi=sections.length-1;
    while(lo<hi){
      const mid=Math.ceil((lo+hi)/2);
      if(sections[mid].offsetTop<=top+8)lo=mid;else hi=mid-1;
    }
    const section=sections[lo];
    const key=section?.dataset.agendaDate;
    if(key&&key!==lastReported.current){
      lastReported.current=key;
      const [y,m,d]=key.split('-').map(Number);
      onScrollDate(new Date(y,m-1,d));
    }
  };
  return <section ref={scroller} tabIndex={range?0:undefined} aria-label={label} className="lusso-phone-agenda"
    data-continuous={!!range||undefined} onScroll={range?handleScroll:undefined}>
    {range&&<button type="button" className="lusso-agenda-more" onClick={()=>extend(-1)}>Show earlier dates</button>}
    {(days||eachDayOfInterval(range)).map(day=>{
      const rows=[...getEntries(day)].sort((a,b)=>(a.time||'').localeCompare(b.time||''));
      return <section key={dayKey(day)} data-agenda-date={dayKey(day)} className="lusso-phone-agenda-day">
        <h3>{onDay ? <button type="button" className="lusso-agenda-day-link" onClick={()=>onDay(day)}>
          {format(day,'EEEE, d MMMM')}<ChevronRight size={16} aria-hidden="true"/>
        </button> : format(day,'EEEE, d MMMM')}</h3>
        {rows.length>0 ? rows.map(row=>row.agenda) : <div className="lusso-phone-empty">
          <CalendarDays size={17} aria-hidden="true"/><span>No entries</span>
          <button type="button" onClick={()=>onBook(day)}>New entry</button>
        </div>}
      </section>;
    })}
    {range&&<button type="button" className="lusso-agenda-more" onClick={()=>extend(1)}>Show later dates</button>}
  </section>;
}
