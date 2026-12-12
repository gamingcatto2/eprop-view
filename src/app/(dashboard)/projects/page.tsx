import { Suspense } from 'react'
import { ProjectGrid } from '@/components/projects/project-grid'

export default function ProjectsPage() {
  return (
    <Suspense fallback={<div className="bg-white p-6 rounded-lg h-80 animate-pulse border border-slate-200" />}>
      <ProjectGrid />
    </Suspense>
  )
}
