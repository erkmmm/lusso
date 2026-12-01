import {useCallback,useEffect,useId,useRef,useState} from 'react';
import {Search,X} from 'lucide-react';
import {useCalendarDismiss} from '../hooks/useCalendarDismiss';

export default function CalendarSearch({records,onOpen}) {
  const id=useId();
  const [open,setOpen]=useState(false), [query,setQuery]=useState('');
  const root=useRef(null), trigger=useRef(null), field=useRef(null);
  const dismiss=useCallback(()=>setOpen(false),[]);
  useCalendarDismiss(open,root,trigger,dismiss);
  useEffect(()=>{if(open)field.current?.focus();},[open]);
  const words=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches=words.length?records().filter(r=>words.every(word=>r.search.includes(word))).slice(0,15):[];
  return <div ref={root} className="lusso-calendar-search">
    <button type="button" ref={trigger} className="lusso-calendar-search-trigger" aria-label="Search calendar"
      aria-expanded={open} aria-controls={open?id:undefined} onClick={()=>{setOpen(!open);if(!open)setQuery('');}}>
      <Search size={19} aria-hidden="true"/><span>Search</span>
    </button>
    {open&&<section id={id} className="lusso-calendar-search-panel" aria-label="Calendar search">
      <div>
        <Search size={16} aria-hidden="true"/>
        <input type="search" ref={field} className="input-base" value={query} onChange={e=>setQuery(e.target.value)}
          aria-label="Find a calendar entry" placeholder="Title, customer, project or address"
          onKeyDown={e=>{if(e.key==='ArrowDown'&&matches.length){e.preventDefault();root.current.querySelector('[data-calendar-search-result]')?.focus();}}}/>
        <button type="button" aria-label="Close calendar search" onClick={()=>{dismiss();trigger.current?.focus();}}><X size={18}/></button>
      </div>
      {matches.length ? <ul>{matches.map(r=><li key={r.id}>
        <button type="button" data-calendar-search-result onClick={()=>{dismiss();onOpen(r);}}>
          <strong>{r.title}</strong><small>{r.detail}</small>
        </button>
      </li>)}</ul> : <p>{words.length?'No matching entries.':'Search appointments and installation bookings.'}</p>}
    </section>}
  </div>;
}
