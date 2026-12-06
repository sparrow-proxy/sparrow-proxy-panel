import { clientIp, ok, readJson, route } from '@/lib/api/response'
import { requireApiSession } from '@/lib/auth/guard'
import { ticketUpdateSchema } from '@/lib/api/admin-ops'
import { getAdminTicket, updateTicket } from '@/lib/services/admin-tickets'

type Ctx = { params: Promise<{ id: string }> }

export const GET = route<Ctx>(async (_req, ctx) => {
  await requireApiSession('admin:ticket:read')
  const { id } = await ctx.params
  return ok(await getAdminTicket(id))
})

export const PATCH = route<Ctx>(async (req, ctx) => {
  const session = await requireApiSession('admin:ticket:write')
  const { id } = await ctx.params
  const body = ticketUpdateSchema.parse(await readJson(req))

  const actor = { id: session.user.id, label: session.user.email, ip: clientIp(req) }
  return ok(await updateTicket(actor, id, body))
})
