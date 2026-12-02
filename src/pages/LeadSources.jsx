import {useState} from 'react';
import {useNavigate,useSearchParams} from 'react-router-dom';
import {BarChart3,RefreshCw,ArrowRight,ChevronDown} from 'lucide-react';
import {DashboardHeader,DashboardViews} from '../components/WorkspaceDashboard';
import Card from '../components/Card';
import {useLeadSourceReport} from '../hooks/useLeadSourceReport';
import {useDataRefresh} from '../hooks/useDataRefresh';
import {useProfile} from '../contexts/UserProfileContext';
import {getCustomersFiltered,getJobsFiltered,getQuotesFiltered,quoteValue} from '../store/data';
import {buildLeadSourceValue} from '../lib/leadSourceValue';
import '../styles/lead-sources.css';
const periods=[['30','30 days'],['90','90 days'],['365','12 months'],['all','All time']];
const money=n=>new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD',maximumFractionDigits:0}).format(n);
export function LeadSourceContent({report,period,setPeriod,view,setView,loading,error,refresh,onLead,onProject}){
  const [selected,setSelected]=useState(null);
  const [sort,setSort]=useState('acceptedValue');
  const rows=[...report[view]].sort((a,b)=>b[sort]-a[sort]||b.count-a.count||a.label.localeCompare(b.label));const selectedRow=rows.find(r=>r.key===selected);
  const details=report.leads.filter(l=>!selectedRow || (view==='sources'?l.origin.sourceLabel:view==='entryPages'?(l.origin.firstTouchKnown?l.origin.entryPath:'__unknown__'):l.origin.submitPath||'__unknown__')===selectedRow.key);
  return <div className="workspace-dashboard lead-source-page max-w-7xl">
    <DashboardHeader title="Lead Sources" icon={BarChart3} subtitle="Website enquiries and the project value matched to them" actions={<button type="button" className="mail-header-button" onClick={refresh} disabled={loading} aria-label="Refresh lead sources"><RefreshCw size={16}/></button>}>
      <div className="mt-3 flex flex-wrap items-center gap-2"><label className="sr-only" htmlFor="lead-period">Enquiry period</label><select id="lead-period" className="mail-header-button" value={period} onChange={e=>{setSelected(null);setPeriod(e.target.value);}}>{periods.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select><span className="text-xs">Based on enquiry date · values include GST</span></div>
    </DashboardHeader>
    <div className="workspace-dashboard-body space-y-4" aria-busy={loading}>
      {error?<Card className="p-5"><p role="alert">{error}</p><button type="button" className="workspace-text-link mt-3" onClick={refresh}>Try again</button></Card>:loading?<p role="status" className="p-5">Loading lead sources…</p>:<>
      <div className="workspace-kpi-list" style={{'--kpi-columns':3}}>{[['Website enquiries',report.total],['Quoted value',money(report.quotedValue)],['Accepted value',money(report.acceptedValue)]].map(([label,value])=><Card key={label} className="p-4"><p className="text-xs text-slate-500">{label}</p><p className="text-2xl font-semibold tabular-nums mt-1">{value}</p></Card>)}</div>
      <p className="text-xs text-slate-500">{report.matched} of {report.total} enquiries matched to projects · {report.won} led to accepted work. Added as a customer does not mean a sale.</p>
      <Card className="overflow-hidden"><div className="p-4 border-b border-slate-100 flex flex-wrap justify-between items-center gap-3"><DashboardViews label="Lead source breakdown" views={[["sources","Sources"],["entryPages","Landing pages"],["formPages","Enquiry pages"]]} value={view} onChange={v=>{setSelected(null);setView(v);}}/><label className="text-xs text-slate-500 flex items-center gap-2">Sort by<select className="workspace-dashboard-control p-2" value={sort} onChange={e=>setSort(e.target.value)}><option value="acceptedValue">Accepted value</option><option value="quotedValue">Quoted value</option><option value="count">Enquiries</option></select></label></div>
      <div className="lead-source-head"><span>{view==='sources'?'Source':'Website page'}</span><span>Enquiries</span><span>Quoted value</span><span>Accepted value</span><span>Accepted / enquiries</span></div>
      {rows.length?rows.map(r=><button type="button" className="lead-source-row" key={r.key} aria-pressed={selected===r.key} onClick={()=>setSelected(selected===r.key?null:r.key)}><span className="font-medium min-w-0 break-words">{r.label}<span className="block text-xs font-normal text-slate-500">{r.matched} matched to projects</span></span><span data-label="Enquiries">{r.count}</span><span data-label="Quoted value">{money(r.quotedValue)}</span><span data-label="Accepted value">{money(r.acceptedValue)}</span><span data-label="Accepted / enquiries">{r.won} / {r.count} · {Math.round(r.won/r.count*100)}% <ChevronDown className="inline" size={12}/></span></button>):<p className="p-6 text-sm text-slate-500">No website enquiries in this period.</p>}
      </Card>
      <details className="text-xs text-slate-500"><summary className="cursor-pointer">How these values are matched</summary><p className="mt-2">Quoted value includes sent and accepted quotes, counting each quote family once. Accepted value uses saved customer selections; it is not money collected. Values are current outcomes of enquiries received in the selected period, so quotes may be sent or accepted later.</p><p className="mt-2">A project is matched through an enquiry’s message link, or the same contact with one unambiguous project created after their enquiry. Multiple possible customers or projects are left unmatched. Lost projects, draft-only quotes and test quotes are excluded. Customer lifetime spending is not credited to a source.</p></details>
      {selectedRow && <Card className="p-4"><div className="flex justify-between gap-3 mb-3"><h2 className="font-semibold">{selectedRow?.label || 'Enquiries'}</h2>{selectedRow&&<button type="button" className="workspace-text-link text-xs" onClick={()=>setSelected(null)}>Clear selection</button>}</div>
      {details.map(l=><div key={l.id} className="lead-source-detail"><button type="button" onClick={()=>onLead(l.id)} className="workspace-text-link text-left">{l.name||'Website enquiry'} <ArrowRight size={12} className="inline"/><span className="block text-xs text-slate-500">{new Date(l.created_at).toLocaleDateString('en-AU',{timeZone:'Australia/Brisbane'})} · {l.projects.length?'Project matched':'No unambiguous project match'}</span></button><div>{l.projects.map(j=><button type="button" key={j.id} className="block workspace-text-link text-xs" onClick={()=>onProject(j.id)}>{j.jobNumber||'View project'} · {j.match}</button>)}</div><span className="text-sm tabular-nums">{money(l.acceptedValue)} accepted</span></div>)}
      </Card>}
      </>}
    </div>
  </div>;
}
export default function LeadSources(){
  const {isAM=false,displayName=''}=useProfile()||{};useDataRefresh();const data=useLeadSourceReport();const navigate=useNavigate();const [params,setParams]=useSearchParams();
  const period=periods.some(([id])=>id===params.get('period'))?params.get('period'):'90';const view=['sources','entryPages','formPages'].includes(params.get('by'))?params.get('by'):'sources';
  const [now,setNow]=useState(()=>Date.now());
  const report=buildLeadSourceValue({...data,customers:getCustomersFiltered(isAM,displayName),jobs:getJobsFiltered(isAM,displayName),quotes:getQuotesFiltered(isAM,displayName),since:period==='all'?0:now-Number(period)*86400000,until:now,quoteAmount:quoteValue});
  const set=(key,value)=>setParams(prev=>{const next=new URLSearchParams(prev);next.set(key,value);return next;},{replace:true});
  return <LeadSourceContent report={report} {...data} period={period} view={view} refresh={()=>{setNow(Date.now());data.refresh();}} setPeriod={v=>set('period',v)} setView={v=>set('by',v)} onLead={id=>navigate(`/inbox?lead=${encodeURIComponent(id)}`)} onProject={id=>navigate(`/jobs/${encodeURIComponent(id)}`)}/>;
}
