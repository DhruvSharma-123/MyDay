import type { User } from '@supabase/supabase-js'
import { client, supabase } from './client'
import { disableNotifications, reconcileDevice } from './notifications'

export { configured, supabase } from './client'
export { sync, downloadFile } from './sync'
export { enableNotifications, disableNotifications, testNotification, startReminders } from './notifications'

const redirect = () => new URL(import.meta.env.BASE_URL, window.location.origin).href

export function watchUser(callback: (user: User | null) => void): () => void {
  if (!supabase) {
    callback(null)
    return () => {}
  }
  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange((_event, session) => {
    // Session expiry and remote logout can bypass the explicit sign-out control.
    void reconcileDevice(session?.user.id).catch(() => {})
    callback(session?.user ?? null)
  })
  return () => subscription.unsubscribe()
}

export async function login(email: string, password: string) {
  const { error } = await client().auth.signInWithPassword({ email: email.trim(), password })
  if (error) throw error
}

export async function signup(email: string, password: string) {
  const { data, error } = await client().auth.signUp({
    email: email.trim(),
    password,
    options: { emailRedirectTo: redirect() },
  })
  if (error) throw error
  return !!data.session
}

export async function loginGoogle() {
  const { error } = await client().auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: redirect() },
  })
  if (error) throw error
}

export async function logout() {
  // A shared browser must stop receiving private notifications before changing accounts.
  const { data } = await client().auth.getSession()
  const {
    data: { session },
  } = await client().auth.getSession()
  if (session) localStorage.removeItem('myday-notify-' + session.user.id)
  await disableNotifications()
  if (data.session) localStorage.removeItem('myday-notify-' + data.session.user.id)
  const { error } = await client().auth.signOut({ scope: 'local' })
  if (error) throw error
}
