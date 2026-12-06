import { created, list, readJson, route } from '@/lib/api/response'
import { requireApiSession } from '@/lib/auth/guard'
import { ticketCreateSchema } from '@/lib/api/schemas'
import { pageMeta, parsePage } from '@/lib/api/admin-ops'
import { createTicket, listMyTickets, sendTicketCreatedNotice } from '@/lib/services/tickets'

/** 用户提交工单：类别 + 标题 + 内容；按类别自动分派处理人 */
export const POST = route(async (req) => {
  const session = await requireApiSession()
  const input = ticketCreateSchema.parse(await readJson(req))

  const { ticket, notify } = await createTicket(session.user, input)
  if (notify) {
    await sendTicketCreatedNotice({
      notify,
      ticketNo: ticket.ticketNo,
      subject: ticket.subject,
      content: input.content
    })
  }

  return created(ticket)
})

export const GET = route(async (req) => {
  const session = await requireApiSession()
  const url = new URL(req.url)
  const page = parsePage(url)

  const { items, total } = await listMyTickets(session.user.id, {
    status: url.searchParams.get('status') ?? 'all',
    page: page.page,
    pageSize: page.pageSize
  })

  return list(items, pageMeta(total, page))
})
