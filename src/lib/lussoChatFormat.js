import {lussoChatPath} from './lussoChatLinks.js';

// Small, intentional Markdown subset. The UI renders tokens as React children,
// never as HTML. Code is opaque and only allowlisted staff links are actionable.
const inlinePattern=/(\\[\\*`_~[\]])|(`[^`\n]+`)|(\[[^\]\n]{1,180}\]\([^\s)\n]{1,380}\))|(\*\*\*[^\n]+?\*\*\*|\*\*[^\n]+?\*\*|__[^\n]+?__|~~[^\n]+?~~|\*[^*\s][^*\n]*?\*|(?<!\w)_[^_\s][^_\n]*?_(?!\w))/g;
export function chatInline(value,depth=0){
 const text=String(value);
 if(depth>5)return [{kind:'text',text}];
 const parts=[];let cursor=0;
 for(const match of text.matchAll(inlinePattern)){
  if(match.index>cursor)parts.push({kind:'text',text:text.slice(cursor,match.index)});
  const [raw,escaped,code,link]=match;
  if(escaped)parts.push({kind:'text',text:raw.slice(1)});
  else if(code)parts.push({kind:'code',text:raw.slice(1,-1)});
  else if(link){
   const split=raw.lastIndexOf('](');
   const path=lussoChatPath(raw.slice(split+2,-1));
   parts.push({kind:path?'link':'span',path,children:chatInline(raw.slice(1,split),depth+1)});
  }else{
   const size=raw.startsWith('***')?3:/^(\*\*|__|~~)/.test(raw)?2:1;
   let children=chatInline(raw.slice(size,-size),depth+1);
   if(size===3)children=[{kind:'em',children}];
   parts.push({kind:raw.startsWith('~~')?'del':size>=2?'strong':'em',children});
  }
  cursor=match.index+raw.length;
 }
 if(cursor<text.length)parts.push({kind:'text',text:text.slice(cursor)});
 return parts;
}
const heading=/^\s{0,3}(#{1,6})[ \t]+(.+)$/;
const list=/^\s{0,3}(?:(\d{1,6})[.)]|[-+*])[ \t]+(.+)$/;
const fence=/^\s{0,3}(`{3,}|~{3,})(.*)$/;
const quote=/^\s{0,3}>[ \t]?(.*)$/;
const rule=/^\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/;
const cells=line=>line.trim().replace(/^\||\|$/g,'').split(/(?<!\\)\|/).map(c=>c.trim().replace(/\\\|/g,'|'));
const table=(line,next)=>line.includes('|') && Boolean(next?.includes('|')) && cells(next).length===cells(line).length && cells(next).every(c=>/^:?-{3,}:?$/.test(c));
export function chatBlocks(value){
 const lines=String(value).replace(/\r\n?/g,'\n').split('\n');
 const blocks=[];
 for(let i=0;i<lines.length;){
  const line=lines[i++];
  if(!line.trim())continue;
  let m;
  if((m=line.match(fence))){
   const body=[];
   const closing=new RegExp('^\\s{0,3}'+m[1][0]+'{'+m[1].length+',}\\s*$');
   while(i<lines.length&&!closing.test(lines[i]))body.push(lines[i++]);
   if(i<lines.length)i++;
   blocks.push({kind:'code',text:body.join('\n')});continue;
  }
  if((m=line.match(heading))){blocks.push({kind:'heading',level:m[1].length,children:chatInline(m[2].replace(/\s+#+\s*$/,''))});continue;}
  if(rule.test(line)){blocks.push({kind:'rule'});continue;}
  if(table(line,lines[i])){
   const headers=cells(line),rows=[];
   i++;
   while(i<lines.length&&lines[i].includes('|')&&cells(lines[i]).length===headers.length)rows.push(cells(lines[i++]).map(c=>chatInline(c)));
   blocks.push({kind:'table',headers:headers.map(c=>chatInline(c)),rows});continue;
  }
  if((m=line.match(list))){
   const ordered=Boolean(m[1]),items=[chatInline(m[2])];
   let next;
   while((next=lines[i]?.match(list)) && Boolean(next[1])===ordered) {items.push(chatInline(next[2]));i++;}
   blocks.push({kind:'list',ordered,start:ordered?Number(m[1]):undefined,items});continue;
  }
  if((m=line.match(quote))){
   const parts=[m[1]];let next;
   while((next=lines[i]?.match(quote))){parts.push(next[1]);i++;}
   blocks.push({kind:'quote',children:chatInline(parts.join('\n'))});continue;
  }
  const parts=[line];
  while(i<lines.length && lines[i].trim() && ![heading,list,fence,quote,rule].some(re=>re.test(lines[i])) && !table(lines[i],lines[i+1]))parts.push(lines[i++]);
  blocks.push({kind:'paragraph',children:chatInline(parts.join('\n'))});
 }
 return blocks;
}

export function chatProjectReferences(blocks){
 const refs=new Map();
 const visit=tokens=>{
  for(const token of tokens){
   const job=token.kind==='link' && token.path.match(/^\/jobs\/([a-z0-9-]+)(?:\?|$)/i);
   if(job){
    if(!refs.has(job[1]))refs.set(job[1],new Set());
    refs.get(job[1]).add(token.path);
   }
   if(token.children)visit(token.children);
  }
 };
 for(const b of blocks){
  if(b.children)visit(b.children);
  for(const sequence of [...(b.items || []),...(b.headers || []),...(b.rows || []).flat()])visit(sequence);
 }
 return [...refs].map(([id,paths])=>({id,paths:[...paths]}));
}

export function projectCardActions(paths,id,{getQuote,getMeasureSheet}){
 const results=new Map();
 for(const path of paths){
  const safe=lussoChatPath(path);
  if(!safe)continue;
  const url=new URL(safe,'https://app.lusso.com.au');
  if(url.pathname!==`/jobs/${id}`)continue;
  const section=url.searchParams.get('section');
  const quoteId=url.searchParams.get('quote'),sheetId=url.searchParams.get('sheet');
  const panel=url.searchParams.get('panel');
  const generic=section==='quote'&&!quoteId?'View quotes'
   :panel==='messages'?'View messages'
   :panel==='notes'?(url.searchParams.get('noteView')==='todo'?'View to-dos':'View notes')
   :section==='delivery'?(url.searchParams.get('delivery')==='install'?'View installation':'View orders & installation')
   :panel==='documents'?'View documents':panel==='customer'?'View customer':panel==='consultations'?'View consultations':null;
  if(generic)results.set(safe,{path:safe,label:generic});
  if(section==='quote' && quoteId){
   const q=getQuote(quoteId);
   if(q?.jobId===id&&!q.deletedAt)results.set('quote-'+quoteId,{label:q.quoteNumber?`View ${q.quoteNumber}`:'View quote',path:`/jobs/${id}?section=quote&mode=review&quote=${quoteId}`});
  }
  if(section==='measurements'){
   const sheet=sheetId?getMeasureSheet(sheetId):null;
   if(!sheetId || sheet?.jobId===id&&!sheet.deletedAt)results.set('sheet-'+(sheetId||''),{label:sheet?.title?`Measure sheet: ${sheet.title}`:'View measurements',path:`/jobs/${id}?section=measurements${sheetId?'&sheet='+sheetId:''}`});
  }
 }
 return [...results.values()];
}

export function chatAnswerSections(blocks){
 const sections=[];
 let current={heading:null,blocks:[]};
 for(const block of blocks){
  if(block.kind==='heading'){
   if(current.heading||current.blocks.length)sections.push(current);
   current={heading:block,blocks:[]};
  }else current.blocks.push(block);
 }
 if(current.heading||current.blocks.length)sections.push(current);
 return sections;
}

// A Markdown result row starts with a linked record; the following copy is the
// reason it surfaced. Freeform sentences and mixed lists stay readable.
export function chatResultRow(tokens,isProject){
 const leading=tokens.findIndex(t=>t.kind!=='text'||t.text.trim());
 if(leading<0)return null;
 const first=tokens[leading];
 const link=first.kind==='link'?first:first.kind==='strong'&&first.children.length===1?first.children[0]:null;
 if(link?.kind!=='link'||!isProject(link.path))return null;
 const detail=tokens.slice(leading+1);
 if(detail.some(t=>t.kind==='link'||t.children?.some(c=>c.kind==='link')))return null;
 const separator=/^\s*[·–—:]\s*/;
 if(detail[0]?.kind==='text'&&separator.test(detail[0].text))detail[0]={...detail[0],text:detail[0].text.replace(separator,'')};
 else if(detail.length&&!(detail.length===1&&detail[0].kind==='text'&&/^\s*\.?\s*$/.test(detail[0].text)))return null;
 const text=parts=>parts.map(t=>t.text ?? text(t.children || [])).join('');
 return {path:link.path,label:text(link.children),detail:text(detail).trim().replace(/^\.$/,'')};
}
