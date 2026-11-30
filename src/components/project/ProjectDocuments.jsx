import {useState} from 'react';
import {Camera, FileText, Link2, Map as MapIcon, Paperclip, ChevronRight, X} from 'lucide-react';
import {attachmentDrafts} from '../../lib/projectWorkspace';
import {quoteReference,quoteTitle,quoteVersion} from '../../lib/quoteVersions';
import {quoteDocUrl} from '../../lib/quoteDocs';
import {addNote,getNotes} from '../../store/data';
import {syncNow} from '../../store/db';
import {useProfile} from '../../contexts/UserProfileContext';
import '../../styles/editor-tools.css';
import '../../styles/quote-actions.css';
import {PROJECT_DOCUMENT_NOTE,parseProjectDocumentLinks,projectDocumentLinks} from '../../lib/projectDocumentLinks';

const draftLabel=quote=>[quoteReference(quote),`v${quoteVersion(quote).revision}`,quoteTitle(quote)].filter(Boolean).join(' · ');

export default function ProjectDocuments({jobId,quotes,selectedQuoteId,plan,openingPhotos,onAttach,onOpenPlan,onOpenPhotos,onClose}) {
  const [chosenId,setChosenId]=useState('');
  const [choosingDraft,setChoosingDraft]=useState(false);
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
  const canAttachDirectly=drafts.length===1 && Boolean(preferredId);
  const draft=drafts.find(quote=>quote.id===chosenId) || drafts.find(quote=>quote.id===preferredId);
  const documents=quotes.flatMap(quote=>(quote.documents || []).map(file=>({quote,file})));

  return <>
    <div className="project-drawer-header mail-workspace-header project-document-header">
      <h2>Documents</h2>
      <div className="record-command-actions">
        <button type="button" className="editor-tool-button" disabled={savingLinks} aria-expanded={addingLinks} onClick={()=>{setAddingLinks(!addingLinks);setChoosingDraft(false);setLinkStatus('');}}><Link2 size={15} aria-hidden="true"/> Add links</button>
        <button type="button" className="editor-tool-button" aria-expanded={drafts.length && !canAttachDirectly?choosingDraft:undefined}
          disabled={!drafts.length} title={!drafts.length?'Create a working draft in Quote first':undefined}
          onClick={()=>{if(canAttachDirectly)onAttach(preferredId);else {setChoosingDraft(!choosingDraft);setAddingLinks(false);}}}><Paperclip size={15} aria-hidden="true"/> Attach to quote</button>
      </div>
      <button type="button" className="mail-header-button" aria-label="Close project panel" onClick={onClose}><X size={17} aria-hidden="true"/></button>
    </div>
    <div className="project-drawer-body space-y-3">
      {choosingDraft && <form className="record-toolbar space-y-2" onSubmit={event=>{event.preventDefault();if(draft)onAttach(draft.id);}}>
        <label className="block text-xs font-medium space-y-1"><span>Choose a draft quote</span>
          <select autoFocus value={draft?.id || ''} onChange={event=>setChosenId(event.target.value)}
            className="block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
            <option value="">Choose a draft</option>
            {drafts.map(quote=><option key={quote.id} value={quote.id}>{draftLabel(quote)}</option>)}
          </select>
        </label>
        <div className="record-command-actions"><button type="submit" disabled={!draft} className="editor-tool-button editor-tool-primary">Continue to quote</button></div>
      </form>}
      <section className="space-y-2" aria-label="Staff-only project links">
        <h3 className="text-sm font-semibold">Staff-only links</h3>
      {addingLinks && <form onSubmit={saveLinks} className="record-toolbar space-y-2">
        <label className="block text-xs text-slate-600">Document links, one per line
          <textarea autoFocus value={linkInput} onChange={e=>setLinkInput(e.target.value)} rows={5} placeholder="Tender drawings | https://…" className="mt-1 block w-full rounded-lg border border-slate-200 p-2 text-sm"/>
        </label>
        <p className="text-xs text-slate-500">Paste a folder or file URL. To label it, use Name | URL.</p>
        <div className="record-command-actions"><button type="submit" disabled={savingLinks || !linkInput.trim()} className="editor-tool-button editor-tool-primary">Save links</button></div>
      </form>}
      {linkStatus && <p role="status" className="text-xs text-slate-600">{linkStatus}</p>}
      {!!staffLinks.length && <div className="lusso-row-stack">{staffLinks.map(link=><a key={link.url} href={link.url} target="_blank" rel="noreferrer" className="lusso-row-hit flex items-center gap-3 px-2 py-2">
        <span className="lusso-row-icon"><Link2 size={15} aria-hidden="true"/></span><span className="lusso-row-primary min-w-0 flex-1 break-words text-sm">{link.name}</span><ChevronRight size={14} aria-hidden="true"/>
      </a>)}</div>}
      {!staffLinks.length && !addingLinks && <p className="text-xs text-slate-500">No staff-only links yet.</p>}
    </section>
    <section className="space-y-2 border-t border-slate-200 pt-3" aria-label="Project plans and quote attachments">
    <h3 className="text-sm font-semibold">Plans, opening photos &amp; quote attachments</h3>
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
    {!plan?.filePath && !documents.length && !openingPhotos.length && <p className="text-xs text-slate-500">No plans, attachments or opening photos yet.</p>}
    {!drafts.length && <p className="text-xs text-slate-500">Create a draft in Quote to attach a customer file.</p>}
    </section>
    </div>
  </>;
}
