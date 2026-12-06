import 'server-only'
import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { z } from 'zod'
import { ApiError } from '@/lib/api/response'
import type { ticketCreateSchema, ticketReplySchema } from '@/lib/api/schemas'
import type {
  TicketCategoryDto,
  TicketDetailDto,
  TicketMessageDto,
  TicketSummaryDto
} from '@/lib/api/types'
import { db } from '@/lib/db'
import { systemCounters, ticketCategories, ticketMessages, tickets, users } from '@/lib/db/schema'
import { resolveMailProvider, sendMail } from '@/lib/notify'
import { buildTicketCreatedMessage } from '@/lib/services/mail'
import { getTicketConfig } from '@/lib/services/settings'
import { attachmentsByMessageIds, bindAttachments } from '@/lib/services/ticket-attachments'
import { siteUrl } from '@/lib/site-origin'

/**
 * 工单服务层（用户端 + 管理端共用读模型）。
 *
 * 分派规则：类别上配了处理人就用它，否则用「工单设置」里的默认处理人，
 * 都没有就留空（管理端列表里会显示「未分派」，管理员手动指派）。
 */

export type TicketCreateInput = z.infer<typeof ticketCreateSchema>
export type TicketReplyInput = z.infer<typeof ticketReplySchema>

const assignee = alias(users, 'assignee')

export function toMessageDto(
  row: typeof ticketMessages.$inferSelect,
  attachments: TicketMessageDto['attachments'] = []
): TicketMessageDto {
  return {
    id: row.id,
    authorType: row.authorType,
    authorName: row.authorName,
    content: row.content,
    internal: row.internal,
    attachments,
    createdAt: row.createdAt.toISOString()
  }
}

const listColumns = {
  id: tickets.id,
  ticketNo: tickets.ticketNo,
  subject: tickets.subject,
  status: tickets.status,
  categoryId: tickets.categoryId,
  categoryName: ticketCategories.name,
  assigneeId: tickets.assigneeId,
  assigneeName: assignee.username,
  lastMessageAt: tickets.lastMessageAt,
  createdAt: tickets.createdAt
}

type ListRow = {
  id: string
  ticketNo: string
  subject: string
  status: TicketSummaryDto['status']
  categoryId: string | null
  categoryName: string | null
  assigneeId: string | null
  assigneeName: string | null
  lastMessageAt: Date
  createdAt: Date
}

export function toSummaryDto(row: ListRow): TicketSummaryDto {
  return {
    id: row.id,
    ticketNo: row.ticketNo,
    subject: row.subject,
    status: row.status,
    categoryId: row.categoryId,
    categoryName: row.categoryName,
    assigneeId: row.assigneeId,
    assigneeName: row.assigneeName,
    lastMessageAt: row.lastMessageAt.toISOString(),
    createdAt: row.createdAt.toISOString()
  }
}

/** 用户提交时可选的问题类别（含兜底类别「不确定」） */
export async function listTicketCategories(): Promise<TicketCategoryDto[]> {
  const rows = await db
    .select()
    .from(ticketCategories)
    .orderBy(asc(ticketCategories.sort), asc(ticketCategories.name))

  return rows.map((row) => ({
    id: row.id,
    key: row.key,
    name: row.name,
    description: row.description,
    isFallback: row.isFallback
  }))
}

/** 工单号：TK + 6 位全局自增，用 system_counters 原子递增 */
async function nextTicketNo(tx: Parameters<Parameters<typeof db.transaction>[0]>[0]): Promise<string> {
  const [row] = await tx
    .insert(systemCounters)
    .values({ key: 'ticket_no', value: 1 })
    .onConflictDoUpdate({
      target: systemCounters.key,
      set: { value: sql`${systemCounters.value} + 1`, updatedAt: new Date() }
    })
    .returning({ value: systemCounters.value })

  return `TK${String(row?.value ?? 1).padStart(6, '0')}`
}

/** 按「类别处理人 → 默认处理人」解析自动分派人 */
async function resolveAssignee(categoryId: string | null): Promise<string | null> {
  if (categoryId) {
    const [category] = await db
      .select({ assigneeId: ticketCategories.assigneeId })
      .from(ticketCategories)
      .where(eq(ticketCategories.id, categoryId))
      .limit(1)
    if (!category) throw new ApiError(422, 'TICKET_CATEGORY_NOT_FOUND', '问题类别不存在')
    if (category.assigneeId) return category.assigneeId
  }

  const config = await getTicketConfig()
  return config.defaultAssigneeId ?? null
}

export interface CreateTicketResult {
  ticket: TicketDetailDto
  /** 需要发提醒邮件时由调用方投递，service 不直接依赖邮件 provider */
  notify: {
    assigneeId: string
    assigneeEmail: string
    assigneeName: string
    categoryName: string
    fromUser: string
  } | null
}

export async function createTicket(
  user: { id: string; username: string; email: string },
  input: TicketCreateInput
): Promise<CreateTicketResult> {
  const assigneeId = await resolveAssignee(input.categoryId)

  const ticket = await db.transaction(async (tx) => {
    const ticketNo = await nextTicketNo(tx)
    const [row] = await tx
      .insert(tickets)
      .values({
        ticketNo,
        userId: user.id,
        categoryId: input.categoryId,
        subject: input.subject,
        status: 'open',
        assigneeId
      })
      .returning()

    const [message] = await tx
      .insert(ticketMessages)
      .values({
        ticketId: row.id,
        authorType: 'user',
        authorId: user.id,
        authorName: user.username,
        content: input.content
      })
      .returning({ id: ticketMessages.id })

    await bindAttachments(tx, input.attachmentIds, {
      uploaderId: user.id,
      ticketId: row.id,
      messageId: message.id
    })

    return row
  })

  const detail = await getTicketById(ticket.id)
  const target = assigneeId ? await resolveNotifyTarget(assigneeId) : null
  const notify = target
    ? {
        ...target,
        categoryName: detail.categoryName ?? '未分类',
        fromUser: `${user.username}（${user.email}）`
      }
    : null

  return { ticket: detail, notify }
}

async function resolveNotifyTarget(userId: string) {
  const [row] = await db
    .select({ id: users.id, email: users.email, username: users.username, status: users.status })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  if (!row || row.status === 'disabled') return null
  return { assigneeId: row.id, assigneeEmail: row.email, assigneeName: row.username }
}

/** 用户端：我的工单列表 */
export async function listMyTickets(
  userId: string,
  filters: { status?: string; page: number; pageSize: number }
): Promise<{ items: TicketSummaryDto[]; total: number }> {
  const conditions = [eq(tickets.userId, userId)]
  if (filters.status && filters.status !== 'all') {
    conditions.push(eq(tickets.status, filters.status as TicketSummaryDto['status']))
  }
  const where = and(...conditions)

  const rows = await db
    .select(listColumns)
    .from(tickets)
    .leftJoin(ticketCategories, eq(ticketCategories.id, tickets.categoryId))
    .leftJoin(assignee, eq(assignee.id, tickets.assigneeId))
    .where(where)
    .orderBy(desc(tickets.lastMessageAt))
    .limit(filters.pageSize)
    .offset((filters.page - 1) * filters.pageSize)

  const [count] = await db.select({ total: sql<string>`count(*)` }).from(tickets).where(where)

  return { items: rows.map(toSummaryDto), total: Number(count?.total ?? 0) }
}

/** 工单详情（内部用；含归属用户，对外 DTO 会剥掉） */
export interface TicketRecord extends TicketDetailDto {
  userId: string
}

/** 去掉内部字段 userId，得到可直接返回给前端的 DTO */
export function withoutOwner(record: TicketRecord): TicketDetailDto {
  const copy: Record<string, unknown> = { ...record }
  delete copy.userId
  return copy as unknown as TicketDetailDto
}

/** 工单详情（不区分端；是否可见由调用方校验归属） */
export async function getTicketById(id: string): Promise<TicketRecord> {
  const [row] = await db
    .select({ ...listColumns, userId: tickets.userId })
    .from(tickets)
    .leftJoin(ticketCategories, eq(ticketCategories.id, tickets.categoryId))
    .leftJoin(assignee, eq(assignee.id, tickets.assigneeId))
    .where(eq(tickets.id, id))
    .limit(1)

  if (!row) throw new ApiError(404, 'TICKET_NOT_FOUND', '工单不存在')

  const messages = await db
    .select()
    .from(ticketMessages)
    .where(eq(ticketMessages.ticketId, id))
    .orderBy(asc(ticketMessages.createdAt))

  const attachments = await attachmentsByMessageIds(messages.map((message) => message.id))

  return {
    ...toSummaryDto(row),
    userId: row.userId,
    messages: messages.map((message) => toMessageDto(message, attachments.get(message.id) ?? []))
  }
}

/** 用户端：只能看自己的工单；内部备注不返回 */
export async function getMyTicket(userId: string, id: string): Promise<TicketDetailDto> {
  const detail = await getTicketById(id)
  if (detail.userId !== userId) throw new ApiError(404, 'TICKET_NOT_FOUND', '工单不存在')
  const dto = withoutOwner(detail)
  return {
    ...dto,
    messages: dto.messages.filter((message) => !message.internal)
  }
}

/** 用户回复：工单回到「待处理」，管理员需要再次跟进 */
export async function replyMyTicket(
  user: { id: string; username: string },
  id: string,
  input: TicketReplyInput
): Promise<TicketDetailDto> {
  const detail = await getTicketById(id)
  if (detail.userId !== user.id) throw new ApiError(404, 'TICKET_NOT_FOUND', '工单不存在')
  if (detail.status === 'closed') {
    throw new ApiError(422, 'TICKET_CLOSED', '工单已关闭，如需继续沟通请新建工单')
  }

  await db.transaction(async (tx) => {
    const [message] = await tx
      .insert(ticketMessages)
      .values({
        ticketId: id,
        authorType: 'user',
        authorId: user.id,
        authorName: user.username,
        content: input.content,
        internal: false
      })
      .returning({ id: ticketMessages.id })

    await bindAttachments(tx, input.attachmentIds, {
      uploaderId: user.id,
      ticketId: id,
      messageId: message.id
    })

    await tx
      .update(tickets)
      .set({ status: 'open', lastMessageAt: new Date(), updatedAt: new Date() })
      .where(eq(tickets.id, id))
  })

  return getMyTicket(user.id, id)
}

/** 用户关闭自己的工单 */
export async function closeMyTicket(userId: string, id: string): Promise<TicketDetailDto> {
  const detail = await getTicketById(id)
  if (detail.userId !== userId) throw new ApiError(404, 'TICKET_NOT_FOUND', '工单不存在')

  await db
    .update(tickets)
    .set({ status: 'closed', closedAt: new Date(), updatedAt: new Date() })
    .where(eq(tickets.id, id))

  return getMyTicket(userId, id)
}

/** 管理端关键词搜索：单号 / 标题 / 内容 / 用户邮箱 */
export function ticketSearchCondition(keyword: string) {
  const like = `%${keyword}%`
  return or(
    ilike(tickets.ticketNo, like),
    ilike(tickets.subject, like),
    ilike(users.email, like),
    ilike(users.username, like)
  )
}

/**
 * 新工单邮件提醒。
 * 开关关闭、没有分派人、邮件未配置、发信失败都不应影响建单，统一吞掉并打日志。
 */
export async function sendTicketCreatedNotice(input: {
  notify: NonNullable<CreateTicketResult['notify']>
  ticketNo: string
  subject: string
  content: string
}) {
  const config = await getTicketConfig()
  if (!config.emailNotify) return

  const provider = await resolveMailProvider()
  if (!provider) return

  try {
    await sendMail(
      buildTicketCreatedMessage({
        to: input.notify.assigneeEmail,
        assigneeName: input.notify.assigneeName,
        ticketNo: input.ticketNo,
        subject: input.subject,
        categoryName: input.notify.categoryName,
        fromUser: input.notify.fromUser,
        content: input.content,
        url: siteUrl('/admin/tickets')
      }),
      provider
    )
  } catch (error) {
    console.error('[ticket] 新工单提醒邮件发送失败', error)
  }
}
