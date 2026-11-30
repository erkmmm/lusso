import {supabase} from './supabase';

export async function askLusso({jobId,sheetId,message,history}) {
  if (!supabase) throw new Error('AI chat is unavailable offline. The draft tools are still available.');
  const {data} = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new Error('Sign in to Lusso to use AI chat.');
  const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/lusso-gpt`, {
    method:'POST', headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},
    body:JSON.stringify({jobId,sheetId,message,history}),
  });
  const result = await response.json();
  if(!response.ok || !result.reply) throw new Error(result.error || 'AI chat is unavailable. You can still use the draft tools.');
  return result;
}
