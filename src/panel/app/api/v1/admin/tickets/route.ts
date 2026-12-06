import { list, route } from '@/lib/api/response'
import { requireApiSession } from '@/lib/auth/guard'
import { pageMeta, parsePage } from '@/lib/api/admin-ops'
import { listTickets } from '@/lib/services/admin-tickets'

export const GET = route(async (req) => {
  await requireApiSession('admin:ticket:read')

  const url = new URL(req.url)
  const page = parsePage(url)
  const assignee = url.searchParams.get('assigneeId') ?? ''

  const { items, total } = await listTickets({
    q: url.searchParams.get('q') ?? '',
    status: url.searchParams.get('status') ?? 'all',
    categoryId: url.searchParams.get('categoryId') || undefined,
    assigneeId: assignee && assignee !== 'unassigned' ? assignee : undefined,
    unassigned: assignee === 'unassigned',
    page: page.page,
    pageSize: page.pageSize
  })

  return list(items, pageMeta(total, page))
})
