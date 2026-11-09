/** Use the verified sender, never a client-supplied salesperson or email. */
export async function saveQuoteSenderContact(context, caller, quoteId) {
  const email = String(caller?.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Your account needs a valid email before sending a quote.');
  const url = context.env.SUPABASE_URL || context.env.VITE_SUPABASE_URL;
  const key = context.env.SUPABASE_ANON_KEY || context.env.VITE_SUPABASE_ANON_KEY;
  const response = await fetch(`${url}/rest/v1/quotes?id=eq.${encodeURIComponent(quoteId)}&select=id`, {
    method: 'PATCH',
    headers: {Authorization: context.request.headers.get('Authorization'), apikey:key, 'Content-Type':'application/json', Prefer:'return=representation'},
    body: JSON.stringify({contact_email:email}),
  });
  if (!response.ok) throw new Error('Could not save your contact email on the quote. Nothing was sent. Please try again.');
  const rows = await response.json();
  if (!Array.isArray(rows) || rows.length !== 1 || rows[0].id !== quoteId) throw new Error('Could not confirm the saved quote. Nothing was sent.');
  return email;
}
