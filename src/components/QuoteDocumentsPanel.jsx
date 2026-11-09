import {useState,useRef} from 'react';
import {Reorder,useDragControls,useReducedMotion} from 'motion/react';
import {GripVertical,ChevronUp,ChevronDown,Trash2,Upload,Loader2} from 'lucide-react';
import {uploadQuoteDoc,quoteDocUrl,formatBytes,docKind,ACCEPT_ATTR,titleFromFilename} from '../lib/quoteDocs';

function AttachmentRow({doc,index,count,onRename,onRemove,onMove,busy}) {
 const controls=useDragControls(),reduceMotion=useReducedMotion();
 return <Reorder.Item as="div" value={doc.id} dragListener={false} dragControls={controls} layout={!reduceMotion} className="relative flex flex-wrap sm:flex-nowrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-2 sm:px-3 py-2" whileDrag={{boxShadow:'0 6px 18px rgba(0,0,0,.12)'}}>
  <button type="button" disabled={busy || count<2} className="h-11 w-7 shrink-0 touch-none cursor-grab text-slate-400 hover:text-slate-700 disabled:opacity-30 active:cursor-grabbing" aria-label={`Drag to reorder ${doc.name}`} title="Drag to reorder · arrow keys move up or down" onPointerDown={event=>controls.start(event)} onKeyDown={event=>{if(['ArrowUp','ArrowDown'].includes(event.key)){event.preventDefault();onMove(event.key==='ArrowUp'?-1:1);}}}><GripVertical size={16}/></button>
  <input value={doc.name} onChange={e=>onRename(doc.id,e.target.value)} onBlur={e=>{if(!e.target.value.trim())onRename(doc.id,titleFromFilename(doc.path));}} aria-label="Name the customer sees" className="flex-1 min-w-0 rounded-lg border border-transparent px-2 py-1 text-sm hover:border-slate-200 focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-100"/>
  <div className="flex shrink-0 items-center gap-1">
   <span className="mr-1 hidden text-[11px] text-slate-400 md:inline">{docKind(doc)} · {formatBytes(doc.sizeBytes)}</span>
   <button type="button" className="quote-icon" disabled={busy || index===0} aria-label={`Move ${doc.name} up`} onClick={()=>onMove(-1)}><ChevronUp size={14}/></button>
   <button type="button" className="quote-icon" disabled={busy || index===count-1} aria-label={`Move ${doc.name} down`} onClick={()=>onMove(1)}><ChevronDown size={14}/></button>
   <a href={quoteDocUrl(doc)} target="_blank" rel="noreferrer" className="px-1.5 text-[11px] font-medium text-slate-500 hover:text-amber-600" title="Open the file as the customer will see it">Open</a>
   <button type="button" onClick={()=>onRemove(doc)} className="rounded-lg p-1 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label={`Remove ${doc.name} from this quote`}><Trash2 size={14}/></button>
  </div>
  <span className="w-full pl-9 text-[11px] text-slate-400 sm:hidden">{docKind(doc)} · {formatBytes(doc.sizeBytes)}</span>
 </Reorder.Item>;
}

export default function QuoteDocumentsPanel({ quoteId, documents, onChange, onError }) {
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);

  const addFiles = async (fileList) => {
    const files = [...(fileList || [])];
    if (!files.length) return;
    setBusy(true);
    const added = [];
    for (const file of files) {
      try {
        added.push(await uploadQuoteDoc(quoteId, file));
      } catch (err) {
        onError?.(err.message || `Could not upload ${file.name}.`);
      }
    }
    if (added.length) onChange([...(documents || []), ...added]);
    setBusy(false);
    if (inputRef.current) inputRef.current.value = '';
  };

  const rename = (id, name) =>
    onChange((documents || []).map(d => (d.id === id ? { ...d, name } : d)));

  const remove = (doc) => {
    onChange((documents || []).filter(d => d.id !== doc.id));
    // Revisions may share this file. Remove this reference without deleting another quote’s attachment.
  };

  return (
    <div className="pt-4 space-y-3">
      <p className="text-xs text-slate-500 leading-relaxed">
        These appear on the customer&rsquo;s quote page and are linked in the email that goes with it.
        Anyone the link is forwarded to can read them, so keep them to things the customer is meant
        to see.
      </p>

      {(documents || []).length > 1 && <p className="text-[11px] text-slate-400">Drag to reorder, or use the arrows. Shown to the customer in this order.</p>}
      {(documents || []).length > 0 && (
        <Reorder.Group as="div" axis="y" values={documents.map(doc=>doc.id)} onReorder={ids=>onChange(ids.map(id=>documents.find(doc=>doc.id===id)).filter(Boolean))} className="space-y-2">
          {documents.map((doc,index)=><AttachmentRow key={doc.id} doc={doc} index={index} count={documents.length} busy={busy} onRename={rename} onRemove={remove} onMove={direction=>{
            const target=index+direction;if(target<0 || target>=documents.length)return;
            const next=[...documents];[next[index],next[target]]=[next[target],next[index]];onChange(next);
          }}/>) }
        </Reorder.Group>
      )}

      <input
        ref={inputRef} type="file" multiple accept={ACCEPT_ATTR} className="hidden"
        onChange={e => addFiles(e.target.files)}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={busy || !quoteId}
        className="w-full flex items-center justify-center gap-2 py-3 border-2 border-dashed border-slate-200 rounded-xl text-sm text-slate-400 hover:border-amber-400 hover:text-amber-600 transition-colors disabled:opacity-50"
      >
        {busy ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
        {busy ? 'Uploading…' : 'Add a document'}
      </button>
      <p className="text-[11px] text-slate-400">PDF, Word, Excel, images or text. Up to 25MB each.</p>
    </div>
  );
}

