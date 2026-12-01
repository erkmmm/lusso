import CalendarEventModal from '../components/CalendarEventModal';
import { splitWorkNotes } from '../lib/workNotes';
import '../styles/workspace-mail.css';
import '../styles/project-workspace.css';
import {projectStatusLabel,projectDisplayStatus,QUOTE_VIEWED_PROJECT_STATUS} from '../lib/projectLifecycle';
import DeliveryChecklist from '../components/project/DeliveryChecklist';
import {useCallback,useEffect,useMemo,useState} from 'react';
import {useNavigate,useParams,useSearchParams,Link} from 'react-router-dom';
import {X,User,StickyNote,MessageSquare,Files,Mic,Briefcase,ClipboardList,FileText,PackageCheck,ChevronRight,ChevronDown,CalendarPlus} from 'lucide-react';
import {useAuth} from '../contexts/AuthContext';
import {ProjectWorkspaceContext} from '../contexts/ProjectWorkspaceContext';
import {useDataRefresh} from '../hooks/useDataRefresh';
import {getJob,getCustomer,getMeasureSheetsByJob,getQuotesByJob,getTakeoffByJob,getPurchaseOrdersByJob,getNotes,JOB_STATUSES,updateJobStatus} from '../store/data';
import {projectNextAction,projectWorkspaceUrl,PROJECT_SECTIONS} from '../lib/projectWorkspace';
import {readQuoteSession} from '../lib/quoteSession';
import StatusBadge from '../components/StatusBadge';
import JobProfile from './JobProfile';
import ProjectBrief from '../components/project/ProjectBrief';
import ProjectBriefDetails from '../components/project/ProjectBriefDetails';
import PurchaseOrder from './PurchaseOrder';
import PurchaseOrderView from './PurchaseOrderView';
import ProjectMeasurements from '../components/project/ProjectMeasurements';
import ProjectQuotes from '../components/project/ProjectQuotes';
import ProjectCustomerPanel from '../components/project/ProjectCustomerPanel';
import ProjectDocuments from '../components/project/ProjectDocuments';
import KeepProjectPanel from '../components/project/KeepProjectPanel';
import ProjectScope from '../components/project/ProjectScope';

const sections=[['overview','Overview',Briefcase],['measurements','Measurements',ClipboardList],['quote','Quote',FileText],['delivery','Orders & installation',PackageCheck]];
const tools=[['customer','Customer',User],['notes','Notes',StickyNote],['comms','Messages',MessageSquare],['documents','Documents',Files],['consults','Consultations',Mic]];
function rememberedWorkspaceState(state) {
 const retained={...state,panel:''};
 for(const key of ['planReturnSection','planReturnView','opening','page','place','dimension','order','po','noteView'])delete retained[key];
 return retained;
}
function readState(key){try{return rememberedWorkspaceState(JSON.parse(localStorage.getItem(key)) || {});}catch{return {};}}
export default function ProjectWorkspace(){const {id}=useParams();return <ProjectWorkspaceForJob key={id} jobId={id}/>;}
function ProjectWorkspaceForJob({jobId}){
 useDataRefresh();const {user}=useAuth();const navigate=useNavigate();const [params]=useSearchParams();
 const job=getJob(jobId),customer=getCustomer(job?.customerId);
 const sheets=getMeasureSheetsByJob(jobId).filter(s=>!s.deletedAt),quotes=getQuotesByJob(jobId).filter(q=>!q.deletedAt);
 const cacheKey=`ui.project-workspace.v1:${user?.id}:${jobId}`;
 const [initial]=useState(()=>{const saved=readState(cacheKey);const request=readQuoteSession(localStorage,user?.id,jobId).currentRun;return {...saved,...(!Object.hasOwn(saved,'ai') && ['running','starting','needs_input'].includes(request?.status)?{ai:'1'}:{})};});
 const search=params.toString();
 const state=useMemo(()=>{const value={section:'overview',view:'cards',mode:'review',ai:'0',delivery:'orders',...initial,...Object.fromEntries(new URLSearchParams(search))};if(!PROJECT_SECTIONS.includes(value.section))value.section='overview';return value;},[initial,search]);
 const go=useCallback(patch=>navigate(projectWorkspaceUrl(jobId,{...state,...patch})),[navigate,jobId,state]);
 const [scheduleOpen,setScheduleOpen]=useState(false);
 const [attachmentFocus,setAttachmentFocus]=useState(null);
 const clearAttachmentFocus=useCallback(()=>setAttachmentFocus(null),[]);
 const openDraftAttachment=quoteId=>{
   setAttachmentFocus({quoteId});
   go({panel:'',section:'quote',mode:'edit',quote:quoteId});
 };
 const customerId=job?.customerId;
 const openPanel=useCallback(panel=>go({panel}),[go]);
 const context={jobId,customerId,params:{id:jobId,jobId},search,openPanel,state};
 useEffect(()=>{try{localStorage.setItem(cacheKey,JSON.stringify(rememberedWorkspaceState(state)));}catch{/* private mode */}},[cacheKey,state]);
 useEffect(()=>{if(!state.panel)return;const close=e=>{if(e.key==='Escape')go({panel:''});};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close);},[state.panel,go]);
 if(!job || job.deletedAt)return <div className="p-6">Project not found. <Link to="/jobs" className="underline">Back to Projects</Link></div>;
 const shownStatus=projectDisplayStatus(job,quotes);
 const next=projectNextAction(job,sheets,quotes),openTasks=splitWorkNotes(getNotes({jobId,customerId}),jobId).open,notes=openTasks.length;
 const plan=getTakeoffByJob(jobId),orders=getPurchaseOrdersByJob(jobId);
 const openingPhotos=sheets.map(sheet=>({sheet,count:sheet.lineItems?.reduce((sum,line)=>sum+(line.photoPaths?.length || 0),0) || 0})).filter(entry=>entry.count);
 const reviewingNextQuote = state.section === 'quote' &&
   next.section === 'quote' && next.quoteId && state.quote === next.quoteId && !next.ai;
 const openNext=()=>go({section:next.section,...(next.section==='measurements'?{view:'cards'}:{}),...(next.sheetId?{sheet:next.sheetId}:{}),...(next.quoteId?{quote:next.quoteId,mode:'review'}:{}),...(next.ai?{ai:'1'}:{})});
 return <ProjectWorkspaceContext.Provider value={context}><div className="project-workspace mail-workspace">
  <header className="project-workspace-header mail-workspace-header">
   <div className="project-command-top">
    <div className="project-identity">
     <div className="project-breadcrumb"><Link to="/jobs">Projects</Link><ChevronRight size={12} aria-hidden="true"/><span>{job.jobNumber}</span></div>
     <div className="mail-header-title">
      <span className="mail-title-icon" aria-hidden="true"><Briefcase size={16}/></span>
      <h1>{customer?.name || 'Project'}</h1><StatusBadge status={shownStatus}/>
     </div>
     <p className="project-site">{job.siteAddress || customer?.address || 'Address needed'}{job.assignedStaff?` · ${job.assignedStaff}`:''}</p>
    </div>
    <div className="project-command-actions">
     <button type="button" onClick={()=>setScheduleOpen(true)} className="mail-header-button"><CalendarPlus size={15} aria-hidden="true"/>Schedule</button>
     <details className="project-status-menu mail-filter-anchor">
      <summary className="mail-header-button">Actions <ChevronDown size={13} aria-hidden="true"/></summary>
      <div className="mail-filter-popover">
       <label className="workspace-filter-field p-2">Project status
        <select value={shownStatus} onChange={e=>{updateJobStatus(jobId,e.target.value,'Staff');e.target.closest('details').open=false;}}>{shownStatus===QUOTE_VIEWED_PROJECT_STATUS && <option disabled value={shownStatus}>Quote viewed (automatic)</option>}{JOB_STATUSES.map(status=><option key={status} value={status}>{projectStatusLabel(status)}</option>)}</select>
       </label>
      </div>
     </details>
     {state.section!=='overview' && !reviewingNextQuote && <button type="button" onClick={openNext} className="mail-header-button project-next-action"><span>{next.label}</span><ChevronRight size={14} aria-hidden="true"/></button>}
    </div>
   </div>
   <nav aria-label="Project sections" className="project-section-tabs">
    {sections.map(([key,label,Icon])=><button key={key} type="button" aria-label={label} aria-current={state.section===key?'page':undefined} onClick={()=>go({section:key})}><Icon size={16} aria-hidden="true"/><span className="project-label-short">{key==='measurements'?'Measure':key==='delivery'?'Orders':label}</span><span className="project-label-full">{label}</span></button>)}
   </nav>
  </header>
  <div className="project-shared-tools" role="group" aria-label="Project tools">
   {tools.map(([key,label,Icon])=><button key={key} type="button" aria-label={key==='notes' && notes>0?`Notes, ${notes} open to-dos`:label} aria-expanded={state.panel===key} onClick={()=>go({panel:state.panel===key?'':key,noteView:''})}><Icon size={16} aria-hidden="true"/><span className="project-label-short">{key==='consults'?'Consults':key==='documents'?'Docs':label}</span><span className="project-label-full">{label}</span>{key==='notes' && notes>0 && <span className="project-tool-count" aria-hidden="true">{notes>99?'99+':notes}</span>}</button>)}
  </div>
  <div className="project-reading-pane">
  <KeepProjectPanel section="overview" active={state.section==='overview'}><ProjectBrief job={job} quotes={quotes} sheets={sheets} orders={orders} tasks={openTasks} go={go} active={state.section==='overview'}/></KeepProjectPanel>
  <KeepProjectPanel section="measurements" active={state.section==='measurements'}><ProjectMeasurements job={job} sheets={sheets} state={state} go={go}/></KeepProjectPanel>
  <KeepProjectPanel section="quote" active={state.section==='quote'}><ProjectQuotes job={job} quotes={quotes} state={state} go={go} attachmentFocus={attachmentFocus} onAttachmentFocused={clearAttachmentFocus}/></KeepProjectPanel>
  <KeepProjectPanel section="delivery" active={state.section==='delivery'}><div className="project-embedded space-y-4"><DeliveryChecklist job={job} quotes={quotes} sheets={sheets} orders={orders} activeView={state.delivery} go={go}/>{state.order==='new' && state.sheet?<ProjectScope params={{id:state.sheet}}><PurchaseOrder key={`${state.sheet}:${state.po || 'new'}`}/></ProjectScope>:state.order?<ProjectScope params={{id:state.order}}><PurchaseOrderView active={state.section==='delivery'}/></ProjectScope>:<JobProfile embedded tab={state.delivery==='install'?'install':'orders'} onTabChange={tab=>go({section:tab==='measures'?'measurements':'delivery',delivery:tab==='install'?'install':'orders'})}/>}</div></KeepProjectPanel>
  </div>
  {state.panel && <div className="fixed inset-0 z-[80] bg-slate-900/30" onClick={()=>go({panel:''})}><aside role="dialog" aria-modal="true" aria-label={(state.panel==='details'?'Project details':tools.find(t=>t[0]===state.panel)?.[1]) || 'Project details'} onClick={e=>e.stopPropagation()} className="absolute right-0 top-0 bottom-0 w-full max-w-xl bg-white shadow-xl overflow-y-auto project-tool-drawer">{state.panel==='documents'?<ProjectDocuments jobId={jobId} quotes={quotes} selectedQuoteId={state.quote} plan={plan} openingPhotos={openingPhotos}
    onClose={()=>go({panel:''})}
    onAttach={openDraftAttachment}
    onOpenPlan={()=>go({panel:'',section:'measurements',view:'plan',planReturnSection:'measurements',planReturnView:state.view==='table'?'table':'cards',page:'',opening:''})}
    onOpenPhotos={sheet=>go({panel:'',section:'measurements',view:'cards',sheet})}/>:<><div className="project-drawer-header mail-workspace-header"><h2>{(state.panel==='details'?'Project details':tools.find(t=>t[0]===state.panel)?.[1])}</h2><button type="button" className="mail-header-button" aria-label="Close project panel" onClick={()=>go({panel:''})}><X size={17} aria-hidden="true"/></button></div><div className="project-drawer-body">{state.panel==='customer'?<ProjectCustomerPanel customer={customer} job={job}/>:state.panel==='details'?<ProjectBriefDetails job={job}/>:<JobProfile key={state.panel} embedded tab={state.panel} onTabChange={tab=>go({panel:tab})}/>}</div></>}</aside></div>}
  {scheduleOpen && <CalendarEventModal initialType="check_measure" initialJobId={jobId} initialCustomerId={customerId}
    onClose={()=>setScheduleOpen(false)}/>}
 </div></ProjectWorkspaceContext.Provider>;
}
