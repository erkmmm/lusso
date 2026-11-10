import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {GripVertical} from 'lucide-react';

/** A handle keeps dragging separate from editing fields and scrolling on touchscreens. */
export default function OpeningReorderHandle({id,label,onDrop,onTarget,onNudge}) {
 const drag=useRef(null),frame=useRef(null),[ghost,setGhost]=useState(null);
 function finish(commit){
  const current=drag.current;if(!current)return;
  drag.current=null;cancelAnimationFrame(frame.current);setGhost(null);onTarget(null);
  if(commit && current.target)onDrop(id,current.target.id,current.target.after);
 }
 useEffect(()=>()=>{drag.current=null;cancelAnimationFrame(frame.current);},[]);
 function track(){
  const current=drag.current;if(!current)return;
  const {x,y,scroller,root}=current;
  if(scroller){const rect=scroller===document.scrollingElement?{top:0,bottom:window.innerHeight}:scroller.getBoundingClientRect();if(y<rect.top+56)scroller.scrollTop-=12;else if(y>rect.bottom-56)scroller.scrollTop+=12;}
  const row=document.elementFromPoint(x,y)?.closest('[data-opening-order-id]');
  const rect=row && root.contains(row)?row.getBoundingClientRect():null;
  const target=rect && row.dataset.openingOrderId!==id?{id:row.dataset.openingOrderId,after:y>rect.top+rect.height/2}:null;
  if(current.target?.id!==target?.id || current.target?.after!==target?.after){current.target=target;onTarget(target);}
  frame.current=requestAnimationFrame(track);
 }
 return <>
  <button type="button" aria-label={`Drag to reorder ${label || 'opening'}`} title="Drag to reorder · arrow keys move up or down" className="flex h-11 w-9 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 active:cursor-grabbing"
   onPointerDown={event=>{
    if(event.button!==0)return;event.preventDefault();event.stopPropagation();
    const root=event.currentTarget.closest('[data-opening-order-list],.opening-workspace') || event.currentTarget.parentElement;let scroller=root;
    while(scroller && !(scroller.scrollHeight>scroller.clientHeight && /auto|scroll/.test(getComputedStyle(scroller).overflowY)))scroller=scroller.parentElement;
    scroller=scroller || document.scrollingElement;
    drag.current={x:event.clientX,y:event.clientY,scroller,root,target:null};setGhost({x:event.clientX,y:event.clientY});event.currentTarget.setPointerCapture(event.pointerId);frame.current=requestAnimationFrame(track);
   }}
   onPointerMove={event=>{if(!drag.current)return;drag.current.x=event.clientX;drag.current.y=event.clientY;setGhost({x:event.clientX,y:event.clientY});}}
   onPointerUp={()=>finish(true)} onPointerCancel={()=>finish(false)} onLostPointerCapture={()=>finish(false)}
   onClick={event=>event.stopPropagation()} onKeyDown={event=>{if(event.key==='Escape')finish(false);if(['ArrowUp','ArrowDown'].includes(event.key)){event.preventDefault();event.stopPropagation();onNudge(event.key==='ArrowUp'?-1:1);}}}><GripVertical size={16}/></button>
  {ghost && createPortal(<div aria-hidden="true" className="pointer-events-none fixed z-[100] max-w-60 truncate rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm shadow-xl" style={{left:ghost.x+12,top:ghost.y+12}}>{label || 'Opening'}</div>,document.body)}
 </>;
}
