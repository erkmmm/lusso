import {useCallback,useId,useRef,useState} from 'react';
import {Check,ChevronDown} from 'lucide-react';
import {useCalendarDismiss} from '../hooks/useCalendarDismiss';

export default function CalendarChoice({label,value,onChange,options,first=false,compact=false,icon:Icon}) {
  const id=useId();
  const root=useRef(null), trigger=useRef(null);
  const [open,setOpen]=useState(false);
  const dismiss=useCallback(()=>setOpen(false),[]);
  useCalendarDismiss(open,root,trigger,dismiss);
  const navigate=event=>{
    if (!['ArrowDown','ArrowUp','Home','End'].includes(event.key)) return;
    event.preventDefault();
    const choices=[...root.current.querySelectorAll('[role="option"]')];
    const index=choices.indexOf(document.activeElement);
    const next=event.key==='Home' ? 0 : event.key==='End' ? choices.length-1
      : event.key==='ArrowDown' ? Math.min(index+1,choices.length-1)
      : index<0 ? choices.length-1 : Math.max(index-1,0);
    choices[next]?.focus();
  };
  return <div className={`relative min-w-0 ${compact?"lusso-calendar-compact-choice":""}`} ref={root} onKeyDown={navigate}>
    <span id={`${id}-label`} className={compact?"sr-only":"mb-1.5 block text-xs font-semibold text-slate-600"}>{label}</span>
    <button type="button" ref={trigger} className={compact?"lusso-calendar-view-button":"input-base flex w-full items-center justify-between gap-2 text-left"}
      aria-labelledby={`${id}-label ${id}-value`} aria-haspopup="listbox" aria-expanded={open} aria-controls={open?id:undefined}
      data-workspace-initial-focus={first||undefined}
      onClick={()=>setOpen(!open)} onKeyDown={event=>{if (!open && ['ArrowDown','ArrowUp'].includes(event.key)) {event.preventDefault();setOpen(true);}}}>
      {Icon && <Icon size={18} aria-hidden="true" />}
      <span id={`${id}-value`} className="min-w-0 truncate">{options.find(x=>x.value===value)?.label || 'Choose…'}</span>
      <ChevronDown size={15} aria-hidden="true" className="shrink-0"/>
    </button>
    {open && <div id={id} role="listbox" aria-labelledby={`${id}-label`} className={`absolute ${compact?"right-0 w-44":"inset-x-0"} z-30 mt-1 max-h-52 overflow-auto rounded-xl border border-slate-200 bg-white p-1 shadow-lg`}>
      {options.map(option=><button key={option.value} type="button" role="option" aria-selected={value===option.value}
        className="flex min-h-10 w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-sm hover:bg-blue-50 focus-visible:bg-blue-50"
        onClick={()=>{onChange(option.value);dismiss();trigger.current?.focus();}}>
        <span>{option.label}</span>{value===option.value && <Check size={15} className="shrink-0 text-blue-700" aria-hidden="true"/>}
      </button>)}
    </div>}
  </div>;
}
