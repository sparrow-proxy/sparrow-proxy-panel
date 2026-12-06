import { pgEnum } from 'drizzle-orm/pg-core'

export const userStatusEnum = pgEnum('user_status', ['active', 'disabled', 'pending'])
export const orderStatusEnum = pgEnum('order_status', [
  'pending',
  'paid',
  'cancelled',
  'expired',
  'refunded'
])
export const planTypeEnum = pgEnum('plan_type', ['traffic', 'time', 'bandwidth'])
export const planStatusEnum = pgEnum('plan_status', ['draft', 'active', 'inactive'])
export const subscriptionStatusEnum = pgEnum('subscription_status', [
  'active',
  'paused',
  'expired',
  'cancelled'
])
export const subscriptionFormatEnum = pgEnum('subscription_format', ['v2ray', 'clash', 'singbox'])
export const nodeStatusEnum = pgEnum('node_status', ['online', 'offline', 'maintenance'])
export const nodeProtocolEnum = pgEnum('node_protocol', [
  'vless',
  'vmess',
  'trojan',
  'shadowsocks',
  'hysteria2',
  'tuic'
])
export const nodeNetworkEnum = pgEnum('node_network', ['tcp', 'ws', 'grpc', 'http', 'kcp', 'quic'])
export const tlsModeEnum = pgEnum('tls_mode', ['none', 'tls', 'reality'])
export const pluginTypeEnum = pgEnum('plugin_type', [
  'payment',
  'node_source',
  'subscription',
  'notify',
  'hook',
  'ui',
  // 主题：完整的独立静态站点（不是 CSS 变量），文件在 ${THEME_DIR}/{key}/dist
  'theme'
])
export const pluginStatusEnum = pgEnum('plugin_status', [
  'installed',
  'disabled',
  'error',
  'installing'
])
export const pluginHealthEnum = pgEnum('plugin_health', ['healthy', 'unhealthy', 'unknown'])
export const jobStatusEnum = pgEnum('job_status', ['ok', 'failed', 'timeout', 'skipped', 'running'])
export const logLevelEnum = pgEnum('log_level', ['info', 'warn', 'error'])
export const actorTypeEnum = pgEnum('actor_type', ['user', 'agent', 'plugin', 'system'])

/** 工单状态：open=待处理 pending=待用户回复 resolved=已解决 closed=已关闭 */
export const ticketStatusEnum = pgEnum('ticket_status', ['open', 'pending', 'resolved', 'closed'])
/** 工单消息作者：用户 / 管理员 / 系统 */
export const ticketAuthorTypeEnum = pgEnum('ticket_author_type', ['user', 'admin', 'system'])
