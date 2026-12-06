import { ok, route } from '@/lib/api/response'
import { requireApiSession } from '@/lib/auth/guard'
import { getMyTicket } from '@/lib/services/tickets'

type Ctx = { params: Promise<{ id: string }> }

export const GET = route<Ctx>(async (_req, ctx) => {
  const session = await requireApiSession()
  const { id } = await ctx.params
  return ok(await getMyTicket(session.user.id, id))
})
