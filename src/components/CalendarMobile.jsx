import {useCalendarSwipe} from '../hooks/useCalendarSwipe';
import {addDays,eachDayOfInterval,endOfMonth,endOfWeek,format,isSameDay,isSameMonth,startOfMonth,startOfWeek} from 'date-fns';
import {ChevronDown,ChevronUp,CalendarDays} from 'lucide-react';

export function CalendarDateStrip({date,today,expanded,setExpanded,onDate,onSwipe,hasEntries,locked=false}) {
  const start = startOfWeek(expanded ? startOfMonth(date) : date,{weekStartsOn:1});
  const end = endOfWeek(expanded ? endOfMonth(date) : date,{weekStartsOn:1});
  const gesture=useCalendarSwipe((dir,axis)=>axis==='vertical' ? !locked&&setExpanded(dir>0) : onSwipe(dir));
  return <div className="lusso-phone-date-strip" {...gesture}>
    <div className="lusso-phone-weekdays" aria-hidden="true">
      {['M','Tu','W','Th','F','Sa','Su'].map(d=><span key={d}>{d}</span>)}
    </div>
    <div id="lusso-phone-dates" role="group" aria-label={expanded?'Choose a date this month':'Choose a date this week'} className="lusso-phone-dates">
      {eachDayOfInterval({start,end}).map(day=>{
        const current=isSameDay(day,today);
        const selected=isSameDay(day,date);
        return <button type="button" key={day.toISOString()} aria-label={format(day,'EEEE d MMMM yyyy')}
          aria-current={current?'date':undefined} aria-pressed={selected}
          data-outside-month={!isSameMonth(day,date)||undefined} data-has-events={hasEntries(day)||undefined}
          onClick={()=>onDate(day)} onKeyDown={e=>{
            const directions={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
            if(!directions[e.key]) return;
            e.preventDefault(); const next=addDays(day,directions[e.key]); onDate(next);
            requestAnimationFrame(()=>document.getElementById('lusso-phone-dates')
              ?.querySelector('[aria-pressed="true"]')?.focus());
          }}><span>{format(day,'d')}</span></button>;
      })}
    </div>
    {!locked&&<button type="button" className="lusso-phone-date-grip" aria-expanded={expanded} aria-controls="lusso-phone-dates"
      aria-label={expanded?'Collapse date picker':'Expand date picker'} onClick={()=>setExpanded(!expanded)}>
      <span/>{expanded?<ChevronUp size={14} aria-hidden="true"/>:<ChevronDown size={14} aria-hidden="true"/>}
    </button>}
  </div>;
}

export function CalendarMobileAgenda({days,getEntries,onBook}) {
  return <section aria-label="Agenda" className="lusso-phone-agenda">
    {days.map(day=>{
      const rows=[...getEntries(day)].sort((a,b)=>(a.time||'').localeCompare(b.time||''));
      return <section key={day.toISOString()} className="lusso-phone-agenda-day">
        <h3>{format(day,'EEEE, d MMMM')}</h3>
        {rows.length>0 ? rows.map(row=>row.agenda) : <div className="lusso-phone-empty">
          <CalendarDays size={19} aria-hidden="true"/><span>No entries</span>
          <button type="button" onClick={()=>onBook(day)}>New entry</button>
        </div>}
      </section>;
    })}
  </section>;
}
