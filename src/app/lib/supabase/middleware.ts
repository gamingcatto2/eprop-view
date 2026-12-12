import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

type RoutingUser = { id: string }

/**
 * Identifies the caller for the routing guard.
 *
 * `getClaims()` verifies the access token's signature and expiry (refreshing
 * the session first if it is about to expire). With asymmetric JWT signing
 * keys it verifies locally against the cached JWKS, avoiding the Auth server
 * round trip that `getUser()` always makes. If it is unavailable or errors,
 * fall back to `getUser()`.
 */
async function resolveUser(
  supabase: ReturnType<typeof createServerClient>
): Promise<RoutingUser | null> {
  if (typeof supabase.auth.getClaims === 'function') {
    try {
      const { data, error } = await supabase.auth.getClaims()
      if (!error) {
        const sub = data?.claims?.sub
        return typeof sub === 'string' && sub ? { id: sub } : null
      }
      console.error('Auth claims error, falling back to getUser:', error.message)
    } catch (err) {
      console.error('Auth claims threw, falling back to getUser:', err instanceof Error ? err.message : err)
    }
  }

  const { data: { user }, error } = await supabase.auth.getUser()
  if (error) {
    console.error('Auth error:', error.message)
  }
  return user ? { id: user.id } : null
}

/**
 * Refreshes the Supabase session and resolves the caller's role from the
 * profiles table. Deactivated users are signed out here so a stale JWT cannot
 * keep a session alive.
 */
export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request: {
      headers: request.headers,
    },
  })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const hasAuthCookie = request.cookies.getAll().some((cookie) => cookie.name.startsWith('sb-'))
  if (!hasAuthCookie) {
    return { supabase, supabaseResponse, user: null, role: null }
  }

  let user = await resolveUser(supabase)
  let role: string | null = null

  if (user) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('role, is_active')
      .eq('id', user.id)
      .maybeSingle()

    if (profile && profile.is_active === false) {
      await supabase.auth.signOut()
      user = null
    } else {
      role = (profile?.role as string | undefined) ?? 'viewer'
    }
  }

  return { supabase, supabaseResponse, user, role }
}
