import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL?.trim()
const key = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()
export const configured = Boolean(url && key && /^https?:\/\//.test(url))
export const supabase = configured
  ? createClient(url, key, { auth: { flowType: 'pkce', detectSessionInUrl: true } })
  : null

export function client() {
  if (!supabase) throw new Error('Cloud access needs Supabase configuration.')
  return supabase
}

export async function assertUser(userId: string) {
  const db = client()
  const {
    data: { session },
    error,
  } = await db.auth.getSession()
  if (error || session?.user.id !== userId) throw new Error('Sign in again to sync.')
  return db
}
