import { clientIp, ok, readJson, route } from '@/lib/api/response'
import { requireApiSession } from '@/lib/auth/guard'
import { ticketCategoryUpdateSchema } from '@/lib/api/admin-ops'
import { updateTicketCategoryAssignee } from '@/lib/services/admin-tickets'

type Ctx = { params: Promise<{ id: string }> }

/** 设置类别默认处理人：新工单按类别自动分派到这个账号 */
export const PATCH = route<Ctx>(async (req, ctx) => {
  const session = await requireApiSession('admin:ticket:write')
  const { id } = await ctx.params
  const { assigneeId } = ticketCategoryUpdateSchema.parse(await readJson(req))

  const actor = { id: session.user.id, label: session.user.email, ip: clientIp(req) }
  return ok(await updateTicketCategoryAssignee(actor, id, assigneeId))
})
