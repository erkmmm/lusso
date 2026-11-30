import {useState} from 'react';
import {Camera, FileText, Link2, Map as MapIcon, Paperclip, ChevronRight} from 'lucide-react';
import {attachmentDrafts} from '../../lib/projectWorkspace';
import {quoteReference,quoteTitle,quoteVersion} from '../../lib/quoteVersions';
import {quoteDocUrl} from '../../lib/quoteDocs';
import {addNote,getNotes} from '../../store/data';
import {syncNow} from '../../store/db';
import {useProfile} from '../../contexts/UserProfileContext';
import {PROJECT_DOCUMENT_NOTE,parseProjectDocumentLinks,projectDocumentLinks} from '../../lib/projectDocumentLinks';

const draftLabel=quote=>[quoteReference(quote),`v${quoteVersion(quote).revision}`,quoteTitle(quote)].filter(Boolean).join(' · ');

export default function ProjectDocuments({jobId,quotes,selectedQuoteId,plan,openingPhotos,onAttach,onOpenPlan,onOpenPhotos}) {
  const [chosenId,setChosenId]=useState('');
  const [addingLinks,setAddingLinks]=useState(false);
  const [linkInput,setLinkInput]=useState('');
  const [linkStatus,setLinkStatus]=useState('');
  const [savingLinks,setSavingLinks]=useState(false);
  const {displayName}=useProfile() || {};
  const staffLinks=projectDocumentLinks(getNotes({jobId}),jobId);

  async function saveLinks(event) {
    event.preventDefault();
    const lines=linkInput.split(/\r?\n/).filter(line=>line.trim());
    const parsed=parseProjectDocumentLinks(lines.join('\n'));
    if (!parsed.length || parsed.length!==lines.length) {
      setLinkStatus('Use one HTTPS link per line. Add an optional name before |.');
      return;
    }
    const newLinks=[...new Map(parsed.map(link=>[link.url,link])).values()].filter(link=>!staffLinks.some(existing=>existing.url===link.url));
    if (!newLinks.length) { setLinkStatus('These links are already on this project.'); return; }
    setSavingLinks(true);setLinkStatus('');
    try {
      const record=addNote({jobId,authorName:displayName || '',text:[PROJECT_DOCUMENT_NOTE,...newLinks.map(link=>`${link.name} | ${link.url}`)].join('\n')});
      setAddingLinks(false);setLinkInput('');
      const result=await syncNow([{table:'tasks',record}]);
      setLinkStatus(result.errors.length ? 'Links saved here, but sync is still pending.' : `${newLinks.length} project ${newLinks.length===1?'link':'links'} saved.`);
    } catch {setLinkStatus('Online sync could not be confirmed. Check the links below before trying again.');}
    finally {setSavingLinks(false);}
  }
  const {drafts,preferredId}=attachmentDrafts(quotes,selectedQuoteId);
  const draft=drafts.find(quote=>quote.id===chosenId) || drafts.find(quote=>quote.id===preferredId);
  const documents=quotes.flatMap(quote=>(quote.documents || []).map(file=>({quote,file})));

  return <div className="space-y-4">
    <section className="space-y-2 rounded-lg border border-slate-200 p-3" aria-label="Internal project documents">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><h3 className="text-sm font-semibold">Internal document links</h3><p className="text-xs text-slate-500">Staff only. These links are not added to quotes.</p></div>
        <button type="button" className="editor-tool-button" disabled={savingLinks} aria-expanded={addingLinks} onClick={()=>{setAddingLinks(!addingLinks);setLinkStatus('');}}><Link2 size={15} aria-hidden="true"/> Add links</button>
      </div>
      {addingLinks && <form onSubmit={saveLinks} className="space-y-2">
        <label className="block text-xs text-slate-600">Document links, one per line
          <textarea value={linkInput} onChange={e=>setLinkInput(e.target.value)} rows={5} placeholder="Tender drawings | https://…" className="mt-1 block w-full rounded-lg border border-slate-200 p-2 text-sm"/>
        </label>
        <p className="text-xs text-slate-500">Paste a folder or file URL. To label it, use Name | URL.</p>
        <button type="submit" disabled={savingLinks || !linkInput.trim()} className="editor-tool-button">Save project links</button>
      </form>}
      {linkStatus && <p role="status" className="text-xs text-slate-600">{linkStatus}</p>}
      {!!staffLinks.length && <div className="lusso-row-stack">{staffLinks.map(link=><a key={link.url} href={link.url} target="_blank" rel="noreferrer" className="lusso-row-hit flex items-center gap-3 px-2 py-2">
        <span className="lusso-row-icon"><Link2 size={15} aria-hidden="true"/></span><span className="lusso-row-primary min-w-0 flex-1 break-words text-sm">{link.name}</span><ChevronRight size={14} aria-hidden="true"/>
      </a>)}</div>}
    </section>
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
        <Paperclip size={15} aria-hidden="true"/> Attach to quote
      </button>
    </div>
    <p className="text-sm text-slate-500">Plans and customer documents from this project’s quotes.</p>
    {(plan?.filePath || documents.length > 0 || openingPhotos.length > 0) && <div className="lusso-row-stack rounded-xl border border-slate-200">
      {plan?.filePath && <button type="button" onClick={onOpenPlan} className="lusso-row-hit flex w-full items-center gap-3 px-3 py-2.5 text-left">
        <span className="lusso-row-icon"><MapIcon size={16} aria-hidden="true" /></span>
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
