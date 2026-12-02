export async function loadLeadSourceRows(client){
  if(!client)throw new Error('Connect to Lusso to load lead sources.');
  async function all(query){const rows=[];for(let from=0;;from+=400){const {data,error}=await query().range(from,from+399);if(error)throw error;rows.push(...(data||[]));if((data||[]).length<400)return rows;}}
  const [leads,messages]=await Promise.all([
    all(()=>client.from('web_enquiries').select('id,name,email,phone,created_at,status,source,page_url,meta').is('deleted_at',null).order('created_at').order('id')),
    all(()=>client.from('communications').select('id,enquiry_id,customer_id,job_id').not('enquiry_id','is',null).order('id')),
  ]);return {leads,messages};
}
