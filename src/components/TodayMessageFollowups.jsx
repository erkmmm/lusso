import {useCallback,useEffect,useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {MessageSquare} from 'lucide-react';
import {formatDistanceToNowStrict} from 'date-fns';
import {supabase} from '../lib/supabase';
import {buildMessageFollowups,fetchFollowupRows} from '../lib/messageFollowups';
import {getCustomers,getJobs,getQuotes} from '../store/data';
import {reportingQuotes} from '../lib/quoteVersions';
import Card from './Card';

const day=86400000;
function read(key){try{return JSON.parse(localStorage.getItem(key)||'{}')||{};}catch{return {};}}
export default function TodayMessageFollowups({ownerId,tick}){
  const key='lusso:followups:'+ownerId,navigate=useNavigate();
  const [rows,setRows]=useState([]),[error,setError]=useState(false),[overrides,setOverrides]=useState(()=>read(key)),[undo,setUndo]=useState(null),[limit,setLimit]=useState(6);
  useEffect(()=>{setOverrides(read(key));setUndo(null);},[key]);
  const refresh=useCallback(async()=>{
    if(!supabase||!ownerId)return;
    try{setRows(await fetchFollowupRows(supabase));setError(false);}
    catch{setError(true);}
  },[ownerId]);
  useEffect(()=>{
    void refresh();const timer=setInterval(()=>{if(!document.hidden)void refresh();},60000);
    const onVisible=()=>{if(!document.hidden)void refresh();};document.addEventListener('visibilitychange',onVisible);
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',onVisible);};
  },[refresh,tick]);
  function update(id,value){
    const previous=overrides[id],next={...overrides};
    if(value===undefined)delete next[id];else next[id]=value;
    setOverrides(next);try{localStorage.setItem(key,JSON.stringify(next));}catch{/* current session still works */}
    if(value!==undefined)setUndo({id,previous});
  }
  const items=error?[]:buildMessageFollowups({rows,customers:getCustomers(),jobs:getJobs(),quotes:reportingQuotes(getQuotes()),overrides});
  if(!items.length&&!error&&!undo)return null;
  return <Card className="overflow-hidden" aria-label="Message follow-ups">
    <div className="border-b border-slate-100 px-4 py-3">
      <h2 className="flex items-center gap-2 font-semibold text-slate-900"><MessageSquare size={17} aria-hidden="true"/> Message follow-ups{items.length>0?' · '+items.length:''}</h2>
      <p className="mt-1 text-xs text-slate-500">Messages to answer and customer replies worth chasing.</p>
      {error&&<p role="status" className="mt-2 text-sm">Couldn’t check messages. <button type="button" onClick={refresh} className="workspace-text-link">Retry</button></p>}
      {undo&&<button type="button" className="workspace-text-link mt-1 text-xs" onClick={()=>{update(undo.id,undo.previous);setUndo(null);}}>Undo last change</button>}
    </div>
    {[
      ['reply','Needs your reply'],['waiting','Waiting on customer']
    ].map(([kind,label])=>{
      const group=items.filter(item=>item.kind===kind);if(!group.length)return null;
      return <section key={kind} aria-label={label}>
        <h3 className="px-4 pt-3 text-xs font-semibold text-slate-600">{label}</h3>
        <ul className="divide-y divide-slate-100 px-4">{group.slice(0,limit).map(item=>{
          const link='/inbox?message='+encodeURIComponent(item.id)+'&prepareFollowup=1';
          return <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
            <div className="min-w-0 flex-1 basis-44">
              <p className="text-sm font-medium text-slate-900">{item.name} <span className="ml-1 text-xs font-normal text-slate-500">{item.channel.toUpperCase()} · {formatDistanceToNowStrict(new Date(item.at),{addSuffix:true})}</span></p>
              <p className="truncate text-xs text-slate-600">{item.preview}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={()=>navigate(link)} className="rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-medium text-sky-800">Review draft</button>
              <button type="button" onClick={()=>update(item.id,Date.now()+day)} className="workspace-text-link px-1.5 py-1 text-xs" title="Snooze for one day">Snooze</button>
              <button type="button" onClick={()=>update(item.id,'done')} className="workspace-text-link px-1.5 py-1 text-xs">Done</button>
            </div>
          </li>;
        })}</ul>
        {group.length>limit&&<button type="button" className="workspace-text-link px-4 pb-3 text-xs" onClick={()=>setLimit(n=>n+6)}>Show more {label.toLowerCase()}</button>}
      </section>;
    })}
  </Card>;
}

