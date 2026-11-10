import {sameQuoteVersion} from '../lib/quoteVersion';
import {copyQuote,quoteEditSnapshot,mergeQuoteEdits} from '../lib/quoteEditMerge';
import {useCallback,useEffect,useRef,useState} from 'react';
import {useAuth} from '../contexts/AuthContext';
import {useProjectWorkspace} from '../contexts/ProjectWorkspaceContext';
function read(key){try{return key?JSON.parse(localStorage.getItem(key)):null;}catch{return null;}}
export default function useWorkspaceQuoteForm(initialise,source){
 const workspace=useProjectWorkspace(),{user}=useAuth();
 const key=workspace && user?`ui.project-quote-edit.v1:${user.id}:${workspace.jobId}:${source?.id || 'new'}`:null;
 const [cached]=useState(()=>read(key));
 const valid=Boolean(cached?.form && workspace && cached.form.jobId===workspace.jobId && (!source || cached.form.id===source.id));
 const stale=valid && !sameQuoteVersion(cached.sourceVersion,source?.updatedAt || null);
 const [conflict,setConflict]=useState(Boolean(stale));
 const [details,setDetails]=useState(null);
 const baseline=useRef(valid?cached.sourceVersion:source?.updatedAt || null);
 const baselineContent=useRef(valid && cached.sourceSnapshot ? cached.sourceSnapshot : stale ? null : quoteEditSnapshot(source));
 // Retain the user's typed form even if a newer timestamp arrived during reload.
 const [form,setForm]=useState(()=>valid?cached.form:initialise());
 useEffect(()=>{
  if(!key || !form || (source && source.id!==form.id))return;
  try{localStorage.setItem(key,JSON.stringify({sourceVersion:baseline.current,sourceSnapshot:baselineContent.current,form}));}catch{/* browser storage unavailable */}
 },[key,form,source]);
 const markSaved=useCallback(quote=>{
  baseline.current=quote?.updatedAt || null;baselineContent.current=quoteEditSnapshot(quote);
  setConflict(false);setDetails(null);
  try{if(key)localStorage.removeItem(key);}catch{/* private mode */}
 },[key]);
 const prepareSave=(current,edited=form)=>{
  const result=mergeQuoteEdits(baselineContent.current,edited,current);
  if(result.conflicts.length){
   setConflict(true);setDetails({current:copyQuote(current),mine:copyQuote(edited),base:copyQuote(baselineContent.current),conflicts:result.conflicts});
   throw new Error('Some saved fields differ from your edits. Review the changes above; your typed copy is kept on this device.');
  }
  return result.quote;
 };
 const checkFresh=current=>prepareSave(current);
 const resolveConflict=preference=>{
  if(!details)return null;
  const result=mergeQuoteEdits(details.base,details.mine,details.current,preference);
  baseline.current=details.current.updatedAt || null;baselineContent.current=quoteEditSnapshot(details.current);
  setConflict(false);setDetails(null);setForm(result.quote);return result.quote;
 };
 const discard=()=>{baseline.current=source?.updatedAt || null;baselineContent.current=quoteEditSnapshot(source);setForm(copyQuote(source));setConflict(false);setDetails(null);try{if(key)localStorage.removeItem(key);}catch{/* private mode */}};
 const download=()=>{
  const preserved=form || cached?.form;if(!preserved)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(preserved,null,2)],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download=`unsaved-${preserved.quoteNumber || 'quote'}.json`;link.click();URL.revokeObjectURL(url);
 };
 return [form,setForm,{conflict,details,resolveConflict,discard,download,markSaved,checkFresh,prepareSave}];
}
