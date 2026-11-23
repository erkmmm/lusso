import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {roomHeadingPosition} from '../lib/roomHeadingPosition';

// A room's cards remain independent drag targets. Float its one visual heading
// outside those cards so the first card cannot clip its sticky lifetime.
export default function StickyQuoteRoomHeading({room,top=0,layer=90,style,className,children}) {
  const anchor=useRef(null),[position,setPosition]=useState(null);
  useEffect(()=>{
    const node=anchor.current,root=node?.closest('[data-quote-room-list]');
    if(!root)return;
    const scope=node.closest('[aria-modal="true"]')||node.closest('[data-quote-sticky-scope]')||root;
    let frame;
    const update=()=>{
      frame=null;
      const activeDialog=Array.from(document.querySelectorAll('[aria-modal="true"]')).filter(el=>el.getBoundingClientRect().height>0).at(-1);
      if((activeDialog&&!activeDialog.contains(node))||scope.querySelector('.editor-action-menu[open]')){setPosition(old=>old===null?old:null);return;}
      const box=node.getBoundingClientRect();
      const nodes=Array.from(root.querySelectorAll('[data-quote-room-item]'));
      const first=nodes.findIndex(item=>item.contains(node));
      let last=first;
      while(last+1<nodes.length&&nodes[last+1].dataset.quoteRoomItem===room)last++;
      let clipTop=0,clipBottom=window.innerHeight;
      for(let parent=node.parentElement;parent;parent=parent.parentElement){
        if(/auto|scroll/.test(getComputedStyle(parent).overflowY)&&parent.scrollHeight>parent.clientHeight){
          const rect=parent.getBoundingClientRect();clipTop=Math.max(clipTop,rect.top+parent.clientTop);clipBottom=Math.min(clipBottom,rect.bottom);
        }
      }
      const end=nodes[last]?.getBoundingClientRect().bottom ?? box.bottom;
      const toolbarBottom=Math.max(0,...Array.from(scope.querySelectorAll('[data-quote-sticky-offset]')).map(el=>el.getBoundingClientRect().bottom));
      const next=first<0||clipTop>=clipBottom?null:roomHeadingPosition({anchorTop:box.top,endBottom:Math.min(end,clipBottom),top:Math.max(clipTop,toolbarBottom)+top,height:box.height,left:box.left,width:box.width});
      setPosition(old=>JSON.stringify(old)===JSON.stringify(next)?old:next);
    };
    const schedule=()=>{if(!frame)frame=requestAnimationFrame(update);};
    document.addEventListener('scroll',schedule,true);
    window.addEventListener('resize',schedule);
    window.addEventListener('pointerup',schedule);
    const resize=new ResizeObserver(schedule);resize.observe(root);resize.observe(node);
    resize.observe(scope);scope.querySelectorAll('[data-quote-sticky-offset]').forEach(el=>resize.observe(el));
    const mutations=new MutationObserver(schedule);mutations.observe(scope,{childList:true,subtree:true,attributes:true,attributeFilter:['open']});
    mutations.observe(document.body,{childList:true});
    schedule();
    return()=>{cancelAnimationFrame(frame);resize.disconnect();mutations.disconnect();document.removeEventListener('scroll',schedule,true);window.removeEventListener('resize',schedule);window.removeEventListener('pointerup',schedule);};
  },[room,top]);
  return <>
    <div ref={anchor} data-quote-room-heading className={className} style={{...style,position:'relative',top:undefined,opacity:position?0:1}}>{children}</div>
    {position&&createPortal(<div aria-hidden="true" data-noprint="true" data-floating-room-heading={room} className={className} style={{...style,...position,position:'fixed',zIndex:layer,margin:0,pointerEvents:'none'}}>{children}</div>,document.body)}
  </>;
}
