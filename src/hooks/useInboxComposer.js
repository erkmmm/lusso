import {useEffect,useRef,useState} from 'react';
import {useInboxDrafts} from '../contexts/inboxDraftContext';
import {draftConversation,inboxDraftKey,sentDraftUnchanged,restoreInboxDraftForm} from '../lib/inboxDrafts';
export function useInboxComposer(conv,initial){
  const {store,version}=useInboxDrafts();const key=inboxDraftKey(conv);
  const [form,setForm]=useState(()=>restoreInboxDraftForm(initial,store.get(key)?.payload?.form,conv));
  const current=useRef(form),touched=useRef(false),hadDraft=useRef(!!store.get(key));const initialJson=JSON.stringify(initial);
  useEffect(()=>{
    const saved=store.get(key);
    if(hadDraft.current && !saved)touched.current=false;
    hadDraft.current=!!saved;
    if(touched.current)return;
    const restored=saved?.payload?.form;
    const next=restoreInboxDraftForm(JSON.parse(initialJson),restored,conv);current.current=next;setForm(next);
  },[key,store,version,initialJson,conv]);
  function patch(changes){
    if(!store.ready()&&!store.get(key))return;
    touched.current=true;const next={...current.current,...changes};current.current=next;setForm(next);
    const meaningful=next.body?.trim() || (next.subject?.trim() && next.subject.trim()!==initial.subject?.trim());
    if(meaningful)store.save(key,{form:next,context:draftConversation(conv)});
    else if(store.get(key)){hadDraft.current=false;store.remove(key);}
  }
  function discard(){touched.current=true;hadDraft.current=false;current.current={...initial};setForm(current.current);store.remove(key);}
  return {form,patch,discard,checking:!store.ready()&&!store.get(key),status:store.status(key),hasDraft:!!store.get(key),save:()=>{patch({});return store.flush();},
    capture:()=>({form:JSON.stringify(current.current),editId:store.get(key)?.edit_id}),clearSent:snapshot=>{if(!sentDraftUnchanged(snapshot,current.current,store.get(key)))return false;discard();return true;}};
}
