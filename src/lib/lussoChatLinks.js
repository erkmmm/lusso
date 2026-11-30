const simple = new Set(['/today','/inbox','/calendar','/activity','/jobs','/customers','/priced-items','/product-docs','/purchase-orders']);
const selectors = new Set(['section','panel','mode','noteView','delivery','quote','sheet','order','view']);
export function lussoChatPath(value) {
 if(typeof value!=='string' || !/^\/[a-z]/.test(value) || /[\\\s<>#]/.test(value))return null;
 try{
  const u=new URL(value,'https://app.lusso.com.au');
  if(u.origin!=='https://app.lusso.com.au')return null;
  if(simple.has(u.pathname))return u.search?null:u.pathname;
  if(!/^\/(?:jobs|customers|quotes|measure-sheets)\/[0-9a-z][0-9a-z-]{0,79}$/i.test(u.pathname))return null;
  for(const [k,v] of u.searchParams)if(!selectors.has(k) || !/^[a-z0-9-]{1,80}$/i.test(v))return null;
  return u.pathname+u.search;
 }catch{return null;}
}
export function splitLussoChatLinks(message) {
 return String(message).split(/(\[[^\]\n]{1,180}\]\([^\s)\n]{1,380}\))/g).filter(Boolean).map(part=>{
  const m=part.match(/^\[([^\]\n]+)\]\(([^\s)]+)\)$/);
  return m?{text:m[1],path:lussoChatPath(m[2])}:{text:part,path:null};
 });
}
