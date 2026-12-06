import 'server-only'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { ticketAttachments, tickets } from '@/lib/db/schema'
import { ApiError } from '@/lib/api/response'
import type { TicketAttachmentDto } from '@/lib/api/types'

/**
 * 工单附件：截图以 bytea 存库（部署无持久化数据卷，落盘重启即丢）。
 *
 * 流程：先 POST 上传拿到 id（暂不绑定工单），建单/回复时用 attachmentIds 认领。
 * 未被认领的记录永远不会出现在任何读接口里；定期由后续的清理任务删除即可。
 */

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024
export const MAX_ATTACHMENTS_PER_MESSAGE = 3

const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

export interface UploadAttachmentInput {
  filename: string
  mimeType: string
  size: number
  data: Buffer
}

export async function createAttachment(
  uploaderId: string,
  input: UploadAttachmentInput
): Promise<TicketAttachmentDto> {
  if (!ALLOWED_IMAGE_TYPES.has(input.mimeType)) {
    throw new ApiError(422, 'ATTACHMENT_TYPE_INVALID', '只支持 PNG / JPEG / WebP / GIF 截图')
  }
  if (input.size <= 0) {
    throw new ApiError(422, 'ATTACHMENT_EMPTY', '附件内容为空')
  }
  if (input.size > MAX_ATTACHMENT_BYTES) {
    throw new ApiError(422, 'ATTACHMENT_TOO_LARGE', '单张截图不能超过 5 MB')
  }

  const [row] = await db
    .insert(ticketAttachments)
    .values({
      uploaderId,
      filename: input.filename.slice(0, 200) || 'screenshot',
      mimeType: input.mimeType,
      size: input.size,
      data: input.data
    })
    .returning({
      id: ticketAttachments.id,
      filename: ticketAttachments.filename,
      mimeType: ticketAttachments.mimeType,
      size: ticketAttachments.size
    })

  return row
}

/**
 * 认领附件：把本次上传的附件绑到刚插入的消息上。
 * 必须与消息插入在同一个事务里——任何一个 id 不合法就整体回滚。
 */
export async function bindAttachments(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  ids: string[] | undefined,
  context: { uploaderId: string; ticketId: string; messageId: string }
) {
  if (!ids || ids.length === 0) return
  if (ids.length > MAX_ATTACHMENTS_PER_MESSAGE) {
    throw new ApiError(422, 'ATTACHMENT_COUNT_EXCEEDED', `每条消息最多 ${MAX_ATTACHMENTS_PER_MESSAGE} 张截图`)
  }

  const updated = await tx
    .update(ticketAttachments)
    .set({ ticketId: context.ticketId, messageId: context.messageId })
    .where(
      and(
        inArray(ticketAttachments.id, ids),
        eq(ticketAttachments.uploaderId, context.uploaderId),
        isNull(ticketAttachments.messageId)
      )
    )
    .returning({ id: ticketAttachments.id })

  if (updated.length !== ids.length) {
    throw new ApiError(422, 'ATTACHMENT_NOT_FOUND', '附件不存在或已被使用，请重新上传')
  }
}

/** 批量取消息的附件元信息，按 messageId 分组 */
export async function attachmentsByMessageIds(
  messageIds: string[]
): Promise<Map<string, TicketAttachmentDto[]>> {
  const map = new Map<string, TicketAttachmentDto[]>()
  if (messageIds.length === 0) return map

  const rows = await db
    .select({
      id: ticketAttachments.id,
      messageId: ticketAttachments.messageId,
      filename: ticketAttachments.filename,
      mimeType: ticketAttachments.mimeType,
      size: ticketAttachments.size
    })
    .from(ticketAttachments)
    .where(inArray(ticketAttachments.messageId, messageIds))

  for (const row of rows) {
    if (!row.messageId) continue
    const list = map.get(row.messageId) ?? []
    list.push({ id: row.id, filename: row.filename, mimeType: row.mimeType, size: row.size })
    map.set(row.messageId, list)
  }

  return map
}

export interface AttachmentContent {
  filename: string
  mimeType: string
  data: Buffer
}

/**
 * 读附件内容。可见性：工单归属人本人 或 工单管理员。
 * 未绑定工单的上传只允许上传者自己看（用于提交前预览等场景）。
 */
export async function getAttachmentContent(
  id: string,
  viewer: { userId: string; isAdmin: boolean }
): Promise<AttachmentContent> {
  const [row] = await db
    .select({
      filename: ticketAttachments.filename,
      mimeType: ticketAttachments.mimeType,
      data: ticketAttachments.data,
      uploaderId: ticketAttachments.uploaderId,
      ticketId: ticketAttachments.ticketId,
      ownerId: tickets.userId
    })
    .from(ticketAttachments)
    .leftJoin(tickets, eq(tickets.id, ticketAttachments.ticketId))
    .where(eq(ticketAttachments.id, id))
    .limit(1)

  if (!row || !row.data) throw new ApiError(404, 'ATTACHMENT_NOT_FOUND', '附件不存在')

  const allowed = viewer.isAdmin || (row.ticketId ? row.ownerId === viewer.userId : row.uploaderId === viewer.userId)
  if (!allowed) throw new ApiError(404, 'ATTACHMENT_NOT_FOUND', '附件不存在')

  return { filename: row.filename, mimeType: row.mimeType, data: row.data }
}

/** 统计未认领老附件（供后续清理任务用；当前不主动删除） */
export async function countOrphanAttachments(olderThan: Date): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(ticketAttachments)
    .where(and(isNull(ticketAttachments.messageId), sql`${ticketAttachments.createdAt} < ${olderThan}`))
  return Number(row?.total ?? 0)
}
