import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { hasStaffAccess } from '../_shared/staffAccess.ts'
import { readXeroInvoices } from '../_shared/xeroAccounts.js'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: {...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store'},
})

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', {headers: cors})
  if (req.method !== 'GET') return json({error: 'Method not allowed'}, 405)
  const auth = req.headers.get('Authorization')
  if (!auth) return json({error: 'Sign in required'}, 401)
  try {
    const caller = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: {headers: {Authorization: auth}},
    })
    const {data: {user}, error: authError} = await caller.auth.getUser()
    if (authError || !user) return json({error: 'Sign in required'}, 401)
    if (!await hasStaffAccess(caller, true)) return json({error: 'Active account manager access required'}, 403)
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const {data: connection, error} = await admin.from('xero_integrations')
      .select('id,tenant_id,organisation_name,access_token,refresh_token,token_expires_at')
      .eq('status', 'active').maybeSingle()
    if (error) return json({error: 'Could not check the Xero connection'}, 503)
    if (!connection) return json({connected: false, invoices: [], complete: false, recentErrors: []})

    let token = connection.access_token
    if (new Date(connection.token_expires_at).getTime() - Date.now() < 60000) {
      const credentials = btoa(`${Deno.env.get('XERO_CLIENT_ID')}:${Deno.env.get('XERO_CLIENT_SECRET')}`)
      const response = await fetch('https://identity.xero.com/connect/token', {
        method: 'POST', headers: {Authorization: `Basic ${credentials}`, 'Content-Type': 'application/x-www-form-urlencoded'},
        body: new URLSearchParams({grant_type: 'refresh_token', refresh_token: connection.refresh_token}),
        signal: AbortSignal.timeout(15000),
      })
      if (!response.ok) return json({error: 'Xero access needs attention in Settings → Integrations.'}, 502)
      const refreshed = await response.json()
      if (!refreshed.access_token || !refreshed.expires_in) return json({error: 'Xero could not renew the connection.'}, 502)
      token = refreshed.access_token
      // Sibling organisations share consent tokens. Do not change their active status.
      const {error: saveError} = await admin.from('xero_integrations').update({
        access_token: token, refresh_token: refreshed.refresh_token || connection.refresh_token,
        token_expires_at: new Date(Date.now() + refreshed.expires_in * 1000).toISOString(),
        updated_at: new Date().toISOString(),
      }).eq('refresh_token', connection.refresh_token)
      if (saveError) return json({error: 'Could not save the renewed Xero connection. Please try again.'}, 503)
    }
    const today = new Date()
    const financialYear = today.getUTCFullYear() - (today.getUTCMonth() < 6 ? 1 : 0)
    const since = new Date(Date.UTC(financialYear - 1, 6, 1)).toISOString().slice(0, 10)
    const result = await readXeroInvoices({headers: {
      Authorization: `Bearer ${token}`, 'Xero-tenant-id': connection.tenant_id, Accept: 'application/json',
    }, since})
    const {data: errors, error: logError} = await admin.from('xero_sync_logs')
      .select('id,entity_id,action,error_message,created_at')
      .eq('status', 'error').is('dismissed_at', null).order('created_at', {ascending: false}).limit(50)
    return json({connected: true, organisation: connection.organisation_name, tenantId: connection.tenant_id,
      fetchedAt: new Date().toISOString(), since, ...result, recentErrors: errors || [], errorsComplete: !logError && (errors?.length || 0) < 50})
  } catch {
    return json({error: 'Accounts could not be loaded. Check Xero access in Settings → Integrations, then try again.'}, 502)
  }
})
