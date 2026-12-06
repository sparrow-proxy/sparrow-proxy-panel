import { AppShell } from '@/components/layout/app-shell'
import { requireSession } from '@/lib/auth/guard'
import { getSiteLogoUrl } from '@/lib/services/site'

export default async function UserLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession('/dashboard')
  const logoUrl = await getSiteLogoUrl()

  return (
    <AppShell
      navKey="user"
      permissions={session.permissions}
      title="用户中心"
      user={session.user}
      logoUrl={logoUrl}
    >
      {children}
    </AppShell>
  )
}
