'use client'

import type { QueryClient } from '@tanstack/react-query'
import { createClient } from './supabase/client'
import { clearAllRecents } from './search/recents'

/**
 * The one sign-out flow for the browser: drops cached queries and this
 * device's search recents (shared field tablets), then ends the session.
 */
export async function signOutClient(queryClient: QueryClient): Promise<void> {
  try {
    queryClient.clear()
    try {
      clearAllRecents(window.localStorage)
    } catch {
      // Storage blocked: nothing was stored either.
    }
    const supabase = createClient()
    await supabase.auth.signOut()
  } catch (err) {
    console.error('Logout error:', err)
  } finally {
    window.location.replace('/')
  }
}
