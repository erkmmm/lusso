import {useState,useEffect,useRef} from 'react';
import {createPortal} from 'react-dom';
import {useProfile} from '../../contexts/UserProfileContext';
import {v4 as uuidv4} from 'uuid';
import {duplicateQuote,getQuote,deleteDraftQuote} from '../../store/data';
import {syncNow} from '../../store/db';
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
  <p className="mt-3 text-sm text-slate-700">Delete <strong>{quote.quoteNumber}</strong> — {quote.title}?</p>
  <p className="mt-2 text-sm text-slate-500">This removes this unsent draft only. Sent versions and their customer activity stay in the project.</p>
  {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
  <div className="mt-5 flex justify-end gap-2"><button autoFocus className={button} disabled={busy} onClick={onClose}>Cancel</button><button className="rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={busy} onClick={onConfirm}>{busy?'Deleting…':'Delete draft revision'}</button></div>
 </dialog>,document.body);
}
export default function ProjectQuotes({job,quotes,state,go}){
 const groups=quoteGroups(quotes),ordered=[...groups.drafts,...groups.accepted,...groups.sent,...groups.previous,...groups.tests];
 const selected=state.quote?quotes.find(q=>q.id===state.quote):ordered[0];
 const creating=['new','blank'].includes(state.quote);
 const {isAM,displayName}=useProfile() || {};
 const [deleteTarget,setDeleteTarget]=useState(null),[deleteError,setDeleteError]=useState('');
 const [supplierActive,setSupplierActive]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function revise(){if(!selected || busy)return;setBusy(true);setError('');try{const source=getQuote(selected.id);const family=quoteRevision(source).familyId;const revision=Math.max(...quotes.filter(q=>quoteRevision(q).familyId===family).map(q=>Number(quoteRevision(q).revision) || 1))+1;const draft=duplicateQuote(source.id,quoteRevisionOverrides(source,uuidv4,revision));await syncNow([{table:'quotes',record:draft}]);go({quote:draft.id,mode:'edit'});}catch(e){setError(e.message);}finally{setBusy(false);}}
 async function removeDraft(){if(!deleteTarget || busy || supplierActive)return;setBusy(true);setDeleteError('');try{const fallback=quoteAfterDraftDeletion(quotes,deleteTarget);await deleteDraftQuote(deleteTarget.id,job.id,displayName || 'Staff');setDeleteTarget(null);go({quote:fallback,mode:'review'});}catch(e){setDeleteError(e.message);}finally{setBusy(false);}}
 return <div className="space-y-4"><div className="flex flex-wrap justify-between gap-3"><div className="min-w-0 flex-1"><label className="block text-xs font-medium text-slate-500 mb-1">Quote / version</label><select aria-label="Quote version" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm w-full max-w-xl" value={creating?state.quote:selected?.id || ''} onChange={e=>go({quote:e.target.value,mode:'review'})}>{!selected && !creating && <option value="">{state.quote?'Choose a quote':'No quote yet'}</option>}{creating && <option value={state.quote}>New draft</option>}{Object.entries(groups).filter(([,items])=>items.length).map(([key,items])=><optgroup key={key} label={{drafts:'Drafts',sent:'Sent to customer',accepted:'Accepted',previous:'Previous versions / other quotes',tests:'TEST drafts — not for sending'}[key]}>{items.map(q=><option key={q.id} value={q.id}>{q.quoteNumber} · {q.status} · {q.title}</option>)}</optgroup>)}</select></div><div className="flex items-end gap-2"><button className={button} onClick={()=>go({quote:'new',mode:'edit'})}>New draft</button><button className="rounded-lg bg-amber-600 px-3 py-2 text-sm font-semibold text-white" onClick={()=>go({ai:state.ai==='1'?'0':'1'})}>{state.ai==='1'?'Hide supplier pricing':'Get supplier prices'}</button></div></div>
 {selected && !creating && <div className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-3 ${isTestQuote(selected)?'border-purple-300 bg-purple-50':'border-slate-200 bg-white'}`}><div><span className="text-xs font-semibold uppercase tracking-wide">{isTestQuote(selected)?'TEST · ':''}{selected.status}</span><p className="text-sm font-medium">{selected.title}</p>{!isDraftQuote(selected) && <p className="text-xs text-slate-500 mt-1">This saved customer version is preserved. Create a revision to make changes.</p>}</div>{isDraftQuote(selected)?<div className="flex gap-2"><button className={button} onClick={()=>go({mode:state.mode==='edit'?'review':'edit'})}>{state.mode==='edit'?'Review draft':'Edit draft'}</button>{isAM && canDeleteDraftQuote(selected) && <details className="relative"><summary className={`${button} cursor-pointer`}>Actions</summary><div className="absolute right-0 top-full z-40 mt-1 w-52 rounded-xl border bg-white p-1 shadow-lg"><button disabled={busy || supplierActive} className="w-full rounded-lg px-3 py-2 text-left text-sm text-red-700 hover:bg-red-50 disabled:opacity-50" onClick={e=>{e.currentTarget.closest('details').removeAttribute('open');setDeleteError('');setDeleteTarget(selected);}}>Delete draft revision</button></div></details>}</div>:<button disabled={busy} className={button} onClick={revise}>{busy?'Creating revision…':'Create revision'}</button>}</div>}
 {deleteTarget && <DeleteDraftDialog quote={deleteTarget} busy={busy} error={deleteError} onConfirm={removeDraft} onClose={()=>setDeleteTarget(null)}/>}
 {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
 <div className={state.ai==='1'?'grid gap-4 xl:grid-cols-[minmax(0,1fr)_400px] items-start':''}><fieldset disabled={supplierActive} className="min-w-0 project-embedded order-2 xl:order-1">{supplierActive && <p role="status" className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Supplier pricing is running. Draft editing is paused until it stops or asks for your input.</p>}
 {creating?<ProjectScope params={{id:state.quote==='blank'?'new':undefined,jobId:job.id}} search={`?jobId=${job.id}&customerId=${job.customerId}`} >{state.quote==='blank'?<QuoteBuilder embedded/>:<QuoteFromJob/>}</ProjectScope>:selected?<ProjectScope params={{id:selected.id,jobId:job.id}}>{state.mode==='edit' && isDraftQuote(selected)?<QuoteBuilder key={selected.id} embedded/>:<QuoteView key={selected.id} embedded/>}</ProjectScope>:<div className="rounded-xl border border-dashed border-slate-300 p-8 text-center"><h2 className="font-semibold">Prepare this project’s quote</h2><p className="mt-2 text-sm text-slate-500">Use the measure sheet, then obtain supplier pricing and review the draft here.</p><button className="mt-4 rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white" onClick={()=>go({quote:'new',mode:'edit'})}>Create draft from measurements</button></div>}
 </fieldset>{state.ai==='1' && <aside aria-label="Supplier pricing assistant" className="order-1 xl:order-2 rounded-xl border border-amber-200 bg-white p-4 xl:sticky xl:top-44 max-h-[80dvh] overflow-y-auto"><div className="flex justify-between gap-2 mb-4"><h2 className="font-semibold">Supplier pricing</h2><button aria-label="Close supplier pricing" onClick={()=>go({ai:'0'})}>×</button></div><ProjectScope params={{jobId:job.id}}><QuoteAssistant embedded onActivityChange={setSupplierActive}/></ProjectScope></aside>}</div>
 </div>;
}
