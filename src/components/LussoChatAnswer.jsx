import {useState} from 'react';
import {Link} from 'react-router-dom';
import {ArrowUpRight, Briefcase, Check, Copy, MessageSquare} from 'lucide-react';
import {getCustomer,getJob,getMeasureSheet,getQuote} from '../store/data';
import {chatBlocks,chatProjectReferences,projectCardActions} from '../lib/lussoChatFormat';

function Inline({tokens}){
 return tokens.map(({kind,text,children,path},i)=>{
  if(kind==='text')return <span key={i}>{text}</span>;
  if(kind==='code')return <code key={i}>{text}</code>;
  if(kind==='link')return <Link key={i} to={path}><Inline tokens={children}/></Link>;
  const Tag=kind;
  return <Tag key={i}><Inline tokens={children}/></Tag>;
 });
}

function AnswerBlock({block:b}){
 if(b.kind==='heading'){const Tag=b.level===1?'h2':b.level===2?'h3':'h4';return <Tag><Inline tokens={b.children}/></Tag>;}
 if(b.kind==='list'){const Tag=b.ordered?'ol':'ul';return <Tag start={b.start}>{b.items.map((tokens,i)=><li key={i}><Inline tokens={tokens}/></li>)}</Tag>;}
 if(b.kind==='code')return <pre tabIndex={0}><code>{b.text}</code></pre>;
 if(b.kind==='rule')return <hr/>;
 if(b.kind==='quote')return <blockquote><Inline tokens={b.children}/></blockquote>;
 if(b.kind==='table')return <div className="lusso-gpt-table" role="region" aria-label="Answer table" tabIndex={0}><table>
  <thead><tr>{b.headers.map((tokens,i)=><th key={i} scope="col"><Inline tokens={tokens}/></th>)}</tr></thead>
  <tbody>{b.rows.map((row,i)=><tr key={i}>{row.map((tokens,j)=><td key={j}><Inline tokens={tokens}/></td>)}</tr>)}</tbody>
 </table></div>;
 return <p><Inline tokens={b.children}/></p>;
}

export default function LussoChatAnswer({text,onJob,currentJobId,projectActionsDisabled}){
 const [copy,setCopy]=useState('');
 const blocks=chatBlocks(text);
 const projects=chatProjectReferences(blocks).flatMap(ref=>{
  const job=getJob(ref.id);
  return job&&!job.deletedAt?[{...ref,job}]:[];
 });
 async function copyAnswer(){
  try{await navigator.clipboard.writeText(text);setCopy('Copied');}
  catch{setCopy('Could not copy. You can select the answer and copy it.');}
 }
 return <div className="lusso-gpt-answer">
  <div className="lusso-gpt-prose">{blocks.map((block,i)=><AnswerBlock block={block} key={i}/>)}</div>
  {projects.length>0 && <ul className="lusso-gpt-results" aria-label="Referenced projects">
   {projects.map(({id,job,paths})=>{
    const customer=getCustomer(job.customerId);
    const title=job.title || customer?.name || 'Project';
    const secondary=[job.jobNumber,customer?.name!==title?customer?.name:null].filter(Boolean).join(' · ');
    return <li className="lusso-gpt-project" key={id}>
     <Link to={`/jobs/${id}`} className="lusso-gpt-project-main" aria-label={`Open project ${[job.jobNumber,title].filter(Boolean).join(' ')}`}>
      <span className="lusso-gpt-project-icon"><Briefcase size={18} aria-hidden="true"/></span>
      <span className="lusso-gpt-project-name"><strong>{title}</strong>{secondary&&<small>{secondary}</small>}</span>
      {job.status&&<span className="lusso-gpt-project-status">{job.status}</span>}
      <ArrowUpRight size={17} aria-hidden="true"/>
     </Link>
     <div className="lusso-gpt-project-actions">
      {projectCardActions(paths,id,{getQuote,getMeasureSheet}).map(action=><Link key={action.path} to={action.path}>{action.label}</Link>)}
      {currentJobId!==id && <button type="button" disabled={projectActionsDisabled} onClick={()=>onJob(id)} aria-label={`Ask about project ${[job.jobNumber,title].filter(Boolean).join(' ')}`}><MessageSquare size={14} aria-hidden="true"/> Ask about this project</button>}
     </div>
    </li>;
   })}
  </ul>}
  <div className="lusso-gpt-answer-actions">
   <button type="button" onClick={copyAnswer} className="lusso-gpt-copy" aria-label="Copy answer" title="Copy answer">{copy==='Copied'?<Check size={16} aria-hidden="true"/>:<Copy size={16} aria-hidden="true"/>}</button>
   <span role="status">{copy}</span>
  </div>
 </div>;
}
