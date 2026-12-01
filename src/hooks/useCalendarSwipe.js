import {useRef} from 'react';

export function useCalendarSwipe(onSwipe) {
  const start=useRef(null);
  return {
    onTouchStart(event){ const t=event.touches[0]; start.current=event.touches.length===1 ? [t.clientX,t.clientY] : null; },
    onTouchCancel(){start.current=null;},
    onTouchEnd(event){
      const origin=start.current;
      start.current=null;
      if(!origin || event.touches.length || !onSwipe) return;
      const t=event.changedTouches[0];
      const dx=t.clientX-origin[0],dy=t.clientY-origin[1];
      if(Math.abs(dx)>45 && Math.abs(dx)>Math.abs(dy)*1.45) onSwipe(dx<0?1:-1,'horizontal');
      else if(Math.abs(dy)>42 && Math.abs(dy)>Math.abs(dx)*1.45) onSwipe(dy>0?1:-1,'vertical');
    },
  };
}

