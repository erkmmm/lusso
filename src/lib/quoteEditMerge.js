// Compare editable content independently of tracking, delivery and database timestamps.
export const QUOTE_EDIT_FIELDS = ['title','customerId','jobId','measureSheetId','siteAddress','introMessage','termsAndConditions','internalNotes','salesperson','expiryDate','followUpDate','depositType','depositValue','includesGST','gstRate','lineItems','selectedLineItemIds','textItems','documents','contentOrder','planSnapshot','showSizesToClient','discountType','discountValue','discountLabel','motorisationApproval'];
export const copyQuote = value => value == null ? value : JSON.parse(JSON.stringify(value));
const normal = value => value == null ? null : Array.isArray(value) ? value.map(normal) : typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().filter(key=>value[key]!==undefined).map(key=>[key,normal(value[key])])) : value;
export const sameQuoteContent = (a,b) => JSON.stringify(normal(a)) === JSON.stringify(normal(b));
export const quoteEditSnapshot = quote => quote == null ? null : copyQuote(Object.fromEntries(QUOTE_EDIT_FIELDS.filter(key=>Object.hasOwn(quote,key)).map(key=>[key,quote[key]])));
const UNKNOWN = Symbol('unknown');
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const keyed = value => Array.isArray(value) && value.every(row=>object(row) && row.id) && new Set(value.map(row=>row.id)).size===value.length;
const labels = {lineItems:'Quote items',textItems:'Text',documents:'Attachments',contentOrder:'Item order',unitCostPrice:'Material cost',labourCost:'Labour cost',marginPercent:'Margin',manualSellPrice:'Price',quantity:'Quantity',description:'Description',customName:'Item name',title:'Quote title',siteAddress:'Site address',introMessage:'Introduction',termsAndConditions:'Terms',selectedLineItemIds:'Customer selections',order:'Order'};
export function mergeQuoteEdits(base,mine,current,preference) {
  const conflicts=[];
  function merge(before,local,saved,path) {
    if(sameQuoteContent(local,saved))return copyQuote(local);
    if(before!==UNKNOWN && sameQuoteContent(local,before))return copyQuote(saved);
    if(before!==UNKNOWN && sameQuoteContent(saved,before))return copyQuote(local);
    if(object(local) && object(saved) && (before===UNKNOWN || object(before))) {
      const result={};
      for(const key of new Set([...Object.keys(local),...Object.keys(saved),...Object.keys(before===UNKNOWN?{}:before)])) {
        const value=merge(before===UNKNOWN?UNKNOWN:before[key],local[key],saved[key],[...path,key]);
        if(value!==undefined)result[key]=value;
      }
      return result;
    }
    if(keyed(local) && keyed(saved) && (before===UNKNOWN || keyed(before))) {
      const localMap=new Map(local.map(row=>[row.id,row])),savedMap=new Map(saved.map(row=>[row.id,row]));
      const beforeMap=new Map((before===UNKNOWN?[]:before).map(row=>[row.id,row]));
      const order=merge(before===UNKNOWN?UNKNOWN:before.map(row=>row.id),local.map(row=>row.id),saved.map(row=>row.id),[...path,'order']);
      const merged=new Map();
      for(const id of new Set([...localMap.keys(),...savedMap.keys(),...beforeMap.keys()])) {
        const value=merge(before===UNKNOWN?UNKNOWN:beforeMap.get(id),localMap.get(id),savedMap.get(id),[...path,id]);
        if(value!==undefined)merged.set(id,value);
      }
      return [...new Set([...order,...savedMap.keys(),...localMap.keys()])].filter(id=>merged.has(id)).map(id=>merged.get(id));
    }
    conflicts.push({path,mine:copyQuote(local),saved:copyQuote(saved)});
    return copyQuote(preference==='saved'?saved:local);
  }
  const quote={...copyQuote(current)};
  for(const field of QUOTE_EDIT_FIELDS) {
    const value=merge(base==null?UNKNOWN:base[field],mine[field],current[field],[field]);
    if(value===undefined)delete quote[field];else quote[field]=value;
  }
  return {quote,conflicts};
}
export function quoteConflictLabel(conflict,mine,current) {
  const parts=conflict.path;
  const row=['lineItems','documents','textItems'].includes(parts[0]) && parts[1]!=='order' ? [...(mine[parts[0]] || []),...(current[parts[0]] || [])].find(row=>row.id===parts[1]) : null;
  return [labels[parts[0]] || parts[0],row?.location || row?.customName || row?.name,parts.length>1?(labels[parts.at(-1)] || (row && parts.at(-1)===row.id?'Item':parts.at(-1).replace(/([A-Z])/g,' $1'))):null].filter(Boolean).join(' · ');
}
export function quoteConflictValue(value) {
  if(value==null || value==='')return 'Blank';
  if(Array.isArray(value))return `${value.length} items`;
  if(object(value))return value.location || value.customName || value.name || 'Item details';
  return String(value);
}
