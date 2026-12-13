import { Building2, Copy, FileSpreadsheet, Layers, LogOut, Plus, Search, Wrench, type LucideIcon } from 'lucide-react'
import type { SearchIconName } from '@/app/lib/search/types'
import { NAV_ICONS } from '@/components/shared/nav-icons'

/** Lucide icons for search rows. Records reuse their destination page's sidebar icon. */
export const SEARCH_ICONS: Record<SearchIconName, LucideIcon> = {
  ...NAV_ICONS,
  Plus,
  Copy,
  FileSpreadsheet,
  Layers,
  Building2,
  Wrench,
  LogOut,
  Search,
}
