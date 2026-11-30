import {useState} from 'react';
import {Link} from 'react-router-dom';
import {ArrowUpRight, Briefcase, CalendarDays, Check, Copy, Inbox, ListChecks, MessageSquare} from 'lucide-react';
import {getCustomer,getJob,getMeasureSheet,getQuote} from '../store/data';
import {chatAnswerSections,chatBlocks,chatProjectReferences,chatResultRow,projectCardActions} from '../lib/lussoChatFormat';

const QUEUE_ICONS={'/inbox':Inbox,'/calendar':CalendarDays,'/today':ListChecks};

function Inline({tokens,replaced}){
 return tokens.map(({kind,text,children,path},i)=>{
  if(kind==='text')return <span key={i}>{text}</span>;
  if(kind==='code')return <code key={i}>{text}</code>;
  if(kind==='link')return replaced?.(path)?<span key={i}><Inline tokens={children}/></span>:<Link key={i} to={path}><Inline tokens={children}/></Link>;
  const Tag=kind;
  return <Tag key={i}><Inline tokens={children} replaced={replaced}/></Tag>;
 });
}

function AnswerBlock({block:b,replaced}){
 if(b.kind==='heading'){const Tag=b.level===1?'h2':b.level===2?'h3':'h4';return <Tag><Inline tokens={b.children} replaced={replaced}/></Tag>;}
 if(b.kind==='list'){const Tag=b.ordered?'ol':'ul';return <Tag start={b.start}>{b.items.map((tokens,i)=><li key={i}><Inline tokens={tokens} replaced={replaced}/></li>)}</Tag>;}
 if(b.kind==='code')return <pre tabIndex={0}><code>{b.text}</code></pre>;
 if(b.kind==='rule')return <hr/>;
 if(b.kind==='quote')return <blockquote><Inline tokens={b.children} replaced={replaced}/></blockquote>;
 if(b.kind==='table')return <div className="lusso-gpt-table" role="region" aria-label="Answer table" tabIndex={0}><table>
  <thead><tr>{b.headers.map((tokens,i)=><th key={i} scope="col"><Inline tokens={tokens} replaced={replaced}/></th>)}</tr></thead>
  <tbody>{b.rows.map((row,i)=><tr key={i}>{row.map((tokens,j)=><td key={j}><Inline tokens={tokens} replaced={replaced}/></td>)}</tr>)}</tbody>
 </table></div>;
 return <p><Inline tokens={b.children} replaced={replaced}/></p>;
}

export default function LussoChatAnswer({text,onJob,currentJobId,projectActionsDisabled}){
 const [copy,setCopy]=useState('');
 const sections=chatAnswerSections(chatBlocks(text));
 async function copyAnswer(){
  try{await navigator.clipboard.writeText(text);setCopy('Copied');}
  catch{setCopy('Could not copy. You can select the answer and copy it.');}
 }
 return <div className="lusso-gpt-answer">
  {sections.map(({heading,blocks},i)=>{
   const projects=chatProjectReferences(heading?[heading,...blocks]:blocks).flatMap(ref=>{
    const job=getJob(ref.id);
    return job&&!job.deletedAt?[{...ref,job,details:[]}]:[];
   });
   const byPath=new Map(projects.flatMap(project=>project.paths.map(path=>[path,project])));
   const covered=new Set(projects.flatMap(({id,paths})=>paths.filter(path=>
    path===`/jobs/${id}`||projectCardActions([path],id,{getQuote,getMeasureSheet}).length)));
   const replaced=path=>covered.has(path);
   const queueCards=new Map();
   const resultRow=tokens=>{
    const row=chatResultRow(tokens,path=>replaced(path)||Object.hasOwn(QUEUE_ICONS,path));
    if(!row)return false;
    const project=byPath.get(row.path);
    if(!project){queueCards.set(JSON.stringify(row),row);return true;}
    if(!project.details.some(d=>d.path===row.path&&d.label===row.label&&d.detail===row.detail))project.details.push(row);
    return true;
   };
   const content=blocks.flatMap(block=>{
    if(block.kind==='paragraph'&&resultRow(block.children))return [];
    if(block.kind!=='list')return [block];
    const items=block.items.filter(tokens=>!resultRow(tokens));
    return items.length?[{...block,items}]:[];
   });
   return <div className="lusso-gpt-answer-section" key={i}>
    <div className="lusso-gpt-prose">
     {heading&&<AnswerBlock block={heading} replaced={replaced}/>}
     {content.map((block,j)=><AnswerBlock block={block} replaced={replaced} key={j}/>)}
    </div>
    {projects.length>0 && <ul className="lusso-gpt-results" aria-label="Referenced projects">
     {projects.map(({id,job,paths,details})=>{
      const customer=getCustomer(job.customerId);
      const title=job.title || customer?.name || 'Project';
      const secondary=[job.jobNumber,customer?.name!==title?customer?.name:null].filter(Boolean).join(' · ');
      const actions=projectCardActions(paths,id,{getQuote,getMeasureSheet});
      return <li className="lusso-gpt-project" key={id}>
       <Link to={`/jobs/${id}`} className="lusso-gpt-project-main" aria-label={`Open project ${[job.jobNumber,title].filter(Boolean).join(' ')}`}>
        <span className="lusso-gpt-project-icon"><Briefcase size={18} aria-hidden="true"/></span>
        <span className="lusso-gpt-project-name"><strong>{title}</strong>{secondary&&<small>{secondary}</small>}</span>
        {job.status&&<span className="lusso-gpt-project-status">{job.status}</span>}
        <ArrowUpRight size={17} aria-hidden="true"/>
       </Link>
       {details.some(row=>row.detail)&&<ul className="lusso-gpt-card-details">{details.filter(row=>row.detail).map(({label,detail},j)=><li key={j}>
        {label!==title&&!label.startsWith(job.jobNumber || title)&&<strong>{label}: </strong>}{detail}
       </li>)}</ul>}
       {(actions.length>0||currentJobId!==id)&&<div className="lusso-gpt-project-actions">
        {actions.map(action=><Link key={action.path} to={action.path}>{action.label}</Link>)}
        {currentJobId!==id && <button type="button" disabled={projectActionsDisabled} onClick={()=>onJob(id)} aria-label={`Ask about project ${[job.jobNumber,title].filter(Boolean).join(' ')}`}><MessageSquare size={14} aria-hidden="true"/> Ask about this project</button>}
       </div>}
      </li>;
     })}
    </ul>}
    {queueCards.size>0&&<ul className="lusso-gpt-results" aria-label="Queue results">
     {[...queueCards].map(([key,{path,label,detail}])=>{
      const Icon=QUEUE_ICONS[path];
      return <li className="lusso-gpt-project" key={key}><Link to={path} className="lusso-gpt-project-main lusso-gpt-queue-main" aria-label={label}>
       <span className="lusso-gpt-project-icon"><Icon size={18} aria-hidden="true"/></span>
       <span className="lusso-gpt-project-name"><strong>{label}</strong>{detail&&<small>{detail}</small>}</span>
       <ArrowUpRight size={17} aria-hidden="true"/>
      </Link></li>;
     })}
    </ul>}
   </div>;
  })}
  <div className="lusso-gpt-answer-actions">
   <button type="button" onClick={copyAnswer} className="lusso-gpt-copy" aria-label="Copy answer" title="Copy answer">{copy==='Copied'?<Check size={16} aria-hidden="true"/>:<Copy size={16} aria-hidden="true"/>}</button>
   <span role="status">{copy}</span>
  </div>
 </div>;
}
