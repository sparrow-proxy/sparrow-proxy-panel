import { sql } from 'drizzle-orm'
import {
  boolean,
  customType,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid
} from 'drizzle-orm/pg-core'
import { ticketAuthorTypeEnum, ticketStatusEnum } from './enums'
import { users } from './identity'

/**
 * bytea：截图直接存库，部署不需要额外挂载数据卷（容器里 /app 对 nextjs 只读）。
 *
 * 注意：drizzle-kit 0.31 的 pgNativeTypes 里没有 bytea，生成的 SQL 会写成
 * `"data" "bytea"`（带引号、非法）。每次新增 bytea 列的迁移都需要手工去掉引号。
 */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea'
  }
})

/**
 * 工单：用户提问 → 自动分派处理人 → 双方在同一个会话里往来。
 *
 * 分类（ticket_categories）既是用户提交时选的「问题类别」，
 * 也是自动分派规则的载体：每个类别配一个处理人，新工单直接落到这个人头上。
 * 其中恰好有一个 is_fallback 类别（「我也不确定是什么问题」），
 * 用户不知道该选什么时就选它；它没有配置处理人时回落到全局默认处理人。
 */

export const ticketCategories = pgTable(
  'ticket_categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** 稳定的程序标识（account / billing / other …），改名不影响逻辑 */
    key: text('key').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    /** 该类别新工单的自动分派处理人 */
    assigneeId: uuid('assignee_id').references(() => users.id, { onDelete: 'set null' }),
    /** 兜底类别：不可删除，用户不确定问题时选它 */
    isFallback: boolean('is_fallback').notNull().default(false),
    sort: integer('sort').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('ticket_categories_key_idx').on(table.key),
    // 只允许一个兜底类别
    uniqueIndex('ticket_categories_fallback_idx')
      .on(table.isFallback)
      .where(sql`${table.isFallback} = true`),
    index('ticket_categories_sort_idx').on(table.sort)
  ]
)

export const tickets = pgTable(
  'tickets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** 对外单号，如 TK000123 */
    ticketNo: text('ticket_no').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    categoryId: uuid('category_id').references(() => ticketCategories.id, { onDelete: 'set null' }),
    subject: text('subject').notNull(),
    status: ticketStatusEnum('status').notNull().default('open'),
    /** 处理人：创建时按类别自动分派，管理员可改 */
    assigneeId: uuid('assignee_id').references(() => users.id, { onDelete: 'set null' }),
    lastMessageAt: timestamp('last_message_at', { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('tickets_ticket_no_idx').on(table.ticketNo),
    index('tickets_user_idx').on(table.userId),
    index('tickets_status_idx').on(table.status),
    index('tickets_assignee_idx').on(table.assigneeId),
    index('tickets_last_message_idx').on(table.lastMessageAt)
  ]
)

export const ticketMessages = pgTable(
  'ticket_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ticketId: uuid('ticket_id')
      .notNull()
      .references(() => tickets.id, { onDelete: 'cascade' }),
    authorType: ticketAuthorTypeEnum('author_type').notNull(),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    /** 冗余作者名：账号删除后历史消息仍可读 */
    authorName: text('author_name'),
    content: text('content').notNull(),
    /** 内部备注：仅管理员可见，用户端接口不返回 */
    internal: boolean('internal').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [index('ticket_messages_ticket_idx').on(table.ticketId, table.createdAt)]
)

/**
 * 工单附件（截图）。
 *
 * 存库而不是存盘：面板容器没有持久化数据卷，且 /app 对运行用户只读，
 * 落盘会在重启/重建后丢文件。截图一般几百 KB，bytea 足够。
 *
 * 上传后先不绑定（message_id / ticket_id 为空），建单/回复时凭 attachmentIds 认领；
 * 未被认领的记录不会出现在任何接口里。
 */
export const ticketAttachments = pgTable(
  'ticket_attachments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ticketId: uuid('ticket_id').references(() => tickets.id, { onDelete: 'cascade' }),
    messageId: uuid('message_id').references(() => ticketMessages.id, { onDelete: 'cascade' }),
    uploaderId: uuid('uploader_id').references(() => users.id, { onDelete: 'set null' }),
    filename: text('filename').notNull(),
    mimeType: text('mime_type').notNull(),
    size: integer('size').notNull(),
    data: bytea('data').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('ticket_attachments_message_idx').on(table.messageId),
    index('ticket_attachments_ticket_idx').on(table.ticketId)
  ]
)
