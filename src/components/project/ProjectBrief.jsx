import {ArrowRight,TriangleAlert,Clock3,ChevronRight,ClipboardList,FileText,MessageSquare,PackageCheck,CalendarDays,CheckCircle2} from 'lucide-react';
import {Link} from 'react-router-dom';
import {projectBrief} from '../../lib/projectBrief';
import ProjectAccounts from './ProjectAccounts';
import {getActivityByJob,getCalendarEventsByJob,getInstallRequestsByJob,orderGate} from '../../store/data';
import {useLatestProjectReply} from '../../hooks/useLatestProjectReply';
import '../../styles/editor-tools.css';
import '../../styles/quote-actions.css';
import '../../styles/project-brief.css';

const dateLabel=new Intl.DateTimeFormat('en-AU',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit',timeZone:'Australia/Brisbane'});
const icons={quote:FileText,message:MessageSquare,order:PackageCheck,install:CalendarDays};

export default function ProjectBrief({job,quotes,sheets,orders,tasks,go,active}){
  const reply=useLatestProjectReply(job.id,active);
  if(!active)return null;
  const {next,attention,recent}=projectBrief({job,quotes,sheets,orders,tasks,
    messages:reply?[reply]:[],activity:getActivityByJob(job.id),events:getCalendarEventsByJob(job.id),
    requests:getInstallRequestsByJob(job.id),orderCheck:(lines,sheet)=>orderGate(lines,sheet).pending});
  return <div className="project-brief">
    <section className="brief-next" aria-labelledby="project-brief-next">
      <div className="brief-next-main">
        <span className="brief-next-icon" aria-hidden="true">{next.target?<ArrowRight size={19}/>:<CheckCircle2 size={19}/>}</span>
        <div className="min-w-0">
          <p className="brief-kicker">{next.target?'Next up':'Job brief'}</p>
          <h2 id="project-brief-next">{next.label}</h2>
          {next.detail && <p className="brief-secondary">{next.detail}</p>}
        </div>
      </div>
      {next.target && <div className="record-command-actions"><button type="button" aria-label={next.label} className="editor-tool-button editor-tool-primary" onClick={()=>go(next.target)}>Open <ArrowRight size={15} aria-hidden="true"/></button></div>}
    </section>
    {!!attention.length && <section className="brief-section" aria-labelledby="project-brief-attention">
      <h2 id="project-brief-attention"><TriangleAlert size={17} aria-hidden="true"/> Needs attention</h2>
      <ul className="lusso-row-stack">
        {attention.map(a=><li key={a.label}><button type="button" className="lusso-row-hit brief-row" onClick={()=>go(a.target)}>
          <span className="brief-row-text"><span className="lusso-row-primary block">{a.label}</span>{a.detail && <span className="brief-secondary brief-row-detail">{a.detail}</span>}</span><ChevronRight size={15} aria-hidden="true"/>
        </button></li>)}
      </ul>
    </section>}
    <ProjectAccounts job={job} quotes={quotes} orders={orders}/>
    {!!recent.length && <section className="brief-section" aria-labelledby="project-brief-activity">
      <h2 id="project-brief-activity"><Clock3 size={17} aria-hidden="true"/> Recent activity</h2>
      <ol className="lusso-row-stack">
        {recent.map(e=>{
          const Icon=icons[e.kind] || Clock3;
          const content=<><span className="lusso-row-icon"><Icon size={15} aria-hidden="true"/></span><span className="brief-row-text">
            <span className="lusso-row-primary block">{e.label}</span>{e.detail && <span className="brief-secondary brief-row-detail">{e.detail}</span>}
          </span><time className="brief-time" dateTime={e.time}>{dateLabel.format(new Date(e.time))}</time><ChevronRight size={15} aria-hidden="true"/></>;
          return <li key={e.id}>{e.href?<Link to={e.href} className="lusso-row-hit brief-row">{content}</Link>:
            <button type="button" className="lusso-row-hit brief-row" onClick={()=>go(e.target)}>{content}</button>}</li>;
        })}
      </ol>
    </section>}
    <button type="button" className="brief-details" onClick={()=>go({panel:'details'})}><ClipboardList size={15} aria-hidden="true"/> Project details <ChevronRight size={14} aria-hidden="true"/></button>
  </div>;
}
