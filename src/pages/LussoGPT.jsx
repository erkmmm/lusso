import {useCallback,useEffect,useRef,useState} from 'react';
import {Link,useSearchParams} from 'react-router-dom';
import {ArrowUp, ArrowUpRight, Briefcase, Clipboard, ClipboardCheck, FileSearch, FileText, Inbox, Plus, Sparkles, ListChecks} from 'lucide-react';
import {v4 as uuidv4} from 'uuid';
import {addActivity,createQuote,getCurtainRates,getCustomer,getJob,getJobs,getMeasureSheet,getMeasureSheetsByJob,getPricedItems,getQuote,getQuotesByJob} from '../store/data';
import {pendingIds,syncNow} from '../store/db';
import {useProfile} from '../contexts/UserProfileContext';
import {useAuth} from '../contexts/AuthContext';
import {useDataRefresh} from '../hooks/useDataRefresh';
import {askLusso} from '../lib/lussoGptChat';
import {supabase} from '../lib/supabase';
import {draftFromMeasure} from '../lib/lussoDraft';
import {
  buildPricingHandoff, findWorkingDraft, gptLineIssues, isWorkingDraft, projectOpeningsPath, projectQuotePath, quoteSheetId, revisionChanged,
} from '../lib/lussoGptQuote';
import LussoChatAnswer from '../components/LussoChatAnswer';
import '../styles/lusso-gpt.css';

const EXAMPLES=[
  {key:'draft', icon:FileText,title:'Prepare a draft quote',sub:'Start from the project’s saved measurements'},
  {key:'review',icon:FileSearch,title:'Check what’s missing',sub:'Find specs or decisions holding up pricing'},
  {key:'handoff',icon:Clipboard,title:'Finish supplier pricing',sub:'Copy a scoped prompt for ChatGPT'},
];
const WORKSPACE_PROMPTS=[
  {key:'priorities',icon:ListChecks,title:'What should I do right now?',sub:'See today’s priorities across Lusso',prompt:'What should I do right now?'},
  {key:'inbox',icon:Inbox,title:'What needs a reply?',sub:'Check new messages and leads',prompt:'Check Lusso for unread inbound messages and new website leads that need a reply. Give me the most important ones and link to the relevant places.'},
  {key:'find',icon:FileSearch,title:'Find a quote or project',sub:'Search by name or reference',fill:'Find the latest update for '},
];
const standard='rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50';
const main='rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50';
const field='w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800';

export default function LussoGPT(){
  const [params,setParams]=useSearchParams();
  const {user}=useAuth();
  const {displayName}=useProfile() || {};
  useDataRefresh();
  const jobId=params.get('job') || '';
  const job=getJob(jobId);
  const scopeKey=JSON.stringify([user?.id || '',jobId,params.get('quote') || '',params.get('sheet') || '']);
  const [scopes,setScopes]=useState(()=>new Map());
  const rememberScope=useCallback((key,snapshot)=>setScopes(previous=>{
    const next=new Map(previous);next.delete(key);next.set(key,snapshot);
    if(next.size>12)next.delete(next.keys().next().value);
    return next;
  }),[]);
  function setJob(id,task){setParams({...id&&{job:id},...task&&{task}})}
  return <LussoChat key={scopeKey} scopeKey={scopeKey} initialChat={scopes.get(scopeKey)} rememberScope={rememberScope} job={job?.deletedAt?null:job} onJob={setJob}
    initialQuote={params.get('quote')} initialSheet={params.get('sheet')} initialIntent={params.get('task')} actor={displayName || 'Staff'} />;
}

function LussoChat({job,onJob,initialQuote,initialSheet,initialIntent,actor,scopeKey,initialChat,rememberScope}){
  const [messages,setMessages]=useState(()=>initialChat?.messages || []);
  const [prompt,setPrompt]=useState(()=>initialChat?.prompt || '');
  const [task,setTask]=useState(EXAMPLES.some(x=>x.key===initialIntent)?initialIntent:'');
  const [sheetChoice,setSheetChoice]=useState(initialSheet || '');
  const [draftChoice,setDraftChoice]=useState(initialQuote || '');
  const [jobSearch,setJobSearch]=useState('');
  const [inHouse,setInHouse]=useState(false);
  const [rollerLabour,setRollerLabour]=useState('');
  const [busy,setBusy]=useState('');
  const [error,setError]=useState('');
  const [failedChat,setFailedChat]=useState(null);
  const [provider,setProvider]=useState(()=>initialChat?.provider || '');
  // Keep only the latest conversation per scope in memory. Do not put customer
  // conversations into browser storage or reuse them under another account.
  useEffect(()=>{rememberScope(scopeKey,{messages,prompt,provider});},[rememberScope,scopeKey,messages,prompt,provider]);
  const [awayFromLatest,setAwayFromLatest]=useState(false);
  const [copy,setCopy]=useState('');
  const [manual,setManual]=useState(false);
  const [unsynced,setUnsynced]=useState(false);
  const lock=useRef(false);
  const life=useRef(0);
  const sheetSelect=useRef(null);
  const composer=useRef(null);
  const bottom=useRef(null);
  const latestRequest=messages.filter(m=>m.role==='user').at(-1)?.text || '';
  const drafts=job?getQuotesByJob(job.id).filter(isWorkingDraft):[];
  const chosenDraft=drafts.find(q=>q.id===draftChoice);
  const sheets=job?getMeasureSheetsByJob(job.id).filter(s=>!s.deletedAt):[];
  const selectedSheet=sheets.find(s=>s.id===(quoteSheetId(chosenDraft) || sheetChoice)) || (sheets.length===1?sheets[0]:null);
  const previewDraft=chosenDraft || (!draftChoice && findWorkingDraft(drafts,selectedSheet?.id,'',selectedSheet?.lineItems)) || null;
  const pending=previewDraft?.lineItems?.flatMap(gptLineIssues) || [];
  const source=previewDraft?.lineItems?.find(l=>l.lussoGpt)?.lussoGpt.source;
  const shifted=revisionChanged(previewDraft,selectedSheet);
  const currentDraftNotWorking=Boolean(draftChoice && !chosenDraft);
  // The handoff contains no quote token, personal contact information or account credentials.
  const handoff=previewDraft && job?buildPricingHandoff({job,quote:previewDraft,sheet:selectedSheet,origin:window.location.origin,request:latestRequest}):'';
  const sheetIssues=task==='review' && !previewDraft && selectedSheet ? selectedSheet.lineItems?.flatMap(line=>{
    if(line.takeoffRemoved)return [];
    const problems=gptLineIssues({...line,lussoGpt:true})[0]?.issues.filter(i=>!['supplier price','installation labour'].includes(i)) || [];
    return problems.length?[{line,problems}]:[];
  }) || [] : [];
  const jobs=getJobs().filter(j=>!j.deletedAt);
  const filteredJobs=jobs.filter(j=>!jobSearch.trim() || `${j.jobNumber || ''} ${j.title || ''} ${getCustomer(j.customerId)?.name || ''}`.toLowerCase().includes(jobSearch.trim().toLowerCase()));
  const shownJobs=(jobSearch?filteredJobs:jobs.slice(-30).reverse()).slice(0,30);
  const scroll=()=>requestAnimationFrame(()=>bottom.current?.scrollIntoView({
    behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'nearest',
  }));
  const turn = (key) => {
    setTask(key);setError('');setCopy('');setManual(false);
    if(!job) requestAnimationFrame(()=>sheetSelect.current?.focus());
    else scroll();
  };
  function clear(){
    life.current++;lock.current=false;
    setMessages([]);setTask('');setPrompt('');setError('');setFailedChat(null);setProvider('');setCopy('');setManual(false);setBusy('');
    composer.current?.focus();
  }
  function submit(event){event.preventDefault();void sendPrompt(prompt);}
  async function sendPrompt(value,retryHistory){
    const message=value.trim();
    if(!message || lock.current)return;
    lock.current=true; const run=++life.current;
    setPrompt('');setError('');setFailedChat(null);setBusy('chat');
    const history=retryHistory || messages.slice(-8);
    if(!retryHistory)setMessages(current=>[...current,{role:'user',text:message}]);
    scroll();
    // Quote requests open the safe, structured action; text never changes any
    // project record or acts as approval to send or to use unverified rates.
    const explicitDraft=/\b(?:prepare|create|start|build|draft)\b.{0,30}\bquote\b/i.test(message);
    const localTask = explicitDraft ? 'draft' : job && /\b(?:finish pricing|copy prompt|supplier pricing|handoff)\b/i.test(message)?'handoff' : job && /\b(?:what(?:’s|'s| is) missing|missing spec|check opening)\b/i.test(message)?'review':'';
    setTask(localTask);
    try{
      const result=await askLusso({jobId:job?.id || null,sheetId:selectedSheet?.id || null,message,history});
      if(run!==life.current)return;
      setMessages(current=>[...current,{role:'assistant',text:result.reply}]);setProvider(result.provider);
    } catch(e){if(run===life.current){setError(e instanceof Error?e.message:'Chat unavailable.');setFailedChat({message,history});}}
    finally{if(run===life.current){lock.current=false;setBusy('');scroll();}}
  }
  async function prepare(){
    if(!job || lock.current)return;
    if(navigator.locks) return navigator.locks.request(`lusso-gpt-draft:${job.id}`,{ifAvailable:true},async gate=>{
      if(!gate){setError('A draft for this project is being prepared in another tab.');return;}
      await prepareDraft();
    });
    await prepareDraft();
  }
  async function prepareDraft(){
    if(!job || !selectedSheet || lock.current || currentDraftNotWorking)return;
    if(previewDraft){turn('handoff');return;}
    const work= getQuotesByJob(job.id).filter(isWorkingDraft);
    if(work.length){setError('This project already has an unsent draft. Choose it above to avoid a duplicate.');return;}
    lock.current=true;const run=++life.current;setError('');setBusy('draft');
    try{
      const fresh=getMeasureSheet(selectedSheet.id);
      if(!fresh || fresh.deletedAt || fresh.jobId!==job.id || fresh.updatedAt!==selectedSheet.updatedAt) throw new Error('The measure sheet changed. Reopen the project and check the latest revision first.');
      if(rollerLabour!=='' && (!Number.isFinite(Number(rollerLabour)) || Number(rollerLabour)<0)) throw new Error('Enter a valid roller fitting cost, or leave it blank.');
      if(supabase){
        const [cloudSheet,cloudDrafts]=await Promise.all([
          supabase.from('measure_sheets').select('updated_at').eq('id',fresh.id).eq('job_id',job.id).is('deleted_at',null).maybeSingle(),
          supabase.from('quotes').select('id,title,status,sent_at,accepted_at,first_opened_at').eq('job_id',job.id).eq('status','Draft').is('deleted_at',null),
        ]);
        if(cloudSheet.error || cloudDrafts.error)throw new Error('Could not confirm this project online. Nothing was created.');
        if(!cloudSheet.data || !fresh.updatedAt || Date.parse(cloudSheet.data.updated_at)!==Date.parse(fresh.updatedAt))throw new Error('The saved measure sheet differs from this device’s copy. Refresh the project before preparing a draft.');
        if(cloudDrafts.data?.some(q=>isWorkingDraft({id:q.id,title:q.title,status:q.status,sentAt:q.sent_at,acceptedAt:q.accepted_at,firstOpenedAt:q.first_opened_at}))){
          throw new Error('There is already an online draft for this project. Refresh and choose it rather than creating another.');
        }
      }
      const {lines,provisional,rollerSupplyOnly}=draftFromMeasure(fresh,{inHouseCurtains:inHouse,rollerLabour,rates:getCurtainRates(),library:getPricedItems()});
      if(!lines.length)throw new Error('There are no saved openings to put on the quote.');
      const textItems=[];
      if(provisional)textItems.push({id:uuidv4(),heading:'Provisional measurements',body:'Pricing is based on plan dimensions. A site check measure is required before ordering.'});
      if(rollerSupplyOnly)textItems.push({id:uuidv4(),heading:'Roller blind installation',body:'Supply only for roller blinds. Installation labour is not included.'});
      const customer=getCustomer(job.customerId);
      const quote=createQuote({jobId:job.id,customerId:job.customerId,measureSheetId:fresh.id,
        title:[customer?.name,job.title || 'Quote'].filter(Boolean).join(' — '),siteAddress:job.siteAddress || customer?.address || '',
        salesperson:actor,lineItems:lines,textItems,status:'Draft'});
      setDraftChoice(quote.id);
      const confirmation=await syncNow([{table:'quotes',record:getQuote(quote.id) || quote}]);
      if(confirmation.errors.length){
        if(run===life.current){setUnsynced(true);setTask('handoff');}
        throw new Error('Draft saved on this device, but online sync is not confirmed. Open the draft and sync it before copying a handoff.');
      }
      addActivity({jobId:job.id,type:'quote_created',message:`Quote ${getQuote(quote.id)?.quoteNumber || quote.quoteNumber} prepared in Lusso GPT`,user:actor});
      if(run===life.current){setTask('handoff');setMessages(current=>[...current,{role:'assistant',text:'Draft saved. Nothing was sent or ordered.'}]);}
    }catch(e){if(run===life.current)setError(e.message || 'Could not prepare the draft.');}
    finally{if(run===life.current){setBusy('');lock.current=false;scroll();}}
  }
  async function copyPrompt(){
    if(!handoff || unsynced)return;
    if(pendingIds('quotes').has(previewDraft.id)){setCopy('This draft has unsynced changes. Sync the draft before sharing the pricing prompt.');return;}
    if(getQuote(previewDraft.id)?.updatedAt!==previewDraft.updatedAt){setCopy('The draft changed. Reopen the latest version before copying the prompt.');return;}
    try{await navigator.clipboard.writeText(handoff);setCopy('Copied. Paste it into your Dot chat.');setManual(false);}
    catch{setManual(true);setCopy('Select and copy the prompt below.');}
  }

  const conversation=messages.length>0 && <section className="lusso-gpt-conversation" aria-label="Conversation" role="log">
        {messages.map((m,i)=><div key={i} className={m.role==='user'?'lusso-gpt-message lusso-gpt-user':'lusso-gpt-message'}>
          <span className="sr-only">{m.role==='user'?'You:':'Lusso GPT:'}</span>{m.role==='user'?m.text:<LussoChatAnswer text={m.text} onJob={onJob} currentJobId={job?.id} projectActionsDisabled={!!busy}/>}
        </div>)}
        {busy==='chat' && <p role="status" className="text-sm text-slate-500">Looking into that…</p>}
      </section>;
  return <div className="lusso-gpt">
    <header className="lusso-gpt-top">
      <Link to="/lusso-gpt" className="inline-flex items-center gap-2 font-semibold tracking-tight text-slate-800"><Sparkles size={17} aria-hidden="true"/> Lusso GPT</Link>
      <button type="button" onClick={clear} className={standard} disabled={busy==='draft'}><Plus className="inline" size={16} aria-hidden="true"/> New chat</button>
    </header>
    <div className="lusso-gpt-scroll" onScroll={e=>{
      const el=e.currentTarget;
      setAwayFromLatest(el.scrollHeight-el.scrollTop-el.clientHeight>220);
    }}>
    <section aria-label="Lusso GPT workspace" className={messages.length || task?'lusso-gpt-main lusso-gpt-active':'lusso-gpt-main'}>
      {!messages.length && !task && <div className="text-center">
        <div className="lusso-gpt-mark"><Sparkles size={27} aria-hidden="true"/></div>
        <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900">What can I help with?</h1>
        <p className="mt-3 text-sm text-slate-500"> {job?'Ask about this project, review the specs or prepare a quote.':'Ask across Lusso, find a record or see what needs your attention today.'} </p>
      </div>}
      {!task && <div className="lusso-gpt-suggestions" aria-label="Prompt suggestions">
        {(job?EXAMPLES:WORKSPACE_PROMPTS).map(({key,title,sub,icon:Icon,prompt:example,fill})=><button type="button" key={key} disabled={!!busy} onClick={()=>{if(example)void sendPrompt(example);else if(fill){setPrompt(fill);composer.current?.focus();}else turn(key);}}><Icon size={19} aria-hidden="true"/><span><b>{title}</b><small>{sub}</small></span><ArrowUpRight size={15} aria-hidden="true" className="lusso-gpt-arrow"/></button>)}
      </div>}
      {task&&conversation}
      <section className={task?'lusso-gpt-panel':'lusso-gpt-context'} aria-label="Project context">
        {task && <div className="flex justify-between items-start gap-3"><h2 className="font-semibold text-slate-900">{EXAMPLES.find(x=>x.key===task)?.title}</h2>
        <button type="button" className="text-sm underline text-slate-500" onClick={()=>setTask('')} disabled={busy==='draft'}>Close</button></div>}
        {task && !job && <label className="block w-full text-sm"><span className="sr-only">Find a project</span><input value={jobSearch} onChange={e=>setJobSearch(e.target.value)} placeholder="Find by project, job number or customer" className={field}/></label>}
        {job ? <div className="flex flex-wrap items-center gap-2 text-sm"><Briefcase size={16} aria-hidden="true"/><Link to={`/jobs/${job.id}`} className="font-medium underline underline-offset-2">{job.jobNumber} · {job.title}</Link><button type="button" onClick={()=>onJob('',task)} disabled={!!busy} className="text-xs text-slate-500 px-2 py-2">Change project</button></div> :
          <label className="inline-flex items-center gap-2 text-sm"><Briefcase size={16} aria-hidden="true"/><span className="sr-only">Project</span>
          <select ref={sheetSelect} className={field} value="" disabled={!!busy} onChange={e=>{if(e.target.value) onJob(e.target.value,task);}}>
            <option value="">{jobSearch && !filteredJobs.length?'No matching project':'All Lusso · optional project filter'}</option>{shownJobs.map(j=><option key={j.id} value={j.id}>{j.jobNumber} · {j.title}</option>)}
          </select></label>}
        {task && job && <>
          {sheets.length>1 && <label className="block text-sm">Measure sheet
            <select className={field} value={selectedSheet?.id || ''} onChange={e=>{setSheetChoice(e.target.value);setDraftChoice('');setCopy('');setManual(false);}} disabled={!!busy}>
              <option value="">Choose a saved sheet</option>{sheets.map(s=><option key={s.id} value={s.id}>{s.title || s.name || s.measureDate || 'Measure sheet'} · {(s.lineItems || []).length} openings</option>)}
            </select></label>}
          {!sheets.length && <p className="text-sm text-slate-500">No saved measure sheet on this job yet. <Link className="underline" to={`/jobs/${job.id}?section=measurements`}>Open Measure</Link></p>}
          {drafts.length>0 && <label className="block text-sm">Working draft
            <select className={field} value={previewDraft?.id || ''} onChange={e=>{const next=drafts.find(d=>d.id===e.target.value);setDraftChoice(e.target.value);setCopy('');setManual(false);if(quoteSheetId(next))setSheetChoice(quoteSheetId(next));}} disabled={!!busy}>
              <option value="">Choose the existing draft</option>{drafts.map(d=><option key={d.id} value={d.id}>{d.quoteNumber} · {d.title}</option>)}
            </select></label>}
          {currentDraftNotWorking && <p role="status" className="text-sm text-amber-800">That quote isn’t an unsent working draft. Choose a working draft before handing it off.</p>}
          {previewDraft ? <>
            {shifted && <p role="status" className="text-sm text-amber-800">The measure sheet has changed since this draft was made. Check the differences before repricing.</p>}
            {source==='plan' && <p className="text-sm text-slate-600">Plan measurements are provisional. Site check measure required before ordering.</p>}
            {pending.length ? <>
              <h3 className="text-sm font-semibold">Needs pricing or review · {pending.length}</h3>
              <ul className="lusso-gpt-issues">{pending.map(({id,line,supplier,issues})=><li key={id}><strong>{line.location || line.productNameSnapshot || 'Unnamed item'}</strong><span>{supplier} · {issues.join(', ')}</span></li>)}</ul>
              <div className="flex flex-wrap items-center gap-2"><button className={main} type="button" onClick={copyPrompt} disabled={unsynced}><ClipboardCheck size={15} className="inline mr-1" aria-hidden="true"/> Copy prompt for ChatGPT</button>
              <Link to={projectQuotePath(job.id,previewDraft.id)} className={standard}>Review draft <ArrowUpRight size={15} className="inline" aria-hidden="true"/></Link></div>
            </>:<p className="text-sm text-slate-600">No missing prices or fitting costs detected. <Link className="underline" to={projectQuotePath(job.id,previewDraft.id)}>Review the draft</Link> before sending.</p>}
            {previewDraft.textItems?.some(item=>item.heading==='Roller blind installation' && /not included/i.test(item.body)) && <p className="text-sm font-medium text-amber-800">Roller blinds: supply only. Installation labour is not included.</p>}
            {pending.some(row=>row.issues.includes('installation labour')) && <p className="text-sm font-medium text-amber-800">Installation labour is not yet fully priced.</p>}
            {copy && <p className="text-sm text-slate-600" role="status">{copy}</p>}
            {manual && <textarea className={field} value={handoff} rows={6} readOnly aria-label="ChatGPT pricing prompt" onFocus={e=>e.target.select()}/>}
          </>:selectedSheet && <div className="space-y-3">
            <p className="text-sm text-slate-600">{(selectedSheet.lineItems || []).length} saved openings. This creates a private, unsent draft. Supplier prices won’t be guessed.</p>
            {task==='review' && <div className="space-y-2 text-sm text-slate-600">
              {sheetIssues.length>0 ? <ul className="lusso-gpt-issues" aria-label="Missing opening details">{sheetIssues.map(({line,problems})=><li key={line.id}><strong>{line.location || 'Unnamed opening'}</strong><span>{problems.join(', ')}</span></li>)}</ul> : <p>No obvious missing dimensions or core specifications on this sheet.</p>}
              <Link to={projectOpeningsPath(job.id,selectedSheet.id)} className="underline">Check opening specifications</Link> before preparing the draft.</div>}
            {task==='handoff' && <p className="text-sm text-slate-600">Prepare the draft first so ChatGPT can update it without creating a second quote.</p>}
            {task==='draft' && <details className="text-sm text-slate-700"><summary className="cursor-pointer font-medium">Optional pricing choices</summary><div className="mt-2 space-y-3">
              <label className="flex items-start gap-2"><input type="checkbox" checked={inHouse} onChange={e=>setInHouse(e.target.checked)} disabled={!!busy}/> Use Lusso’s configured rates for in-house curtains only, not supplier curtains</label>
              <label className="block">Roller fitting cost per blind (AUD ex GST)
                <input className={field} type="number" min="0" step=".01" value={rollerLabour} onChange={e=>setRollerLabour(e.target.value)} placeholder="Blank = still to price; 0 = supply only" disabled={!!busy}/>
              </label></div></details>}
            <button type="button" className={main} onClick={prepare} disabled={!!busy || currentDraftNotWorking || drafts.length>0 || !selectedSheet.lineItems?.length}>{busy==='draft'?'Saving draft…':'Prepare draft'}</button>
          </div>}
        </>}
      </section>
      {!task&&conversation}
      {error && <div className="lusso-gpt-error"><p role="alert">{error}</p>{failedChat&&<button type="button" className={standard} disabled={!!busy} onClick={()=>void sendPrompt(failedChat.message,failedChat.history)}>Retry response</button>}</div>}
      <div ref={bottom}/>
    </section>
    </div>
    <footer className="lusso-gpt-footer">
      {messages.length>0&&awayFromLatest&&<button type="button" className="lusso-gpt-latest" onClick={scroll}>↓ Jump to latest</button>}
      <form onSubmit={submit} className="lusso-gpt-composer">
        <textarea ref={composer} aria-label="Ask Lusso GPT" rows={1} maxLength={1200} value={prompt}
          onChange={e=>setPrompt(e.target.value)} placeholder={job?'Ask about this project':'Ask anything about your Lusso work'}
          onKeyDown={e=>{if(e.key==='Enter' && !e.shiftKey && !e.nativeEvent.isComposing){e.preventDefault();void sendPrompt(e.currentTarget.value);}}}/>
        <button type="submit" aria-label="Send message" disabled={!prompt.trim() || !!busy}><ArrowUp size={20}/></button>
      </form>
      <p className="text-xs text-slate-500 text-center">Staff only · Read-only chat. Draft tools never send or order.{provider && provider!=='Lusso work queue' ? ` AI replies via ${provider}.` : ''}</p>
    </footer>
  </div>;
}
