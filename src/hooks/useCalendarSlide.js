import {useCallback,useLayoutEffect,useRef} from 'react';
import {useCalendarSwipe} from './useCalendarSwipe';

const move=x=>`translate3d(${x}px,0,0)`;
const reducedMotion=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const easing='cubic-bezier(.22,.7,.26,1)';

export function useCalendarSlide({enabled,pageKey,onPage}) {
  const pane=useRef(null), motion=useRef(null), pending=useRef(null), offset=useRef(0);
  const grid=()=>pane.current?.querySelector(':scope > .lusso-time-scroll');
  const clear=useCallback(()=>{
    motion.current?.forEach(animation=>animation.cancel());
    motion.current=null;
    pane.current?.querySelector(':scope > .lusso-calendar-slide-ghost')?.remove();
    const el=pane.current?.querySelector(':scope > .lusso-time-scroll');
    if(el)el.style.removeProperty('transform');
    pending.current=null;
    offset.current=0;
  },[]);

  useLayoutEffect(()=>{
    const next=pending.current;
    if(!next || !enabled || reducedMotion()){
      clear();
      return;
    }
    pending.current=null;
    const el=pane.current?.querySelector(':scope > .lusso-time-scroll');
    if(!el || !next.ghost.isConnected){clear();return;}
    el.scrollTop=next.oldTop;
    const options={duration:245,easing,fill:'both'};
    const incoming=el.animate([{transform:move(next.start+next.dir*next.width)},{transform:move(0)}],options);
    const outgoing=next.ghost.animate([{transform:move(next.start)},{transform:move(-next.dir*next.width)}],options);
    motion.current=[incoming,outgoing];
    incoming.finished.then(()=>{if(motion.current?.[0]===incoming)clear();},()=>{});
  },[pageKey,enabled,clear]);
  useLayoutEffect(()=>()=>clear(),[clear]);

  const settle=()=>{
    const el=grid();
    if(!el || !offset.current){clear();return;}
    const start=offset.current;
    clear();
    if(reducedMotion())return;
    const animation=el.animate([{transform:move(start)},{transform:move(0)}],{duration:150,easing});
    motion.current=[animation];
    animation.finished.then(()=>{if(motion.current?.[0]===animation)clear();},()=>{});
  };

  const handlers=useCalendarSwipe(dir=>{
    const el=grid(), host=pane.current, width=host?.clientWidth||0;
    if(!el || !width || reducedMotion() || !el.animate){clear();onPage(dir);return;}
    const start=offset.current && Math.sign(offset.current)===-dir ? offset.current : 0;
    const oldTop=el.scrollTop;
    clear();
    // Paint the old grid during the slide without mounting interactive controls twice.
    const frozen=el.cloneNode(true);
    frozen.querySelectorAll('[id]').forEach(node=>node.removeAttribute('id'));
    frozen.removeAttribute('aria-label');
    frozen.classList.add('lusso-calendar-slide-ghost');
    frozen.inert=true;
    frozen.setAttribute('aria-hidden','true');
    host.appendChild(frozen);
    frozen.scrollTop=oldTop;
    pending.current={dir,start,width,oldTop,ghost:frozen};
    onPage(dir);
  },{
    enabled,
    onStart:clear,
    onDrag:dx=>{
      if(reducedMotion())return;
      const el=grid(), width=pane.current?.clientWidth;
      if(!el || !width || !el.animate)return;
      offset.current=Math.sign(dx)*Math.min(Math.abs(dx),width*.28);
      el.style.transform=move(offset.current);
    },
    onAbort:settle,
  });
  return {...handlers,ref:pane};
}
