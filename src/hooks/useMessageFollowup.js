import {useDataRefresh} from './useDataRefresh';
import {useEffect,useMemo,useRef,useState} from 'react';
import {buildMessageFollowups,fetchFollowupRows,followupDraft} from '../lib/messageFollowups';
import {getCustomers,getJobs,getQuotes,publicQuoteUrl} from '../store/data';
import {reportingQuotes} from '../lib/quoteVersions';
import {supabase} from '../lib/supabase';
import {useProfile} from '../contexts/UserProfileContext';

const candidates=rows=>buildMessageFollowups({rows,customers:getCustomers(),jobs:getJobs(),quotes:reportingQuotes(getQuotes())});
export function useMessageFollowup({messages,requested,focusId,draft,name,textChannel='sms'}) {
  const {displayName=''}=useProfile()||{};
  const [checking,setChecking]=useState(false),[notice,setNotice]=useState('');
  const attempted=useRef(''),active=useRef(true),visibleFocus=useRef(focusId);
  useEffect(()=>{visibleFocus.current=focusId;},[focusId]);
  useEffect(()=>{active.current=true;return ()=>{active.current=false;};},[]);
  const dataTick=useDataRefresh();
  // Typing changes the draft, not the conversation or its follow-up eligibility.
  // In particular, do not decompress all stored quote line items per character.
  // Shared data changes must invalidate the eligibility computed from stored records.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const local=useMemo(()=>candidates(messages).find(x=>x.kind==='waiting'),[messages,dataTick]);
  const anchor=focusId && messages.find(x=>x.id===focusId);
  const marker=draft.form.followupAnchor;
  async function latest(row) {
    const result=candidates(await fetchFollowupRows(supabase,row)).find(x=>x.id===row.id);
    if(!result)throw Error('This conversation no longer needs that follow-up. Check the latest thread before replying.');
    return result;
  }
  async function prepare(row) {
    if(!supabase || !row || checking || draft.checking)return;
    if(draft.form.body?.trim()){setNotice('Your existing draft is unchanged.');return;}
    const initial=draft.capture(), startedOn=visibleFocus.current;
    setChecking(true);setNotice('');
    try{
      const item=await latest(row);
      if(!active.current || startedOn!==visibleFocus.current || draft.capture().form!==initial.form)return;
      const raw=item.row.direction==='inbound'?item.row.from_address:item.row.to_address;
      const to=String(raw||'').match(/<([^<>]+)>/)?.[1] || String(raw||'').trim();
      const channel=item.channel==='email'?'email':'sms';
      if(!to)throw Error('No reply address is available.');
      const subject=item.row.subject ? (/^re:/i.test(item.row.subject)?item.row.subject:'Re: '+item.row.subject) : 'Your enquiry with Lusso';
      const quoteUrl=item.quote?.publicToken?publicQuoteUrl(item.quote,{origin:window.location.origin}):'';
      draft.patch({body:followupDraft({...item,name:item.name==='Customer'?name||'Customer':item.name},(displayName||'').trim().split(/\s+/)[0],quoteUrl),
        channel:channel==='sms'?textChannel:'email',recipient:to,subject,
        target:{channel,to,subject,messageId:item.id},focusId:item.id,followupAnchor:{id:item.id,created_at:item.at},needs:''});
    }catch(e){if(active.current)setNotice(e.message||'Could not check the conversation.');}
    finally{if(active.current)setChecking(false);}
  }
  useEffect(()=>{
    if(!requested||!anchor||draft.checking||attempted.current===anchor.id)return;
    attempted.current=anchor.id;void prepare(anchor);
  },[requested,anchor?.id,draft.checking]); // eslint-disable-line react-hooks/exhaustive-deps
  return {notice,checking,marker,canPrepare:!marker&&!draft.form.body?.trim()&&!!local,
    prepare:()=>prepare(local?.row), verify:()=>marker?latest(marker):Promise.resolve()};
}

