import type { Order, Plan, Subscription } from '@sparrow/contracts'

/**
 * 用户端接口的响应类型（客户端与服务端共用，只含类型，不含 SQL）。
 * 商品 / 订单 / 订阅直接复用 @sparrow/contracts 的结构，接口层保证字段一致。
 */
export type { Order, Plan, Subscription }

export interface AnnouncementView {
  id: string
  title: string
  content: string
  level: 'info' | 'warn' | 'error'
  publishedAt: string
}

export interface OverviewAccount {
  id: string
  username: string
  email: string
  balance: string
}

export interface OverviewQuota {
  used: number
  limit: number
  remaining: number
  percent: number
}

export interface OverviewTraffic {
  todayUsed: number
  monthUsed: number
  upload: number
  download: number
  dailyAverage: number
  estimatedDays: number
}

export interface OverviewData {
  account: OverviewAccount
  subscription: Subscription | null
  quota: OverviewQuota
  devices: { online: number; limit: number }
  traffic: OverviewTraffic
  recentOrders: Order[]
  announcements: AnnouncementView[]
}

export interface TrafficPoint {
  date: string
  upload: number
  download: number
  total: number
}

/* ------------------------------ 个人设置 ------------------------------ */

/* --------------------------------- 工单 ---------------------------------- */

export type TicketStatus = 'open' | 'pending' | 'resolved' | 'closed'

/** 用户提交时可选的类别；isFallback 即「我也不确定是什么问题」 */
export interface TicketCategoryDto {
  id: string
  key: string
  name: string
  description: string | null
  isFallback: boolean
}

export interface TicketMessageDto {
  id: string
  authorType: 'user' | 'admin' | 'system'
  authorName: string | null
  content: string
  /** 内部备注：用户端不会拿到 */
  internal: boolean
  attachments: TicketAttachmentDto[]
  createdAt: string
}

/** 工单附件（截图）：只回元信息，图片本身走 /api/v1/user/ticket-attachments/{id} */
export interface TicketAttachmentDto {
  id: string
  filename: string
  mimeType: string
  size: number
}

export interface TicketSummaryDto {
  id: string
  ticketNo: string
  subject: string
  status: TicketStatus
  categoryId: string | null
  categoryName: string | null
  assigneeId: string | null
  assigneeName: string | null
  lastMessageAt: string
  createdAt: string
}

export interface TicketDetailDto extends TicketSummaryDto {
  messages: TicketMessageDto[]
}

/* ------------------------------- 管理端工单 ------------------------------- */

export interface AdminTicketSummaryDto extends TicketSummaryDto {
  user: { id: string; username: string; email: string }
}

export interface AdminTicketDetailDto extends AdminTicketSummaryDto {
  messages: TicketMessageDto[]
}

export interface AdminTicketCategoryDto extends TicketCategoryDto {
  assigneeId: string | null
  assigneeName: string | null
}

export interface TicketAssigneeDto {
  id: string
  username: string
  email: string
}

/** 当前账号资料；不含 password_hash / twofa_secret */
export interface ProfileDto {
  id: string
  username: string
  email: string
  telegramId: string | null
  roleCode: string
  twoFactorEnabled: boolean
  createdAt: string
  lastLoginAt: string | null
}

/** 我的邀请信息 */
export interface InviteSummaryDto {
  /** 本人的邀请码 */
  code: string
  /** 已成功邀请的人数 */
  invitedCount: number
  /** 邀请人（自己被谁邀请来的），没有则为 null */
  inviter: { id: string; username: string; emailMasked: string } | null
}

/** 我邀请来的人（邮箱打码） */
export interface InvitedUserDto {
  id: string
  username: string
  emailMasked: string
  createdAt: string
}

/** 登录设备；current 标记当前正在使用的会话 */
export interface SessionDto {
  id: string
  ip: string | null
  userAgent: string | null
  current: boolean
  createdAt: string
  lastSeenAt: string
  expiresAt: string
}

/** API Token 列表项：只回前缀，不返回 token_hash */
export interface TokenDto {
  id: string
  name: string
  prefix: string
  scopes: string[]
  createdAt: string
  lastUsedAt: string | null
  expiresAt: string | null
  revokedAt: string | null
}

/** 创建响应：明文 token 只在这里出现一次 */
export interface TokenCreatedDto extends TokenDto {
  token: string
}

/** 可申请的 PAT 权限范围（服务端与创建表单共用） */
export const TOKEN_SCOPES = [
  'profile:read',
  'subscription:read',
  'traffic:read',
  'orders:read'
] as const

export type TokenScope = (typeof TOKEN_SCOPES)[number]

/**
 * MCP 运营凭据可授予的权限点。
 * 刻意不含插件安装、角色权限、设置写、支付/邮件密钥：这些只允许在面板里操作。
 */
export const MCP_SCOPES = [
  'admin:dashboard:read',
  'admin:coupon:read',
  'admin:coupon:write',
  'admin:plan:read',
  'admin:plan:write',
  'admin:plan:delete',
  'admin:order:read',
  'admin:order:write',
  'admin:order:refund',
  'admin:subscription:read',
  'admin:subscription:write',
  'admin:node:read',
  'admin:node:write',
  'admin:node:delete',
  'admin:user:read',
  'admin:user:write',
  'admin:user:balance',
  'admin:ticket:read',
  'admin:ticket:write',
  'admin:log:read',
  'admin:settings:read'
] as const

export type McpScope = (typeof MCP_SCOPES)[number]

/** MCP Token 列表项：只回前缀，不返回 token_hash */
export interface McpTokenDto {
  id: string
  name: string
  prefix: string
  scopes: string[]
  createdAt: string
  lastUsedAt: string | null
  expiresAt: string | null
  revokedAt: string | null
}

/** 创建响应：明文 token 只在这里出现一次 */
export interface McpTokenCreatedDto extends McpTokenDto {
  token: string
}

export interface McpSettingsDto {
  enabled: boolean
}

export type PayMode = 'demo' | 'gateway'

export interface PayResult {
  orderNo: string
  payUrl: string
  /** 重复支付（订单已 paid）时为 true，不会重复开通订阅 */
  idempotent: boolean
  subscriptionId: string | null
  /** demo = 演示网关直接落定；gateway = 已配置渠道（payUrl 仍指向演示支付页） */
  mode: PayMode
  /** mode=gateway 时为渠道 key */
  gateway?: string
}
