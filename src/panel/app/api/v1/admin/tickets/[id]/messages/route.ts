import { clientIp, ok, readJson, route } from '@/lib/api/response'
import { requireApiSession } from '@/lib/auth/guard'
import { ticketReplySchema } from '@/lib/api/schemas'
import { replyTicket } from '@/lib/services/admin-tickets'

type Ctx = { params: Promise<{ id: string }> }

export const POST = route<Ctx>(async (req, ctx) => {
  const session = await requireApiSession('admin:ticket:write')
  const { id } = await ctx.params
  const input = ticketReplySchema.parse(await readJson(req))

  const actor = { id: session.user.id, label: session.user.email, ip: clientIp(req) }
  return ok(await replyTicket(actor, id, input))
})
