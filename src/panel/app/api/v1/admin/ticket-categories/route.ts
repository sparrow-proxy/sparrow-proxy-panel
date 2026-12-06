import { ok, route } from '@/lib/api/response'
import { requireApiSession } from '@/lib/auth/guard'
import { listTicketCategoriesAdmin } from '@/lib/services/admin-tickets'

export const GET = route(async () => {
  await requireApiSession('admin:ticket:read')
  return ok(await listTicketCategoriesAdmin())
})
