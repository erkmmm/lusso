import {useEffect,useState} from 'react';
import {supabase} from '../lib/supabase';

export function useLatestProjectReply(jobId,active){
  const [reply,setReply]=useState(null);
  useEffect(()=>{
    if(!active || !jobId || !supabase)return;
    let cancelled=false,busy=false;
    const refresh=async()=>{
      if(cancelled || busy || document.visibilityState==='hidden')return;
      busy=true;
      try{
        const {data,error}=await supabase.from('communications')
          .select('id,job_id,customer_id,channel,direction,subject,body,created_at')
          .eq('job_id',jobId).eq('direction','inbound').in('channel',['sms','mms','email'])
          .order('created_at',{ascending:false}).limit(1);
        if(!cancelled && !error)setReply(data?.[0] || null);
      }catch{/* Keep the last verified reply if the connection drops. */}
      finally{busy=false;}
    };
    void refresh();
    const timer=window.setInterval(refresh,30000);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{
      cancelled=true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange',refresh);
    };
  },[jobId,active]);
  return reply?.job_id===jobId?reply:null;
}
