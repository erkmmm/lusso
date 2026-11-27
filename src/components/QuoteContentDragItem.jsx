import {EditorActionMenu} from './EditorTools';
import {Reorder,useDragControls,useReducedMotion} from 'motion/react';
import {GripVertical,ChevronUp,ChevronDown,Paperclip} from 'lucide-react';
export default function QuoteContentDragItem({row,index,count,onMove,onAttach,onDragStart,children}){
 const controls=useDragControls(),reduced=useReducedMotion();
 const label=row.kind==='price'?(row.entry.items[0].location || row.room):row.item.heading || row.item.name || 'Text item';
 return <Reorder.Item as="div" value={row.key} dragListener={false} dragControls={controls} layout={!reduced} data-quote-content={row.key} className="lusso-editor-line relative rounded-xl border border-slate-200 bg-white p-3 space-y-3" onDragStart={()=>onDragStart(row.key)} whileDrag={{boxShadow:'0 8px 24px #0002'}}>
  <div className="flex items-center gap-1 text-xs text-slate-500">
   <button type="button" className="h-10 w-8 touch-none cursor-grab" aria-label={`Drag ${label}`} onPointerDown={event=>{onDragStart(row.key);controls.start(event);}} onKeyDown={event=>{if(['ArrowUp','ArrowDown'].includes(event.key)){event.preventDefault();onMove(event.key==='ArrowUp'?-1:1);}}}><GripVertical size={16}/></button>
   <span className="lusso-row-primary mr-auto">{row.kind==='price'?'Priced item':row.kind==='text'?'Text item':'Attachment'}</span>
   <EditorActionMenu label="Arrange & attach" className="editor-item-menu">
   {row.kind!=='document' && <button type="button" className="inline-flex items-center gap-1 rounded-lg px-2 py-2 hover:bg-slate-50" onClick={onAttach}><Paperclip size={13}/>Attach file</button>}
   <button type="button" className="quote-icon" aria-label={`Move ${label} up`} disabled={index===0} onClick={()=>onMove(-1)}><ChevronUp size={14}/>Move up</button>
   <button type="button" className="quote-icon" aria-label={`Move ${label} down`} disabled={index===count-1} onClick={()=>onMove(1)}><ChevronDown size={14}/>Move down</button>
   </EditorActionMenu>
  </div>{children}
 </Reorder.Item>;
}
