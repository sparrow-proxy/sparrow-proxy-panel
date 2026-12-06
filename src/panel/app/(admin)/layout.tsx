import { AppShell } from '@/components/layout/app-shell'
import { requirePermission } from '@/lib/auth/guard'
import { getSiteLogoUrl } from '@/lib/services/site'

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await requirePermission('admin:dashboard:read')
  const logoUrl = await getSiteLogoUrl()

  return (
    <AppShell
      navKey="admin"
      permissions={session.permissions}
      title="管理后台"
      user={session.user}
      logoUrl={logoUrl}
    >
      {children}
    </AppShell>
  )
}
