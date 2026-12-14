import { AnnotateWorkspace } from '@/components/annotation/annotate-workspace'
import { listAnnotationQueue } from '@/app/actions/annotations'
import { getCurrentProfile } from '@/app/lib/dal'

export const dynamic = 'force-dynamic'

/**
 * Annotation queue.
 *
 * Inspectors see their own captures; engineers and admins see everything.
 * The counts double as a dataset-readiness signal. Images under 1.5 MP are
 * hidden unless "Show low-resolution images" is on (?lowres=1).
 */
export default async function AnnotatePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const { lowres } = await searchParams
  const showIneligible = lowres === '1'
  const [items, profile] = await Promise.all([
    listAnnotationQueue({ showIneligible }),
    getCurrentProfile(),
  ])
  // Matches finalizeInspectionImageUpload, which accepts inspectors and admins.
  const canUpload = profile?.role === 'inspector' || profile?.role === 'admin'

  return <AnnotateWorkspace items={items} canUpload={canUpload} showIneligible={showIneligible} />
}
