import { integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import { bytea } from './bytes'

/**
 * 站点级静态资源（目前只有 Logo）。
 *
 * 为什么单独一张表，而不是复用 ticket_attachments：
 *   - 访问模型相反：附件是私有的（每次读都要鉴权、private + max-age=300），
 *     Logo 必须公开 + 长缓存（首页/登录页/订阅页的每个访客都要读）
 *   - 生命周期相反：附件会堆未认领的孤儿记录，需要 GC；Logo 是单行覆盖，没有孤儿
 *   - 读路径要能只取元信息（sha256 / mime）而不解 TOAST 大字段
 *
 * key 是资源名（'logo'），不是 UUID：同一种资源只有一行，覆盖写即可。
 */
export const siteAssets = pgTable('site_assets', {
  key: text('key').primaryKey(),
  mimeType: text('mime_type').notNull(),
  size: integer('size').notNull(),
  /** 内容哈希：对外 URL 用它做版本号（?v=），换图即换 URL，缓存无需失效 */
  sha256: text('sha256').notNull(),
  data: bytea('data').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
})
