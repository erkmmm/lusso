export const sendInboxOnEnter=(event,channel)=>['sms','text'].includes(channel) && event.key==='Enter' && !event.shiftKey && !event.isComposing && !event.nativeEvent?.isComposing;
import {v4 as uuidv4} from 'uuid';
const stores=new Map();
export function getInboxDraftStore(options){
  if(!options.ownerId)return createInboxDraftStore(options);
  if(!stores.has(options.ownerId))stores.set(options.ownerId,createInboxDraftStore(options));
  return stores.get(options.ownerId);
}
export function restoreInboxDraftForm(initial,saved,context={}){
  const form={...initial,...saved};
  if(saved && !Object.hasOwn(saved,'recipient')){
    const channel=form.channel==='text'?'sms':form.channel;
    form.recipient=channel===form.target?.channel?form.target.to:channel==='sms'?(context.customerPhone||context.enquiry?.phone||''):(context.customerEmail||context.enquiry?.email||'');
  }
  if(saved && initial.focusId && initial.target?.messageId===initial.focusId && saved.target?.messageId!==initial.focusId){
    for(const key of ['target','channel','recipient','subject','focusId'])form[key]=initial[key];
  }
  return form;
}
export const sentDraftUnchanged=(snapshot,form,row)=>snapshot.form===JSON.stringify(form) && snapshot.editId===row?.edit_id;
export const inboxDraftKey=conv=>conv.customerId?`customer:${conv.customerId}`:conv.isWebLead?`lead:${conv.enquiry.id}`:`thread:${conv.key}`;
export function draftConversation(conv){
  const result={};for(const key of ['key','customerId','customerName','customerPhone','customerEmail','jobId','isWebLead','enquiry','firstEnquiry','enquiries'])if(conv[key]!=null)result[key]=conv[key];
  // Enquiries are retained as navigation context; message history is always read
  // from communications and never copied into the draft.
  if(result.enquiries)result.enquiries=result.enquiries.slice(-20);
  return result;
}
export function restoreDraftConversation(row){return {...row.payload.context,messages:[],channels:[row.payload.form.channel==='text'?'sms':row.payload.form.channel],last:{channel:row.payload.form.channel==='text'?'sms':row.payload.form.channel,body:row.payload.form.body},lastAt:row.localAt||row.updated_at,unread:0};}
function browserStorage(){try{return globalThis.localStorage;}catch{return null;}}
export function createInboxDraftStore({ownerId,client,storage=browserStorage(),delay=650}){
  const key=`lusso_inbox_drafts_v1:${ownerId}`;let rows={};let version=0;let saving=false;let timer;let disposed=false;let storageOk=!!storage;let error=false;let ready=!client||!ownerId;
  const listeners=new Set();
  try{const stored=JSON.parse(storage?.getItem(key)||'{}');if(stored&&typeof stored==='object'&&!Array.isArray(stored))rows=stored;}catch{storageOk=false;}
  const emit=()=>{version++;listeners.forEach(fn=>fn());};
  function persist(){try{if(!storage)throw Error('Unavailable');storage.setItem(key,JSON.stringify(rows));storageOk=true;}catch{storageOk=false;}emit();}
  function schedule(){clearTimeout(timer);if(!disposed)timer=setTimeout(()=>{void flush();},delay);}
  function save(threadKey,payload,deleted=false){
    if(!ownerId)return;
    rows={...rows,[threadKey]:{owner_id:ownerId,thread_key:threadKey,payload:deleted?null:payload,deleted,edit_id:uuidv4(),localAt:new Date().toISOString(),pending:true}};
    persist();schedule();return rows[threadKey];
  }
  async function bounded(query){
    const controller=new AbortController();let timeout;
    try{return await Promise.race([typeof query.abortSignal==='function'?query.abortSignal(controller.signal):query,new Promise(resolve=>{timeout=setTimeout(()=>{controller.abort();resolve({error:true});},15000);})]);}finally{clearTimeout(timeout);}
  }
  async function flush(){
    clearTimeout(timer);if(saving || !client || !ownerId || globalThis.navigator?.onLine===false)return;
    saving=true;error=false;emit();
    try{
      for(;;){
        const row=Object.values(rows).find(r=>r.pending);if(!row)break;
        const record={owner_id:ownerId,thread_key:row.thread_key,payload:row.payload,deleted:row.deleted,edit_id:row.edit_id};
        const {data,error:err}=await bounded(client.from('inbox_drafts').upsert(record,{onConflict:'owner_id,thread_key'}).select().single());
        if(err || !data)throw Error('Draft sync failed');
        // A response for an earlier keystroke must never mark newer edits saved.
        if(rows[row.thread_key]?.edit_id===row.edit_id)rows={...rows,[row.thread_key]:{...data,pending:false,localAt:row.localAt}};
        persist();
      }
    }catch{error=true;}finally{saving=false;emit();}
  }
  async function refresh(){
    if(!client || !ownerId || globalThis.navigator?.onLine===false){ready=true;emit();return;}
    try{
      const remote=[];
      for(let offset=0;;offset+=200){const {data,error:err}=await bounded(client.from('inbox_drafts').select('*').eq('owner_id',ownerId).order('thread_key').range(offset,offset+199));if(err)throw err;remote.push(...(data||[]));if((data||[]).length<200)break;}
      for(const row of remote){const local=rows[row.thread_key];if(!local?.pending && (!local?.updated_at || Date.parse(row.updated_at)>=Date.parse(local.updated_at)))rows={...rows,[row.thread_key]:{...row,pending:false}};}
      error=false;persist();await flush();
    }catch{error=true;}finally{ready=true;emit();}
  }
  return {subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},snapshot:()=>version,
    get:k=>rows[k]?.deleted?null:rows[k],list:()=>Object.values(rows).filter(r=>!r.deleted&&r.payload).sort((a,b)=>Date.parse(b.localAt||b.updated_at)-Date.parse(a.localAt||a.updated_at)),
    save,remove:k=>save(k,null,true),flush,refresh,ready:()=>ready,warning:()=>error?'Cloud drafts could not be synced. Showing drafts saved on this device.':'',
    status:k=>{const row=rows[k];if(!row||row.deleted)return '';return row.pending?(!storageOk?'Draft not saved — retry saving':error?'Saved on this device · sync needed':'Saved on this device · syncing…'):'Draft saved';},
    dispose:()=>{disposed=true;clearTimeout(timer);},
  };
}
