import {useCallback,useEffect,useMemo,useState} from 'react';
import {supabase} from '../lib/supabase';
import {buildMessageFollowups,fetchFollowupRows} from '../lib/messageFollowups';
import {getCustomers,getJobs,getQuotes} from '../store/data';
import {reportingQuotes} from '../lib/quoteVersions';
export function useTodayMessageFollowups(ownerId,tick) {
  const [state,setState]=useState({ownerId:null,rows:[],error:false,loading:true});
  const refresh=useCallback(async()=>{
    if(!supabase||!ownerId)return;
    try {const rows=await fetchFollowupRows(supabase);setState({ownerId,rows,error:false,loading:false});}
    catch {setState({ownerId,rows:[],error:true,loading:false});}
  },[ownerId]);
  useEffect(()=>{
    let active=true;
    const load=async()=>{
      if(!supabase||!ownerId)return;
      try {const rows=await fetchFollowupRows(supabase);if(active)setState({ownerId,rows,error:false,loading:false});}
      catch {if(active)setState({ownerId,rows:[],error:true,loading:false});}
    };
    void load();const timer=setInterval(()=>{if(!document.hidden)void load();},60000);
    const visible=()=>{if(!document.hidden)void load();};document.addEventListener('visibilitychange',visible);
    return()=>{active=false;clearInterval(timer);document.removeEventListener('visibilitychange',visible);};
  },[ownerId,tick]);
  const items=useMemo(()=>{
    if(state.ownerId!==ownerId||state.error)return [];
    let overrides={};try{overrides=JSON.parse(localStorage.getItem('lusso:followups:'+ownerId)||'{}')||{};}catch{/* no legacy overrides */}
    return buildMessageFollowups({rows:state.rows,customers:getCustomers(),jobs:getJobs(),quotes:reportingQuotes(getQuotes()),overrides});
  // Shared data and the polling response both invalidate message eligibility.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[state,ownerId,tick]);
  return {items,loading:state.ownerId!==ownerId||state.loading,error:state.ownerId===ownerId&&state.error,refresh};
}
