import CustomerEmailsEditor from '../CustomerEmailsEditor';
import {useEffect,useState} from 'react';
import {getCustomer,getJob,getJobsByCustomer,saveCustomer,saveJob} from '../../store/data';
import {syncNow} from '../../store/db';
import {useProjectNavigate} from '../../contexts/ProjectWorkspaceContext';
import {useAuth} from '../../contexts/AuthContext';
import {projectContactChanges,projectContactFields,projectContactSnapshot} from '../../lib/projectContact';

const input='w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm';

function readDraft(key) {
  try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; }
}

export default function ProjectCustomerPanel({customer,job}){
  const navigate=useProjectNavigate();
  const {user}=useAuth();
  const key=`lusso.project-contact:${user?.id}:${job.id}:${customer?.id}`;
  const [draft,setDraft]=useState(()=>{
    const base=projectContactSnapshot(customer,job);
    return readDraft(key) || {base,edits:base};
  });
  const [busy,setBusy]=useState(false);
  const [feedback,setFeedback]=useState(null);
  const {base,edits}=draft;
  const dirty=Object.keys(projectContactFields).some(field=>edits[field]!==base[field]);
  useEffect(()=>{
    try {
      if(dirty)sessionStorage.setItem(key,JSON.stringify(draft));
      else sessionStorage.removeItem(key);
    } catch { /* Browser storage can be unavailable. */ }
  },[dirty,draft,key]);

  function edit(patch) {
    setDraft(current=>({...current,edits:{...current.edits,...patch}}));
    setFeedback(null);
  }

  function resolveConflict(fields, keepEdits) {
    const current=projectContactSnapshot(getCustomer(customer.id),getJob(job.id));
    const values=Object.fromEntries(fields.map(field=>[field,current[field]]));
    setDraft(previous=>({base:{...previous.base,...values},edits:keepEdits?previous.edits:{...previous.edits,...values}}));
    setFeedback(null);
  }

  async function save(event) {
    event.preventDefault();
    if(!dirty || busy)return;
    setBusy(true);
    setFeedback(null);
    try {
      const latestCustomer=getCustomer(customer.id);
      const latestJob=getJob(job.id);
      if(!latestCustomer || !latestJob)throw new Error('Refresh this project before saving your changes.');
      const changes=projectContactChanges(base,edits,projectContactSnapshot(latestCustomer,latestJob));
      if(changes.conflicts.length){
        setFeedback({error:true,conflicts:changes.conflicts,message:`These fields changed while you were editing: ${changes.conflicts.map(field=>projectContactFields[field]).join(', ')}.`});
        return;
      }
      const entries=[];
      if(Object.keys(changes.customer).length) {
        saveCustomer({...latestCustomer,...changes.customer});
        entries.push({table:'customers',record:getCustomer(customer.id)});
      }
      if(Object.keys(changes.job).length) {
        saveJob({...latestJob,...changes.job});
        entries.push({table:'jobs',record:getJob(job.id)});
      }
      const result=await syncNow(entries,{sequential:true});
      if(result.errors.length)throw new Error('Changes are on this device. Retry Save details to sync them.');
      const saved=projectContactSnapshot(getCustomer(customer.id),getJob(job.id));
      setDraft({base:saved,edits:saved});
      setFeedback({message:'Details saved.'});
    } catch(error) {
      setFeedback({error:true,message:error.message});
    } finally {
      setBusy(false);
    }
  }

  if(!customer)return <p>Customer not found.</p>;
  return <div className="space-y-5">
    <form onSubmit={save} className="space-y-3">
      <fieldset disabled={busy} className="space-y-3">
        {['name','phone','address','siteAddress'].map(field=><label key={field} className="block space-y-1">
          <span className="text-xs font-medium text-slate-600">{projectContactFields[field]}</span>
          <input className={input} value={edits[field]} onChange={event=>edit({[field]:event.target.value})}/>
        </label>)}
        <CustomerEmailsEditor value={edits} onChange={edit}/>
        <button type="button" onClick={()=>edit({siteAddress:edits.address})} className="text-xs text-amber-700 underline">Use billing address for installation</button>
      </fieldset>
      <p className="text-xs text-slate-500">Contact details belong to the customer. The installation address belongs to this project. Sent and accepted quotes keep their saved address.</p>
      <div className="sticky bottom-0 space-y-2 border-y border-slate-100 bg-white py-3">
        {feedback && <p role={feedback.error?'alert':'status'} className={`text-sm ${feedback.error?'text-red-700':'text-slate-600'}`}>{feedback.message}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={!dirty || busy} className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">
            {busy?'Saving…':'Save details'}
          </button>
          {feedback?.conflicts ? <>
            <button type="button" onClick={()=>resolveConflict(feedback.conflicts,false)} className="text-sm text-amber-800 underline">Use current values</button>
            <button type="button" onClick={()=>resolveConflict(feedback.conflicts,true)} className="text-sm text-amber-800 underline">Keep my edits</button>
          </> : dirty && !busy && <span role="status" className="text-sm text-slate-600">Unsaved changes</span>}
        </div>
      </div>
    </form>
    <div className="border-t pt-4">
      <h3 className="mb-2 text-sm font-semibold">This customer’s projects</h3>
      {getJobsByCustomer(customer.id).filter(project=>!project.deletedAt).map(project=>{
        const label=<>
          <span className="text-sm font-medium">{project.jobNumber} · {project.title || 'Window treatments'}</span>
          <span className="block text-xs text-slate-500">{project.siteAddress || customer.address} · {project.status}</span>
        </>;
        const row='mb-2 block w-full rounded-lg border border-slate-200 p-3 text-left';
        return project.id===job.id
          ? <div key={project.id} className={row} aria-current="page">{label}<span className="mt-1 block text-xs text-slate-500">Current project</span></div>
          : <button type="button" key={project.id} onClick={()=>navigate(`/jobs/${project.id}`)} className={row}>{label}</button>;
      })}
    </div>
  </div>;
}
