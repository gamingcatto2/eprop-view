'use client'

import { useAllProfiles } from '@/app/lib/queries'
import { toggleUserStatus } from '@/app/actions/admin'
import { useUpdateUserRole } from '@/app/lib/mutations'
import { useState, useMemo } from 'react'
import type { Role } from '@/app/types'

export function UserList() {
  const { data: users, isLoading, isError, refetch } = useAllProfiles()
  const updateUserRole = useUpdateUserRole()
  const [isToggling, setIsToggling] = useState<string | null>(null)
  const [roleFilter, setRoleFilter] = useState<string>('all')
  const [statusFilter, setStatusFilter] = useState<string>('all')

  const filteredUsers = useMemo(() => {
    if (!users) return []
    return users.filter(user => {
      const matchesRole = roleFilter === 'all' || user.role === roleFilter
      const matchesStatus = statusFilter === 'all' || 
        (statusFilter === 'active' ? user.is_active !== false : user.is_active === false)
      return matchesRole && matchesStatus
    })
  }, [users, roleFilter, statusFilter])

  const handleToggle = async (userId: string, currentStatus: boolean) => {
    setIsToggling(userId)
    const result = await toggleUserStatus(userId, currentStatus)
    if (result.success) {
      await refetch()
    } else {
      alert(result.error || 'Failed to update user status')
    }
    setIsToggling(null)
  }

  const handleRoleChange = async (userId: string, newRole: Role) => {
    try {
      await updateUserRole.mutateAsync({ userId, newRole })
      await refetch()
    } catch (err: any) {
      alert(err?.message || 'Failed to update role')
    }
  }

  if (isLoading) {
    return <div className="bg-white p-8 rounded-lg h-80 animate-pulse border border-slate-200" />
  }

  if (isError) {
    return (
      <div className="bg-white p-8 rounded-lg border border-red-100 text-red-600 font-semibold text-center">
        Access Denied: Administrative Clearance Required
      </div>
    )
  }

  return (
    <div className="bg-white p-5 sm:p-6 lg:p-8 rounded-lg sm:rounded-lg border border-slate-200 flex flex-col h-full">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h3 className="text-xs font-semibold text-slate-600 mb-1">User Management & Access Control</h3>
          <p className="text-xs text-slate-500 font-medium">Configure roles, permissions, and account statuses.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <select 
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="text-base sm:text-xs font-semibold bg-slate-50 border border-slate-200 rounded-md px-3 py-2 min-h-[38px]"
          >
            <option value="all">ALL ROLES</option>
            <option value="admin">ADMIN</option>
            <option value="engineer">ENGINEER</option>
            <option value="inspector">INSPECTOR</option>
          </select>
          <select 
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-base sm:text-xs font-semibold bg-slate-50 border border-slate-200 rounded-md px-3 py-2 min-h-[38px]"
          >
            <option value="all">ALL STATUS</option>
            <option value="active">ACTIVE</option>
            <option value="inactive">DEACTIVATED</option>
          </select>
          <div className="px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-md text-xs font-semibold text-slate-600 tabular-nums">
            {filteredUsers.length} Users
          </div>
        </div>
      </div>
      
      <div className="overflow-x-auto flex-1 min-h-[350px]">
        <table className="responsive-table w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200">
              <th className="text-left py-3 font-semibold text-xs text-slate-600 pl-2">Designation & Contact</th>
              <th className="text-left py-3 font-semibold text-xs text-slate-600">RBAC Role</th>
              <th className="text-left py-3 font-semibold text-xs text-slate-600">Status</th>
              <th className="text-right py-3 font-semibold text-xs text-slate-600 pr-2">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredUsers.map((user) => (
              <tr key={user.id} className="group hover:bg-slate-50/70 transition-colors">
                <td className="py-4 pl-2">
                  <div className="font-semibold text-slate-900 leading-tight">{user.full_name || 'UNNAMED USER'}</div>
                  <div className="text-xs text-slate-500 font-medium mt-0.5">{user.email || 'SYSTEM ACCOUNT'}</div>
                  {user.department && <div className="text-xs text-slate-500 font-medium mt-0.5">{user.department}</div>}
                </td>
                <td className="py-4">
                  <select
                    value={user.role}
                    onChange={(e) => handleRoleChange(user.id, e.target.value as Role)}
 className={`px-3 py-1.5 rounded-md text-xs font-semibold border cursor-pointer min-h-[36px] ${
                      user.role === 'admin'
                        ? 'bg-slate-100 text-slate-800 border-slate-300'
                        : user.role === 'engineer'
                        ? 'bg-primary/10 text-primary-strong border-primary/30'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    }`}
                  >
                    <option value="inspector">INSPECTOR</option>
                    <option value="engineer">ENGINEER</option>
                    <option value="admin">ADMIN</option>
                  </select>
                </td>
                <td className="py-4">
                  <div className="flex items-center gap-2">
 <span className={`h-2 w-2 rounded-full ${
 user.is_active !== false ? 'bg-emerald-500 ' : 'bg-rose-500 '
                    }`} />
 <span className={`text-xs font-semibold ${
                      user.is_active !== false ? 'text-emerald-700' : 'text-rose-700'
                    }`}>
                      {user.is_active !== false ? 'Active' : 'Deactivated'}
                    </span>
                  </div>
                </td>
                <td className="py-4 text-right pr-2">
                  <button
                    onClick={() => handleToggle(user.id, user.is_active !== false)}
                    disabled={isToggling === user.id}
 className={`text-xs font-semibold px-3.5 py-1.5 min-h-[36px] rounded-md transition-colors border ${
                      user.is_active !== false 
                        ? 'text-rose-600 border-rose-200 hover:bg-rose-50 hover:border-rose-300' 
                        : 'text-emerald-600 border-emerald-200 hover:bg-emerald-50 hover:border-emerald-300'
 } disabled:opacity-50 `}
                  >
                    {isToggling === user.id ? '...' : user.is_active !== false ? 'Deactivate' : 'Authorize'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
