import {useRef} from 'react';

export function useCalendarSwipe(onSwipe, {enabled=true, vertical=false}={}) {
  const start=useRef(null);
  const suppressUntil=useRef(0);
  return {
    onTouchStart(event){
      suppressUntil.current=0;
      const t=event.touches[0];
      start.current=enabled&&event.touches.length===1 ? [t.clientX,t.clientY,t.identifier] : null;
    },
    onTouchCancel(){start.current=null;},
    onTouchEnd(event){
      const origin=start.current;
      start.current=null;
      if(!origin || event.touches.length || !onSwipe) return;
      const t=Array.from(event.changedTouches).find(touch=>touch.identifier===origin[2]);
      if(!t) return;
      const dx=t.clientX-origin[0],dy=t.clientY-origin[1];
      const axis=Math.abs(dx)>45 && Math.abs(dx)>Math.abs(dy)*1.35 ? 'horizontal'
        : vertical && Math.abs(dy)>35 && Math.abs(dy)>Math.abs(dx)*1.35 ? 'vertical' : null;
      if(!axis) return;
      suppressUntil.current=Date.now()+350;
      onSwipe(axis==='horizontal' ? (dx<0?1:-1) : (dy>0?1:-1),axis);
    },
    onClickCapture(event){
      if(event.detail && Date.now()<suppressUntil.current){event.preventDefault();event.stopPropagation();}
    },
  };
}
