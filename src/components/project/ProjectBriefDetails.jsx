import {useState} from 'react';
import {getJob,saveJob} from '../../store/data';
import {useActiveSalespeople} from '../../hooks/useActiveSalespeople';
import {toast} from '../ToastContainer';

const dates={measureDate:'Measure date',quoteDueDate:'Quote due',installDate:'Install date'};
const site={accessInstructions:'Access instructions',parkingNotes:'Parking',siteConditionNotes:'Site conditions'};
const input='block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm';

export default function ProjectBriefDetails({job}){
  const {salespeople}=useActiveSalespeople();
  const [changes,setChanges]=useState({});
  const [baseline,setBaseline]=useState(()=>job);
  const staff=changes.assignedStaff ?? job.assignedStaff ?? '';
  function change(field,value){
    setChanges(prev=>{
      const next={...prev};
      if(value===(job[field] || ''))delete next[field];
      else next[field]=value;
      return next;
    });
  }
  function submit(event){
    event.preventDefault();
    const latest=getJob(job.id);
    if(!latest || latest.deletedAt){toast('This project is no longer available.','error');return;}
    if(Object.keys(changes).some(key=>(baseline[key] || '')!==(latest[key] || ''))){toast('A project detail changed. Reopen this panel before saving.','error');return;}
    const saved={...latest,...changes};
    saveJob(saved);setBaseline(saved);setChanges({});toast('Project details saved.');
  }
  return <div className="space-y-5">
    <form onSubmit={submit} className="space-y-3">
      <label className="block space-y-1"><span className="text-xs font-medium">Assigned staff</span>
        <select className={input} value={staff} onChange={e=>change('assignedStaff',e.target.value)}>
          <option value="">Unassigned</option>
          {staff && !salespeople.some(p=>(p.fullName || p.displayName)===staff) && <option value={staff}>{staff}</option>}
          {salespeople.map(s=><option key={s.id} value={s.fullName || s.displayName}>{s.fullName || s.displayName}</option>)}
        </select>
      </label>
      {Object.entries(dates).map(([field,label])=><label className="block space-y-1" key={field}><span className="text-xs font-medium">{label}</span>
        <input type="date" className={input} value={String(changes[field] ?? job[field] ?? '').slice(0,10)} onChange={e=>change(field,e.target.value)}/>
      </label>)}
      <div className="record-command-actions"><button type="submit" disabled={!Object.keys(changes).length} className="editor-tool-button editor-tool-primary">Save details</button></div>
    </form>
    {Object.entries(site).some(([field])=>job[field]) && <section>
      <h3 className="text-sm font-semibold">Site information</h3>
      <dl className="space-y-2 mt-2">{Object.entries(site).filter(([field])=>job[field]).map(([field,label])=>
        <div key={field}><dt className="text-xs text-slate-500">{label}</dt><dd className="text-sm whitespace-pre-wrap">{job[field]}</dd></div>)}</dl>
    </section>}
  </div>;
}
