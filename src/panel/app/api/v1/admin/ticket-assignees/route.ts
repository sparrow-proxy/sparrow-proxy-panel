import { ok, route } from '@/lib/api/response'
import { requireApiSession } from '@/lib/auth/guard'
import { listTicketAssignees } from '@/lib/services/admin-tickets'

/** 可被指派为工单处理人的账号（管理员 / 超管） */
export const GET = route(async () => {
  await requireApiSession('admin:ticket:read')
  return ok(await listTicketAssignees())
})
