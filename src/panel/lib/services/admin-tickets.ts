import 'server-only'
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { z } from 'zod'
import type { ticketReplySchema } from '@/lib/api/schemas'
import type { AuditContext } from '@/lib/api/audit'
import { writeAudit } from '@/lib/api/audit'
import { ApiError } from '@/lib/api/response'
import type {
  AdminTicketCategoryDto,
  AdminTicketDetailDto,
  AdminTicketSummaryDto,
  TicketAssigneeDto
} from '@/lib/api/types'
import { db } from '@/lib/db'
import { ticketCategories, ticketMessages, tickets, users } from '@/lib/db/schema'
import { getTicketById, ticketSearchCondition, toSummaryDto, withoutOwner } from '@/lib/services/tickets'
import { bindAttachments } from '@/lib/services/ticket-attachments'
import { ticketUpdateSchema } from '@/lib/api/admin-ops'

/**
 * 管理端工单：列表 / 详情 / 回复 / 改状态 / 改处理人 / 类别处理人配置。
 * 工单状态流转：管理员回复 → pending（待用户回复），解决/关闭由管理员手动设置。
 */

export type TicketUpdateInput = z.infer<typeof ticketUpdateSchema>
export type TicketReplyPayload = z.infer<typeof ticketReplySchema>

const assignee = alias(users, 'assignee')

export interface TicketListFilters {
  q?: string
  status?: string
  categoryId?: string
  assigneeId?: string
  /** unassigned = 只看未分派 */
  unassigned?: boolean
  page: number
  pageSize: number
}

export interface TicketListResult {
  items: AdminTicketSummaryDto[]
  total: number
}

function toAdminSummary(row: {
  ticket: ReturnType<typeof toSummaryDto>
  userId: string
  userUsername: string
  userEmail: string
}): AdminTicketSummaryDto {
  return {
    ...row.ticket,
    user: { id: row.userId, username: row.userUsername, email: row.userEmail }
  }
}

export async function listTickets(filters: TicketListFilters): Promise<TicketListResult> {
  const conditions = []
  const keyword = filters.q?.trim()
  if (keyword) conditions.push(ticketSearchCondition(keyword))
  if (filters.status && filters.status !== 'all') {
    conditions.push(eq(tickets.status, filters.status as AdminTicketSummaryDto['status']))
  }
  if (filters.categoryId) conditions.push(eq(tickets.categoryId, filters.categoryId))
  if (filters.unassigned) conditions.push(sql`${tickets.assigneeId} is null`)
  else if (filters.assigneeId) conditions.push(eq(tickets.assigneeId, filters.assigneeId))

  const where = conditions.length > 0 ? and(...conditions) : undefined

  const rows = await db
    .select({
      id: tickets.id,
      ticketNo: tickets.ticketNo,
      subject: tickets.subject,
      status: tickets.status,
      categoryId: tickets.categoryId,
      categoryName: ticketCategories.name,
      assigneeId: tickets.assigneeId,
      assigneeName: assignee.username,
      lastMessageAt: tickets.lastMessageAt,
      createdAt: tickets.createdAt,
      userId: tickets.userId,
      userUsername: users.username,
      userEmail: users.email
    })
    .from(tickets)
    .innerJoin(users, eq(users.id, tickets.userId))
    .leftJoin(ticketCategories, eq(ticketCategories.id, tickets.categoryId))
    .leftJoin(assignee, eq(assignee.id, tickets.assigneeId))
    .where(where)
    .orderBy(desc(tickets.lastMessageAt))
    .limit(filters.pageSize)
    .offset((filters.page - 1) * filters.pageSize)

  const [count] = await db
    .select({ total: sql<string>`count(*)` })
    .from(tickets)
    .innerJoin(users, eq(users.id, tickets.userId))
    .where(where)

  return {
    items: rows.map((row) =>
      toAdminSummary({
        ticket: toSummaryDto(row),
        userId: row.userId,
        userUsername: row.userUsername,
        userEmail: row.userEmail
      })
    ),
    total: Number(count?.total ?? 0)
  }
}

export async function getAdminTicket(id: string): Promise<AdminTicketDetailDto> {
  const detail = await getTicketById(id)
  const [owner] = await db
    .select({ id: users.id, username: users.username, email: users.email })
    .from(users)
    .where(eq(users.id, detail.userId))
    .limit(1)

  return {
    ...withoutOwner(detail),
    user: owner ?? { id: detail.userId, username: '已删除用户', email: '' }
  }
}

/** 管理员回复：非内部备注时工单转「待用户回复」 */
export async function replyTicket(
  actor: AuditContext,
  id: string,
  input: TicketReplyPayload
): Promise<AdminTicketDetailDto> {
  const detail = await getAdminTicket(id)
  const internal = input.internal === true

  await db.transaction(async (tx) => {
    const [message] = await tx
      .insert(ticketMessages)
      .values({
        ticketId: id,
        authorType: 'admin',
        authorId: actor.id ?? null,
        authorName: actor.label ?? null,
        content: input.content,
        internal
      })
      .returning({ id: ticketMessages.id })

    // 管理员附件也归属到本人的上传记录上；没有 actor.id 时不允许带附件
    if (actor.id) {
      await bindAttachments(tx, input.attachmentIds, {
        uploaderId: actor.id,
        ticketId: id,
        messageId: message.id
      })
    } else if (input.attachmentIds && input.attachmentIds.length > 0) {
      throw new ApiError(422, 'ATTACHMENT_NOT_FOUND', '无法确认附件归属，请重新上传')
    }
    await tx
      .update(tickets)
      .set({
        // 内部备注不改变工单状态
        status: internal ? detail.status : 'pending',
        lastMessageAt: new Date(),
        updatedAt: new Date()
      })
      .where(eq(tickets.id, id))
  })

  await writeAudit(actor, {
    action: 'ticket.reply',
    targetType: 'ticket',
    targetId: id,
    message: `${internal ? '添加内部备注' : '回复'}工单 ${detail.ticketNo}`,
    meta: { internal }
  })

  return getAdminTicket(id)
}

/** 改状态 / 改处理人 / 改类别 */
export async function updateTicket(
  actor: AuditContext,
  id: string,
  patch: TicketUpdateInput
): Promise<AdminTicketDetailDto> {
  const detail = await getAdminTicket(id)

  if (patch.assigneeId) {
    const [target] = await db.select({ id: users.id }).from(users).where(eq(users.id, patch.assigneeId)).limit(1)
    if (!target) throw new ApiError(422, 'TICKET_ASSIGNEE_NOT_FOUND', '处理人不存在')
  }
  if (patch.categoryId) {
    const [category] = await db
      .select({ id: ticketCategories.id })
      .from(ticketCategories)
      .where(eq(ticketCategories.id, patch.categoryId))
      .limit(1)
    if (!category) throw new ApiError(422, 'TICKET_CATEGORY_NOT_FOUND', '问题类别不存在')
  }

  const values: Partial<typeof tickets.$inferInsert> = { updatedAt: new Date() }
  if (patch.status !== undefined) {
    values.status = patch.status
    values.closedAt = patch.status === 'closed' ? new Date() : null
  }
  if (patch.assigneeId !== undefined) values.assigneeId = patch.assigneeId
  if (patch.categoryId !== undefined) values.categoryId = patch.categoryId

  await db.update(tickets).set(values).where(eq(tickets.id, id))

  const changes = [
    patch.status ? `状态=${patch.status}` : '',
    patch.assigneeId !== undefined ? `处理人=${patch.assigneeId ?? 'null'}` : '',
    patch.categoryId !== undefined ? `类别=${patch.categoryId ?? 'null'}` : ''
  ].filter(Boolean)

  await writeAudit(actor, {
    action: 'ticket.update',
    targetType: 'ticket',
    targetId: id,
    message: `更新工单 ${detail.ticketNo}：${changes.join('，') || '无字段变更'}`,
    meta: { changes: patch }
  })

  return getAdminTicket(id)
}

/** 类别列表（带处理人），管理端设置用 */
export async function listTicketCategoriesAdmin(): Promise<AdminTicketCategoryDto[]> {
  const handler = alias(users, 'handler')
  const rows = await db
    .select({
      id: ticketCategories.id,
      key: ticketCategories.key,
      name: ticketCategories.name,
      description: ticketCategories.description,
      isFallback: ticketCategories.isFallback,
      assigneeId: ticketCategories.assigneeId,
      assigneeName: handler.username
    })
    .from(ticketCategories)
    .leftJoin(handler, eq(handler.id, ticketCategories.assigneeId))
    .orderBy(asc(ticketCategories.sort), asc(ticketCategories.name))

  return rows
}

/** 设置某个类别的默认处理人（null = 不指定，回落到全局默认处理人） */
export async function updateTicketCategoryAssignee(
  actor: AuditContext,
  id: string,
  assigneeId: string | null
): Promise<AdminTicketCategoryDto[]> {
  const [category] = await db.select().from(ticketCategories).where(eq(ticketCategories.id, id)).limit(1)
  if (!category) throw new ApiError(404, 'TICKET_CATEGORY_NOT_FOUND', '问题类别不存在')

  if (assigneeId) {
    const [target] = await db.select({ id: users.id }).from(users).where(eq(users.id, assigneeId)).limit(1)
    if (!target) throw new ApiError(422, 'TICKET_ASSIGNEE_NOT_FOUND', '处理人不存在')
  }

  await db.update(ticketCategories).set({ assigneeId }).where(eq(ticketCategories.id, id))

  await writeAudit(actor, {
    action: 'ticket.category.update',
    targetType: 'ticket_category',
    targetId: id,
    message: `设置类别「${category.name}」的处理人为 ${assigneeId ?? '未指定'}`,
    meta: { assigneeId }
  })

  return listTicketCategoriesAdmin()
}

/** 可被指派为处理人的账号：管理员与超管 */
export async function listTicketAssignees(): Promise<TicketAssigneeDto[]> {
  return db
    .select({ id: users.id, username: users.username, email: users.email })
    .from(users)
    .where(and(inArray(users.roleCode, ['admin', 'superadmin']), ne(users.status, 'disabled')))
    .orderBy(asc(users.username))
}
