import { ok, readJson, route } from '@/lib/api/response'
import { requireApiSession } from '@/lib/auth/guard'
import { ticketReplySchema } from '@/lib/api/schemas'
import { replyMyTicket } from '@/lib/services/tickets'

type Ctx = { params: Promise<{ id: string }> }

export const POST = route<Ctx>(async (req, ctx) => {
  const session = await requireApiSession()
  const { id } = await ctx.params
  const input = ticketReplySchema.parse(await readJson(req))

  return ok(await replyMyTicket(session.user, id, input))
})
