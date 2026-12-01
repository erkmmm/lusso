import {customer,original,revision} from './quote-link-fixture';
const getData=(fn,args)=>{
 const sent=localStorage.getItem('fixture-link-published')==='1';
 const older=args.p_id===original.id&&args.p_token===original.publicToken;
 const newer=args.p_id===revision.id&&args.p_token===revision.publicToken;
 if(fn==='get_public_quote')return {data:older?{...original,superseded:sent}:newer?{...revision,status:sent?'Sent':'Draft'}:null};
 if(fn==='resolve_public_quote_link')return {data:older&&sent?{id:revision.id,token:revision.publicToken}:null};
 if(fn==='get_public_quote_customer')return {data:older||newer?customer:null};
 if(fn==='publish_quote_revision_to_link'){
   if(args.p_id!==revision.id||args.p_expected_updated_at!==revision.updatedAt)return {error:{message:'Wrong draft'}};
   localStorage.setItem('fixture-link-published','1');
   return {data:{id:revision.id,status:'Sent',sent_at:'2026-12-01T00:00:00Z',updated_at:'2026-12-01T00:00:00Z',customer_id:customer.id}};
 }
 return {data:{ok:true}};
};
export const supabase={
 rpc(name,args){const wait=Promise.resolve().then(()=>getData(name,args||{}));return Object.assign(wait,{abortSignal:()=>wait});},
 auth:{getSession:async()=>({data:{session:null}})}
};
