import {
  ClipboardList,
  FileText,
  FolderKanban,
  Globe2,
  LayoutDashboard,
  ScanLine,
  Settings,
  Tag,
  UserCircle,
  type LucideIcon,
} from 'lucide-react'
import type { NavIconName } from '@/app/lib/navigation'

/** Maps the icon names in lib/navigation.ts to Lucide components. */
export const NAV_ICONS: Record<NavIconName, LucideIcon> = {
  ClipboardList,
  FileText,
  FolderKanban,
  Globe2,
  LayoutDashboard,
  ScanLine,
  Settings,
  Tag,
  UserCircle,
}
