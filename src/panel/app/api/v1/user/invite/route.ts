import { ok, route } from '@/lib/api/response'
import { requireApiSession } from '@/lib/auth/guard'
import { getInviteSummary } from '@/lib/services/invite'

export const GET = route(async () => {
  const session = await requireApiSession()
  return ok(await getInviteSummary(session.user.id))
})
