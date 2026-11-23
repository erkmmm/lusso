import {quoteSections} from './quoteSections.js';
// Headings belong to the first displayed item in a room, regardless of text,
// attachments or another room appearing between its items in the saved order.
export function withRoomHeadings(rows=[]){
 const seen=new Set();
 return rows.map(row=>{
  if(row.kind!=='price')return row;
  const key=String(row.room || '').trim().toLowerCase();
  const showRoomHeading=!seen.has(key);seen.add(key);
  return {...row,showRoomHeading};
 });
}
export function quoteContentRows(quote){
 const prices=quoteSections(quote.lineItems || []).flatMap(({room,entries})=>entries.flatMap(entry=>entry.blocks.map(block=>({kind:'price',key:`price:${block.items[0].id}`,room,roomEntries:entries,entry:{...entry,items:block.items,blocks:[block]}}))));
 const texts=(quote.textItems || []).map(item=>({kind:'text',key:`text:${item.id}`,item}));
 const docs=(quote.documents || []).map(item=>({kind:'document',key:`document:${item.id}`,item}));
 const legacy=[...texts,...prices,...docs],byKey=new Map(legacy.map(row=>[row.key,row]));
 const order=Array.isArray(quote.contentOrder)?quote.contentOrder:[];
 const seen=new Set();return withRoomHeadings([...order,...legacy.map(row=>row.key)].flatMap(key=>{if(seen.has(key)||!byKey.has(key))return [];seen.add(key);return [byKey.get(key)];}));
}
export function reorderQuoteContent(quote,keys,draggedKey){
 const rows=quoteContentRows(quote),byKey=new Map(rows.map(row=>[row.key,row]));
 let order=[...new Set([...keys,...rows.map(row=>row.key)])].filter(key=>byKey.has(key));
 const dragged=byKey.get(draggedKey);
 const children=new Set();
 function collect(parent){for(const row of rows)if(row.item?.attachedToKey===parent&&!children.has(row.key)&&row.key!==draggedKey){children.add(row.key);collect(row.key);}}
 if(dragged && dragged.kind!=='document'){
  collect(draggedKey);const attached=order.filter(key=>children.has(key));order=order.filter(key=>!children.has(key));order.splice(order.indexOf(draggedKey)+1,0,...attached);
 }
 // Moving an attachment independently releases its link to its old parent.
 const documents=(quote.documents || []).map(doc=>`document:${doc.id}`===draggedKey?{...doc,attachedToKey:null}:doc);
 const rank=new Map(order.map((key,index)=>[key,index]));
 return {contentOrder:order,documents:[...documents].sort((a,b)=>rank.get(`document:${a.id}`)-rank.get(`document:${b.id}`)),textItems:[...(quote.textItems || [])].sort((a,b)=>rank.get(`text:${a.id}`)-rank.get(`text:${b.id}`))};
}
export function moveQuoteContent(quote,key,direction){
 const rows=quoteContentRows(quote),order=rows.map(row=>row.key),index=order.indexOf(key);
 const attached=new Set();function collect(parent){for(const row of rows)if(row.item?.attachedToKey===parent&&!attached.has(row.key)){attached.add(row.key);collect(row.key);}}collect(key);
 let target=index+direction;while(target>=0&&target<order.length&&attached.has(order[target]))target+=direction;
 if(index<0||target<0||target>=order.length)return {};
 order.splice(index,1);order.splice(target,0,key);return reorderQuoteContent(quote,order,key);
}
export function addQuoteAttachments(quote,documents,parentKey){
 const added=documents.map(doc=>({...doc,attachedToKey:parentKey || null}));
 const next={...quote,documents:[...(quote.documents || []),...added]};
 const order=quoteContentRows(quote).map(row=>row.key);
 let index=parentKey?order.indexOf(parentKey):order.length-1;
 if(index<0)index=order.length-1;
 while(index+1<order.length && quote.documents?.some(doc=>`document:${doc.id}`===order[index+1] && doc.attachedToKey===parentKey))index++;
 order.splice(index+1,0,...added.map(doc=>`document:${doc.id}`));
 return {...reorderQuoteContent(next,order),documents:added.length?order.filter(key=>key.startsWith('document:')).map(key=>next.documents.find(doc=>`document:${doc.id}`===key)).filter(Boolean):next.documents};
}
