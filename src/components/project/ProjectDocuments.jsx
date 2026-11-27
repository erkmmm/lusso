import {useState} from 'react';
import {Camera, FileText, Map, Paperclip, ChevronRight} from 'lucide-react';
import {attachmentDrafts} from '../../lib/projectWorkspace';
import {quoteReference,quoteTitle,quoteVersion} from '../../lib/quoteVersions';
import {quoteDocUrl} from '../../lib/quoteDocs';

const draftLabel=quote=>[quoteReference(quote),`v${quoteVersion(quote).revision}`,quoteTitle(quote)].filter(Boolean).join(' · ');

export default function ProjectDocuments({quotes,selectedQuoteId,plan,openingPhotos,onAttach,onOpenPlan,onOpenPhotos}) {
  const [chosenId,setChosenId]=useState('');
  const {drafts,preferredId}=attachmentDrafts(quotes,selectedQuoteId);
  const draft=drafts.find(quote=>quote.id===chosenId) || drafts.find(quote=>quote.id===preferredId);
  const documents=quotes.flatMap(quote=>(quote.documents || []).map(file=>({quote,file})));

  return <div className="space-y-4">
    <div className="space-y-2 rounded-lg border border-slate-200 p-3">
      {drafts.length>1 || (drafts.length===1 && !preferredId) ? (
        <label className="block space-y-1 text-xs font-medium text-slate-600">
          <span>Draft quote</span>
          <select value={draft?.id || ''} onChange={event=>setChosenId(event.target.value)}
            className="block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
            <option value="">Choose a draft quote</option>
            {drafts.map(quote=><option key={quote.id} value={quote.id}>{draftLabel(quote)}</option>)}
          </select>
        </label>
      ) : <p className="text-xs text-slate-600">{draft ? draftLabel(draft) : 'Create a working draft in Quote to attach a customer file.'}</p>}
      <button type="button" disabled={!draft} onClick={()=>onAttach(draft.id)}
        className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">
        <Paperclip size={15} aria-hidden="true"/> Attach file
      </button>
    </div>
    <p className="text-sm text-slate-500">Plans and customer documents from this project’s quotes.</p>
    {(plan?.filePath || documents.length > 0 || openingPhotos.length > 0) && <div className="lusso-row-stack rounded-xl border border-slate-200">
      {plan?.filePath && <button type="button" onClick={onOpenPlan} className="lusso-row-hit flex w-full items-center gap-3 px-3 py-2.5 text-left">
        <span className="lusso-row-icon"><Map size={16} aria-hidden="true" /></span>
        <span className="lusso-row-primary flex-1 text-sm">Open project plans</span>
        <ChevronRight size={15} aria-hidden="true" />
      </button>}
      {documents.map(({quote,file}) => (
        <a key={quote.id + ':' + file.id} target="_blank" rel="noreferrer" href={quoteDocUrl(file)} className="lusso-row-hit flex items-center gap-3 px-3 py-2.5">
          <span className="lusso-row-icon"><FileText size={16} aria-hidden="true" /></span>
          <span className="min-w-0 flex-1">
            <span className="lusso-row-primary block break-words text-sm">{file.name || 'Document'}</span>
            <span className="lusso-row-muted block">{quote.quoteNumber}</span>
          </span>
          <ChevronRight size={15} aria-hidden="true" />
        </a>
      ))}
      {openingPhotos.map(({sheet,count}) => (
        <button key={sheet.id} type="button" onClick={() => onOpenPhotos(sheet.id)} className="lusso-row-hit flex w-full items-center gap-3 px-3 py-2.5 text-left">
          <span className="lusso-row-icon"><Camera size={16} aria-hidden="true" /></span>
          <span className="min-w-0 flex-1">
            <span className="lusso-row-primary block text-sm">{count} opening {count === 1 ? 'photo' : 'photos'}</span>
            <span className="lusso-row-muted block">{sheet.title || sheet.name || 'Measure sheet'}</span>
          </span>
          <ChevronRight size={15} aria-hidden="true" />
        </button>
      ))}
    </div>}
    {!plan?.filePath && !documents.length && !openingPhotos.length && <p className="text-sm text-slate-500">No project plans, quote attachments or opening photos yet.</p>}
  </div>;
}
