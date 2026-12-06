import { apiFetch } from './client'
import type { TicketAttachmentDto } from './types'

/**
 * 上传工单截图：逐张 POST 到 /api/v1/user/ticket-attachments，
 * 返回的 id 在提交工单 / 回复时通过 attachmentIds 认领。
 */
export async function uploadTicketAttachments(files: File[]): Promise<TicketAttachmentDto[]> {
  const uploaded: TicketAttachmentDto[] = []
  for (const file of files) {
    const form = new FormData()
    form.append('file', file)
    uploaded.push(
      await apiFetch<TicketAttachmentDto>('/api/v1/user/ticket-attachments', {
        method: 'POST',
        body: form
      })
    )
  }
  return uploaded
}
