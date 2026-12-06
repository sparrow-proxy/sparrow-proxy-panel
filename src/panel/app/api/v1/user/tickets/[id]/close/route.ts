import { ok, route } from '@/lib/api/response'
import { requireApiSession } from '@/lib/auth/guard'
import { closeMyTicket } from '@/lib/services/tickets'

type Ctx = { params: Promise<{ id: string }> }

export const POST = route<Ctx>(async (_req, ctx) => {
  const session = await requireApiSession()
  const { id } = await ctx.params
  return ok(await closeMyTicket(session.user.id, id))
})
