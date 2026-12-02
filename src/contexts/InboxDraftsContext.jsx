import {useEffect,useMemo,useSyncExternalStore} from 'react';
import {useAuth} from './AuthContext';
import {supabase} from '../lib/supabase';
import {getInboxDraftStore} from '../lib/inboxDrafts';
import {InboxDraftContext as Context} from './inboxDraftContext';
export function InboxDraftsProvider({children,store:provided}){
  const auth=useAuth();const ownerId=auth?.user?.id;
  const store=useMemo(()=>provided||getInboxDraftStore({ownerId,client:supabase}),[provided,ownerId]);
  const version=useSyncExternalStore(store.subscribe,store.snapshot,store.snapshot);
  useEffect(()=>{
    void store.refresh();const online=()=>{void store.refresh();};const leaving=()=>{void store.flush();};const visible=()=>{if(document.visibilityState==='visible')void store.refresh();else leaving();};
    window.addEventListener('online',online);window.addEventListener('pagehide',leaving);document.addEventListener('visibilitychange',visible);
    return()=>{leaving();window.removeEventListener('online',online);window.removeEventListener('pagehide',leaving);document.removeEventListener('visibilitychange',visible);};
  },[store]);
  return <Context.Provider key={ownerId||'provided'} value={{store,version}}>{children}</Context.Provider>;
}
export function InboxDraftActions({draft,disabled=false}){
  return <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
    <span className="text-slate-500" role="status">{draft.checking?'Checking saved drafts…':draft.status||'Drafts save automatically — you can leave and return anytime'}</span>
    {draft.hasDraft&&<button type="button" disabled={disabled} className="text-slate-500 disabled:opacity-40" onClick={draft.discard}>Discard draft</button>}
  </div>;
}
