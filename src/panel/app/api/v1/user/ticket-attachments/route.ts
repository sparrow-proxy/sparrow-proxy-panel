import { created, route } from '@/lib/api/response'
import { requireApiSession } from '@/lib/auth/guard'
import { ApiError } from '@/lib/api/response'
import { MAX_ATTACHMENT_BYTES, createAttachment } from '@/lib/services/ticket-attachments'

/**
 * 上传工单截图（multipart/form-data，字段名 file）。
 * 只接受图片、单张 ≤ 5 MB；返回的 id 在建单/回复时通过 attachmentIds 认领。
 */
export const POST = route(async (req) => {
  const session = await requireApiSession()

  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) {
    throw new ApiError(422, 'ATTACHMENT_MISSING', '请选择要上传的图片')
  }
  if (file.size > MAX_ATTACHMENT_BYTES) {
    throw new ApiError(422, 'ATTACHMENT_TOO_LARGE', '单张截图不能超过 5 MB')
  }

  const data = Buffer.from(await file.arrayBuffer())
  const attachment = await createAttachment(session.user.id, {
    filename: file.name || 'screenshot',
    mimeType: file.type,
    size: data.length,
    data
  })

  return created(attachment)
})
