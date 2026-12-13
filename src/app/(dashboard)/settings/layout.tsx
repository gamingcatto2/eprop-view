import type { ReactNode } from 'react'

// The settings page is a client component, so its segment config lives here.
// Seeding or resetting the sample data renders ~100 photos and can take a
// couple of minutes; the server actions on this page share this limit.
export const maxDuration = 300

export default function SettingsLayout({ children }: { children: ReactNode }) {
  return children
}
