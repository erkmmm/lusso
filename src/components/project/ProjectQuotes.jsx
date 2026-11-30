import {quoteReference,quoteTitle,familyFor,sentVersion,workingVersion} from '../../lib/quoteVersions';
import {EditorActionMenu} from '../EditorTools';
import {useState,useEffect,useRef} from 'react';
import {useNavigate} from 'react-router-dom';
import {Edit3} from 'lucide-react';
import {createPortal} from 'react-dom';
import {useProfile} from '../../contexts/UserProfileContext';
import {v4 as uuidv4} from 'uuid';
import {prepareQuoteRevision,getQuote,deleteDraftQuote} from '../../store/data';
import {quoteGroups,isDraftQuote,isTestQuote,quoteRevision,quoteRevisionOverrides,canDeleteDraftQuote,quoteAfterDraftDeletion} from '../../lib/projectWorkspace';
import QuoteBuilder from '../../pages/QuoteBuilder';
import QuoteView from '../../pages/QuoteView';
import QuoteFromJob from '../../pages/QuoteFromJob';
import QuoteAssistant from '../../pages/QuoteAssistant';
import ProjectScope from './ProjectScope';
const button='rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm';
function DeleteDraftDialog({quote,busy,error,onConfirm,onClose}) {
 const ref=useRef(null);
 useEffect(()=>{ref.current?.showModal();},[]);
 return createPortal(<dialog ref={ref} onCancel={e=>{e.preventDefault();if(!busy)onClose();}} className="m-auto w-[calc(100%_-_2rem)] max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl backdrop:bg-slate-900/40" aria-labelledby="delete-draft-title">
  <h2 id="delete-draft-title" className="text-lg font-semibold">Delete draft revision?</h2>
  <p className="mt-3 text-sm text-slate-700">Delete <strong>{quoteReference(quote)}</strong> — {quote.title}?</p>
  <p className="mt-2 text-sm text-slate-500">This removes this unsent draft only. Sent versions and their customer activity stay in the project.</p>
  {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
  <div className="mt-5 flex justify-end gap-2"><button autoFocus className={button} disabled={busy} onClick={onClose}>Cancel</button><button className="rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={busy} onClick={onConfirm}>{busy?'Deleting…':'Delete draft revision'}</button></div>
 </dialog>,document.body);
}
export default function ProjectQuotes({job,quotes,state,go,attachmentFocus,onAttachmentFocused}){
 const navigate=useNavigate();
 const groups=quoteGroups(quotes),ordered=[...groups.drafts,...groups.accepted,...groups.sent,...groups.previous,...groups.tests];
 const selected=state.quote?quotes.find(q=>q.id===state.quote):ordered[0];
 const creating=['new','blank'].includes(state.quote);
 const {isAM,displayName}=useProfile() || {};
 const [deleteTarget,setDeleteTarget]=useState(null),[deleteError,setDeleteError]=useState('');
 const [supplierActive,setSupplierActive]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const revisionLock=useRef(false);
 const [editorPosition,setEditorPosition]=useState({});
 const selectedFamily=familyFor(quotes,selected),customerVersion=sentVersion(selectedFamily),working=workingVersion(selectedFamily);
 const openedAt=customerVersion?.firstOpenedAt ? new Date(customerVersion.firstOpenedAt) : null;
 const viewed=openedAt && Number.isFinite(openedAt.getTime())
  ? `First opened ${openedAt.toLocaleString('en-AU',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'})}`
  : customerVersion?.status==='Viewed'?'Opened':null;
 async function revise(){
  if(!selected || revisionLock.current)return;
  if(working){go({quote:working.id,mode:'edit'});return;}
  revisionLock.current=true;setBusy(true);setError('');
  try{
   const source=getQuote((customerVersion || selected).id);
   const revision=Math.max(...selectedFamily.map(q=>quoteRevision(q).revision))+1;
   const draft=await prepareQuoteRevision(source.id,quoteRevisionOverrides(source,uuidv4,revision));
   go({quote:draft.id,mode:'edit'});
  }catch(e){setError(e.message);}finally{revisionLock.current=false;setBusy(false);}
 }
 async function removeDraft(){if(!deleteTarget || busy || supplierActive)return;setBusy(true);setDeleteError('');try{const fallback=quoteAfterDraftDeletion(quotes,deleteTarget);await deleteDraftQuote(deleteTarget.id,job.id,displayName || 'Staff');setDeleteTarget(null);go({quote:fallback,mode:'review'});}catch(e){setDeleteError(e.message);}finally{setBusy(false);}}
 const versionPicker=<EditorActionMenu label={selected?`${quoteReference(selected)} · v${quoteRevision(selected).revision}`:'Choose a quote'} className="quote-version-menu">{Object.entries(groups).filter(([,items])=>items.length).map(([key,items])=><div key={key}><p className="px-2 py-1 text-xs font-semibold text-slate-500">{{drafts:'Working drafts',sent:'Current customer versions',accepted:'Accepted customer versions',previous:'History — earlier versions',tests:'TEST drafts — not for sending'}[key]}</p>{items.map(q=><button type="button" key={q.id} aria-current={selected?.id===q.id?'true':undefined} onClick={()=>go({quote:q.id,mode:'review'})}>{quoteReference(q)} · v{quoteRevision(q).revision} · {q.status} · {quoteTitle(q)}</button>)}</div>)}</EditorActionMenu>;
 const editAction=selected && !creating && (isDraftQuote(selected)?<button type="button" className="editor-tool-button" onClick={()=>go({mode:'edit'})}><Edit3 size={14} aria-hidden="true"/> Edit draft</button>:<button type="button" disabled={busy} className="editor-tool-button" onClick={revise}><Edit3 size={14} aria-hidden="true"/>{busy?'Opening draft…':working?'Continue editing':'Edit quote'}</button>);
 const gptPath=task=>`/lusso-gpt?${new URLSearchParams({job:job.id,task,...(state.sheet && state.sheet!=='new'?{sheet:state.sheet}:{}),...(selected && !creating && isDraftQuote(selected)?{quote:selected.id}:{})})}`;
 const menuActions=<><button type="button" onClick={()=>navigate(gptPath('draft'))}>Lusso GPT</button><button type="button" onClick={()=>go({ai:state.ai==='1'?'0':'1'})}>{state.ai==='1'?'Hide supplier pricing':'Supplier pricing'}</button><button type="button" onClick={()=>go({quote:'new',mode:'edit'})}>New draft</button>{selected && isAM && canDeleteDraftQuote(selected) && <button type="button" disabled={busy || supplierActive} onClick={()=>{setDeleteError('');setDeleteTarget(selected);}}>Delete draft revision</button>}</>;
 const versionNotice=<> {selected && !creating && (isTestQuote(selected) || working || (selected.id!==customerVersion?.id)) && <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 space-y-1">
  {isTestQuote(selected)?<p>TEST · Not for sending</p>:<>
   <p>{customerVersion ? <>Customer version {customerVersion.id===selected.id && state.mode==='review'
    ? <strong>{quoteReference(customerVersion)} · v{quoteRevision(customerVersion).revision}</strong>
    : <button type="button" className="font-semibold underline underline-offset-2" onClick={()=>go({quote:customerVersion.id,mode:'review'})}>{quoteReference(customerVersion)} · v{quoteRevision(customerVersion).revision}</button>}
    {' · '}{customerVersion.status}{viewed && ` · ${viewed}`}</> : 'Not sent to the customer yet.'}</p>
   {working && <p>Working draft · v{quoteRevision(working).revision} · {working.id!==selected.id?'Unsent changes available.':state.mode==='edit'?'Editing this version.':'Reviewing this version.'} Changes stay private until sent.</p>}
   {selected.id!==working?.id && selected.id!==customerVersion?.id && <p><strong>History · v{quoteRevision(selected).revision}</strong> · Saved earlier version.</p>}
  </>}
 </div>}
</>;
 const reviewing=selected && !creating && state.mode!=='edit';
 const editing=selected && !creating && state.mode==='edit';
 const editorNotice=selected && isTestQuote(selected)?'TEST · Not for sending':customerVersion && selected?.id!==customerVersion.id?`Unsent changes · Customer has ${quoteReference(customerVersion)} v${quoteRevision(customerVersion).revision}${viewed?` · ${viewed}`:''}`:'Changes stay private until sent.';
 return <div className="space-y-3">
 {!reviewing && !editing && <><div className="flex flex-wrap items-center gap-2">{versionPicker}<EditorActionMenu label="More actions">{menuActions}</EditorActionMenu></div>{versionNotice}</>}

 {deleteTarget && <DeleteDraftDialog quote={deleteTarget} busy={busy} error={deleteError} onConfirm={removeDraft} onClose={()=>setDeleteTarget(null)}/>}
 {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
 <div className={state.ai==='1'?'grid gap-4 xl:grid-cols-[minmax(0,1fr)_400px] items-start':''}><fieldset disabled={supplierActive} className="min-w-0 project-embedded order-2 xl:order-1">{supplierActive && <p role="status" className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Supplier pricing is running. Draft editing is paused until it stops or asks for your input.</p>}
 {creating?<ProjectScope params={{id:state.quote==='blank'?'new':undefined,jobId:job.id}} search={`?jobId=${job.id}&customerId=${job.customerId}`} >{state.quote==='blank'?<QuoteBuilder embedded/>:<QuoteFromJob/>}</ProjectScope>:selected?<ProjectScope params={{id:selected.id,jobId:job.id}}>{state.mode==='edit'?<QuoteBuilder key={selected.id} embedded versionPicker={versionPicker} menuActions={menuActions} versionNotice={editorNotice} returnItem={editorPosition[selected.id]}
  attachmentFocus={attachmentFocus?.quoteId===selected.id && state.section==='quote' && !state.panel && !supplierActive ? attachmentFocus : null} onAttachmentFocused={onAttachmentFocused}
  onReview={(id,item)=>{setEditorPosition(previous=>({...previous,[id]:item}));go({quote:id,mode:'review'});}}/>:<QuoteView key={selected.id} embedded historical={selected.id!==customerVersion?.id && selected.status!=='Draft'} versionPicker={versionPicker} editAction={editAction} menuActions={menuActions} versionNotice={versionNotice}/>}</ProjectScope>:<div className="rounded-xl border border-dashed border-slate-300 p-8 text-center"><h2 className="font-semibold">Prepare this project’s quote</h2><p className="mt-2 text-sm text-slate-500">Use the measure sheet, then obtain supplier pricing and review the draft here.</p><button className="mt-4 rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white" onClick={()=>go({quote:'new',mode:'edit'})}>Create draft from measurements</button><button type="button" className="ml-2 mt-4 rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold" onClick={()=>navigate(gptPath('draft'))}>Prepare with Lusso GPT</button></div>}
 </fieldset>{state.ai==='1' && <aside aria-label="Supplier pricing assistant" className="order-1 xl:order-2 rounded-xl border border-amber-200 bg-white p-4 xl:sticky xl:top-44 max-h-[80dvh] overflow-y-auto"><div className="flex justify-between gap-2 mb-4"><h2 className="font-semibold">Supplier pricing</h2><button aria-label="Close supplier pricing" onClick={()=>go({ai:'0'})}>×</button></div><ProjectScope params={{jobId:job.id}}><QuoteAssistant embedded onActivityChange={setSupplierActive}/></ProjectScope></aside>}</div>
 </div>;
}
