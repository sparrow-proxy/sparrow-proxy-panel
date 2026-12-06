import { ok, route } from '@/lib/api/response'
import { requireApiSession } from '@/lib/auth/guard'
import { listTicketCategories } from '@/lib/services/tickets'

/** 用户提交工单时可选的问题类别（含兜底类别） */
export const GET = route(async () => {
  await requireApiSession()
  return ok(await listTicketCategories())
})
