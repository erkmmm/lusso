import {Trash2} from 'lucide-react';
import {quoteDocUrl} from '../lib/quoteDocs';
export default function QuoteSupplementEditor({row,onPatch,onRemove}){
 const item=row.item;
 return <section className="space-y-2" aria-label={row.kind==='text'?'Text item':'Attachment item'}>
  <div className="flex justify-end"><button type="button" className="quote-icon" aria-label="Remove quote item" onClick={onRemove}><Trash2 size={14}/></button></div>
  {row.kind==='text'?<><input className="quote-field" aria-label="Text item heading" placeholder="Text heading" value={item.heading || ''} onChange={e=>onPatch('heading',e.target.value)}/><textarea className="quote-field" aria-label="Text item description" placeholder="Description or information for the customer…" value={item.body || ''} onChange={e=>onPatch('body',e.target.value)} rows={3}/></>:<div className="flex items-center gap-2"><input className="quote-field" aria-label="Attachment name" value={item.name || ''} onChange={e=>onPatch('name',e.target.value)}/><a className="text-xs text-amber-700" href={quoteDocUrl(item)} target="_blank" rel="noreferrer">Open</a></div>}
 </section>;
}
