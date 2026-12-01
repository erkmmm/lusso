import {useRef} from 'react';

export function useCalendarSwipe(onSwipe, {enabled=true, vertical=false, onStart, onDrag, onAbort}={}) {
  const start=useRef(null);
  const suppressUntil=useRef(0);
  return {
    onTouchStart(event){
      if(enabled)onStart?.();
      suppressUntil.current=0;
      const t=event.touches[0];
      start.current=enabled&&event.touches.length===1 ? [t.clientX,t.clientY,t.identifier] : null;
    },
    onTouchMove(event){
      const origin=start.current;
      if(!onDrag || !origin || event.touches.length!==1)return;
      const t=event.touches[0];
      if(t.identifier!==origin[2])return;
      const dx=t.clientX-origin[0],dy=t.clientY-origin[1];
      if(!origin[3] && Math.max(Math.abs(dx),Math.abs(dy))>=10){
        if(Math.abs(dx)>Math.abs(dy)*1.35)origin[3]='horizontal';
        else if(Math.abs(dy)>Math.abs(dx)*1.35)origin[3]='vertical';
      }
      if(origin[3]==='horizontal')onDrag(dx);
    },
    onTouchCancel(){start.current=null;onAbort?.();},
    onTouchEnd(event){
      const origin=start.current;
      start.current=null;
      if(!origin || event.touches.length || !onSwipe){onAbort?.();return;}
      const t=Array.from(event.changedTouches).find(touch=>touch.identifier===origin[2]);
      if(!t){onAbort?.();return;}
      const dx=t.clientX-origin[0],dy=t.clientY-origin[1];
      const axis=origin[3]!=='vertical' && Math.abs(dx)>45 && Math.abs(dx)>Math.abs(dy)*1.35 ? 'horizontal'
        : vertical && Math.abs(dy)>35 && Math.abs(dy)>Math.abs(dx)*1.35 ? 'vertical' : null;
      if(!axis){
        if(origin[3]==='horizontal')suppressUntil.current=Date.now()+350;
        onAbort?.();
        return;
      }
      suppressUntil.current=Date.now()+350;
      onSwipe(axis==='horizontal' ? (dx<0?1:-1) : (dy>0?1:-1),axis);
    },
    onClickCapture(event){
      if(event.detail && Date.now()<suppressUntil.current){event.preventDefault();event.stopPropagation();}
    },
  };
}
