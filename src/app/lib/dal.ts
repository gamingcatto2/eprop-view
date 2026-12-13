import 'server-only'
import { cache } from 'react'
import { redirect } from 'next/navigation'
import { createClient } from './supabase/server'
import type { Profile, Role } from '@/app/types'

/**
 * Session + profile resolution.
 *
 * The profile row is the ONLY source of truth for role. JWT user_metadata is
 * user-writable and must never authorize anything. A missing profile and a
 * deactivated profile are both treated as "no access".
 */

/**
 * One auth round trip per request. React `cache()` memoises per server
 * request, so verifySession, getCurrentProfile and any other caller share a
 * single `getUser()` call (which validates the JWT with the Auth server).
 */
export const getAuthUser = cache(async () => {
  const supabase = await createClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  return { user: error ? null : user, error }
})

/**
 * One profiles query per request, shared by every DAL helper. Selects every
 * column so the session guard and the profile view read the same row.
 */
const getProfileRow = cache(async (userId: string) => {
  const supabase = await createClient()
  return supabase.from('profiles').select('*').eq('id', userId).maybeSingle()
})

export const verifySession = cache(async () => {
  const { user, error } = await getAuthUser()

  if (error || !user) {
    redirect('/')
  }

  const { data: profile, error: profileError } = await getProfileRow(user.id)

  if (profileError) {
    console.error('Profile lookup failed:', profileError.message)
    redirect('/?error=profile-unavailable')
  }

  if (!profile) {
    redirect('/?error=profile-missing')
  }

  if (profile.is_active === false) {
    const supabase = await createClient()
    await supabase.auth.signOut()
    redirect('/?error=account-deactivated')
  }

  return {
    userId: user.id,
    role: profile.role as Role,
    email: user.email ?? '',
  }
})

/**
 * Session check for Route Handlers, which must answer with a status code
 * rather than a redirect. Same rules as verifySession: a profile row is the
 * only source of role, and a missing or deactivated profile has no access.
 */
export async function getApiSession(): Promise<
  { ok: true; userId: string; role: Role } | { ok: false; status: 401 | 403 }
> {
  const { user, error } = await getAuthUser()
  if (error || !user) return { ok: false, status: 401 }
  const { data: profile, error: profileError } = await getProfileRow(user.id)
  if (profileError || !profile) return { ok: false, status: 401 }
  if (profile.is_active === false) return { ok: false, status: 403 }
  return { ok: true, userId: user.id, role: profile.role as Role }
}

export async function requireRole(allowed: Role[] | Role): Promise<{ userId: string; role: Role; email: string }> {
  const session = await verifySession()
  const list = Array.isArray(allowed) ? allowed : [allowed]
  if (!list.includes(session.role)) {
    throw new Error(`Access denied: role '${session.role}' is not in allowed roles (${list.join(', ')})`)
  }
  return session
}

export async function requireCapabilityCheck(capability: import('./role-utils').Capability): Promise<{ userId: string; role: Role; email: string }> {
  const session = await verifySession()
  const { requireCapability } = await import('./role-utils')
  requireCapability(session.role, capability)
  return session
}

export const getCurrentProfile = cache(async (): Promise<Profile | null> => {
  const { user, error } = await getAuthUser()
  if (error || !user) return null

  const { data, error: profileError } = await getProfileRow(user.id)

  if (profileError || !data || data.is_active === false) return null

  return {
    id: user.id,
    role: data.role as Role,
    full_name: data.full_name || user.email?.split('@')[0] || 'User',
    phone: data.phone || '',
    department: data.department || 'Engineering & Inspection',
    created_at: data.created_at || user.created_at || new Date().toISOString(),
    email: user.email ?? '',
    is_active: true,
  }
})
