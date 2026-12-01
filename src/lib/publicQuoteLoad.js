import {v4 as uuidv4} from 'uuid';
// Quote link diagnostics contain categories, never URLs, tokens, error messages,
// referrers, customer details or browser fingerprints.
export const QUOTE_LOAD_TIMEOUT_MS = 15000;
export function quoteLoadFailure(error, status, online = true) {
  if (!online) return 'offline';
  if (error?.name === 'AbortError' || status === 408 || status === 504) return 'timeout';
  return 'request_failed';
}
export async function loadPublicQuote(client, id, token, {signal, timeoutMs=QUOTE_LOAD_TIMEOUT_MS, followRevisions=true}={}) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort',abort,{once:true});
  if(signal?.aborted)controller.abort();
  let timer;
  try {
    const request = client.rpc('get_public_quote',{p_id:id,p_token:token}).abortSignal(controller.signal);
    const timeout = new Promise(resolve => { timer=setTimeout(()=>{controller.abort();resolve({error:{name:'AbortError'},status:408});},timeoutMs); });
    const result=await Promise.race([request,timeout]);
    if(!result.error && followRevisions && result.data?.superseded && result.data.status!=='Accepted'){
      const link=await Promise.race([client.rpc('resolve_public_quote_link',{p_id:id,p_token:token}).abortSignal(controller.signal),timeout]);
      if(!link.error && link.data?.id!==id && /^[A-Za-z0-9_-]{1,128}$/.test(link.data?.id||'')
         && /^[A-Za-z0-9_-]{1,200}$/.test(link.data?.token||'')){
        return {kind:'redirect',path:`/quotes/${encodeURIComponent(link.data.id)}/preview?t=${encodeURIComponent(link.data.token)}`};
      }
    }
    if (result.error) return {kind:quoteLoadFailure(result.error,result.status,globalThis.navigator?.onLine !== false),status:result.status,code:result.error.code};
    return result.data ? {kind:'loaded',quote:result.data} : {kind:'invalid_link'};
  } catch(error) {
    return {kind:quoteLoadFailure(error,0,globalThis.navigator?.onLine !== false)};
  } finally { clearTimeout(timer);signal?.removeEventListener('abort',abort); }
}
export function diagnosticContext(nav=globalThis.navigator, width=globalThis.innerWidth) {
  const ua=nav?.userAgent || '';
  return {
    online:nav?.onLine !== false,
    browser:/Edg\//.test(ua)?'Edge':/Chrome|CriOS/.test(ua)?'Chrome':/Firefox|FxiOS/.test(ua)?'Firefox':/Safari/.test(ua)?'Safari':'Other',
    device:width<600?'phone':width<1100?'tablet':'desktop',
  };
}
function sessionStore(){try{return globalThis.sessionStorage;}catch{return null;}}
export function createQuoteDiagnostics(client, {storage=sessionStore(), build='unknown'}={}) {
  const key='lusso_quote_link_diagnostics_v1';
  let memory=[]; let storageFailed=false; let sending=false; let pending=null;
  function read(){if(!storage || storageFailed)return memory;try{const value=JSON.parse(storage?.getItem(key)||'[]');return Array.isArray(value)?value.slice(-20):memory;}catch{return memory;}}
  function write(value){memory=value;try{storage?.setItem(key,JSON.stringify(value));}catch{storageFailed=true;/* blocked or full storage still works in memory */}}
  async function flush(id,token) {
    if(!client || globalThis.navigator?.onLine===false)return;
    if(sending){pending={id,token};return;}
    sending=true;
    try {
      for(const event of read()) {
        let timer;
        try {
          const result=await Promise.race([
            client.rpc('record_quote_link_diagnostic',{p_event:event,p_token:event.quoteId===id?token:''}),
            new Promise(resolve=>{timer=setTimeout(()=>resolve({error:true}),5000);}),
          ]);
          if(result?.error)break;
          write(read().filter(e=>e.eventId!==event.eventId));
        }catch{break;}finally{clearTimeout(timer);}
      }
    } finally {
      sending=false;
      if(pending){const next=pending;pending=null;void flush(next.id,next.token);}
    }
  }
  function record({quoteId,supportId,kind,attempt=1,status=0,code=''}) {
    const event={eventId:uuidv4(),quoteId:String(quoteId||'').slice(0,100),supportId,kind,attempt,
      status:Number(status)||0,code:/^[A-Z0-9_]{1,24}$/.test(code)?code:'',build:String(build).slice(0,40),
      occurredAt:new Date().toISOString(),...diagnosticContext()};
    write([...read(),event].slice(-20));
    return event;
  }
  return {record,flush};
}
