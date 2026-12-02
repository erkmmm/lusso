import {useCallback,useEffect,useState} from 'react';
import {supabase} from '../lib/supabase';
import {loadLeadSourceRows} from '../lib/leadSourceReportData';
export function useLeadSourceReport(){
  const [state,setState]=useState({loading:true,error:null,leads:[],messages:[]});const [reload,setReload]=useState(0);
  const refresh=useCallback(()=>setReload(n=>n+1),[]);
  useEffect(()=>{let active=true;setState(s=>({...s,loading:true,error:null}));loadLeadSourceRows(supabase).then(data=>{if(active)setState({...data,loading:false,error:null});}).catch(()=>{if(active)setState(s=>({...s,loading:false,error:'Lead sources could not be loaded. Please try again.'}));});return()=>{active=false;};},[reload]);
  return {...state,refresh};
}
