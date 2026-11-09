const now = new Date().toISOString();
export const useWebLeads=()=>({loading:false,leads:[...Array(16)].map((_,i)=>({id:`local-lead-${i}`,created_at:now,status:i<4?'converted':'new',source:i<8?'google':i<12?'direct':'bing',page_url:'https://example.invalid/curtains',meta:{}}))});
