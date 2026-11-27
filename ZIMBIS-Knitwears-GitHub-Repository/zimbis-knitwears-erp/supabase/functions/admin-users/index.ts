// ASG ERP — admin-users Edge Function
// Master Admin only. Actions:
//   invite: { full_name, email, access: [{module, level}], redirectTo }
// Uses the service role (server side only) to send a Supabase invite email.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const MODULES = ['crm', 'store', 'purchase', 'import', 'sales', 'hr', 'payroll', 'service', 'accounts', 'projects', 'reports', 'cms', 'assets']
const LEVELS = ['view', 'user', 'manager', 'admin']

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!serviceKey) return json({ error: 'Server key missing (SUPABASE_SERVICE_ROLE_KEY)' }, 500)
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  // Who is calling?
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
  const { data: who } = await admin.auth.getUser(token)
  if (!who?.user) return json({ error: 'Please log in again' }, 401)
  const { data: me } = await admin.from('profiles').select('is_master, active').eq('id', who.user.id).single()
  if (!me?.is_master || !me.active) return json({ error: 'Only a Master Admin can do this' }, 403)

  let body: any
  try { body = await req.json() } catch { return json({ error: 'Bad request' }, 400) }

  if (body.action === 'invite') {
    const email = String(body.email || '').trim().toLowerCase()
    const full_name = String(body.full_name || '').trim()
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'Please enter a valid email' }, 400)
    if (full_name.length < 2) return json({ error: 'Please enter the full name' }, 400)

    const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
      data: { full_name },
      redirectTo: typeof body.redirectTo === 'string' ? body.redirectTo : undefined,
    })
    if (error) {
      const m = /already been registered|already exists/i.test(error.message) ? 'A user with this email already exists' : error.message
      return json({ error: m }, 400)
    }
    const id = data.user.id
    const now = new Date().toISOString()

    // Invited by the Master Admin = approved straight away
    await admin.from('profiles').update({ status: 'approved', approved_by: who.user.id, approved_at: now, full_name }).eq('id', id)
    // The sign-up trigger notified masters — not needed for invites
    await admin.from('notifications').update({ read_at: now }).eq('type', 'signup_request').eq('ref_id', id)

    const rows = (Array.isArray(body.access) ? body.access : [])
      .filter((a: any) => MODULES.includes(a?.module) && LEVELS.includes(a?.level))
      .map((a: any) => ({ user_id: id, module: a.module, level: a.level, granted_by: who.user.id }))
    if (rows.length) {
      const { error: e2 } = await admin.from('user_access').upsert(rows)
      if (e2) return json({ error: 'Invited, but access could not be saved: ' + e2.message }, 500)
    }
    return json({ invited: true, id })
  }

  return json({ error: 'Unknown action' }, 400)
})
