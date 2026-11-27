import { createSupabaseApi } from './supabaseApi'
import { createDemoApi } from './demoApi'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY

export const DEMO = !(url && key)

// Password reset email link: #access_token=...&type=recovery (or #error=... if expired).
// Read it BEFORE Supabase clears the address bar.
const h = typeof window !== 'undefined' ? window.location.hash : ''
export const RECOVERY = /type=(recovery|invite)/.test(h)
export const AUTH_LINK_ERROR = /error_description=([^&]+)/.exec(h)?.[1]?.replace(/\+/g, ' ')
export const api = DEMO ? createDemoApi() : createSupabaseApi(url, key)
