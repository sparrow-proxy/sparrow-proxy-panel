import { ok, route } from '@/lib/api/response'
import { requireApiSession } from '@/lib/auth/guard'
import { getAdminInviteRelation } from '@/lib/services/invite'

type Ctx = { params: Promise<{ id: string }> }

export const GET = route<Ctx>(async (_req, ctx) => {
  await requireApiSession('admin:user:read')
  const { id } = await ctx.params

  return ok(await getAdminInviteRelation(id))
})
