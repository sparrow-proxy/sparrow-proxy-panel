import { route } from '@/lib/api/response'
import { requireApiSession } from '@/lib/auth/guard'
import { can } from '@/lib/auth/guard'
import { getAttachmentContent } from '@/lib/services/ticket-attachments'

type Ctx = { params: Promise<{ id: string }> }

/**
 * 读工单截图：工单归属人本人或工单管理员可见，其余一律 404（不暴露是否存在）。
 */
export const GET = route<Ctx>(async (_req, ctx) => {
  const session = await requireApiSession()
  const { id } = await ctx.params

  const file = await getAttachmentContent(id, {
    userId: session.user.id,
    isAdmin: can(session.permissions, 'admin:ticket:read')
  })

  const filename = encodeURIComponent(file.filename)

  return new Response(new Uint8Array(file.data), {
    headers: {
      'content-type': file.mimeType,
      'content-length': String(file.data.length),
      'content-disposition': `inline; filename*=UTF-8''${filename}`,
      'cache-control': 'private, max-age=300'
    }
  })
})
