import 'server-only'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { announcements, settings } from '@/lib/db/schema'
import { getSiteLogoMeta, siteLogoHref } from './site-assets'

export interface SiteAnnouncement {
  id: string
  title: string
  content: string
  level: 'info' | 'warn' | 'error'
  publishedAt: string
}

export interface SiteConfig {
  name: string
  /** 管理员填的外链（可为空）；上传的 Logo 优先于它 */
  logo: string
  /** 实际用于 <img src> 的地址：上传件 > 外链 > 空串（空串表示用内置品牌图标） */
  logoUrl: string
  icp: string
  /** settings.site.announcement 里的一行公告 */
  announcement: string
  registerOpen: boolean
  /** 仅邀请码注册：注册页据此把邀请码变成必填 */
  inviteRequired: boolean
  announcements: SiteAnnouncement[]
}

export interface PanelStatus {
  status: 'ok' | 'degraded'
  uptimeSeconds: number
  nodes: { total: number; online: number }
  timestamp: string
}

function parseJson(value: string | undefined): Record<string, unknown> {
  if (!value) return {}
  try {
    const parsed = JSON.parse(value)
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function asString(value: unknown, fallback = '') {
  return typeof value === 'string' ? value : fallback
}

function asBoolean(value: unknown, fallback: boolean) {
  return typeof value === 'boolean' ? value : fallback
}

/**
 * 站点 Logo 实际地址：上传的优先，其次管理员填的外链，都没有返回空串。
 * 上传件走内容哈希 URL（?v=），换图即换地址，浏览器不会用旧缓存。
 */
export async function resolveSiteLogoUrl(external: string): Promise<string> {
  const meta = await getSiteLogoMeta()
  return meta ? siteLogoHref(meta) : external
}

/** 站点配置 + 已发布公告（公告表为空时退回 settings 里的一行公告） */
export async function getSiteConfig(): Promise<SiteConfig> {
  const rows = await db
    .select({ key: settings.key, value: settings.value })
    .from(settings)
    .where(inArray(settings.key, ['site', 'register']))

  const byKey = new Map(rows.map((row) => [row.key, row.value]))
  const site = parseJson(byKey.get('site'))
  const register = parseJson(byKey.get('register'))

  const published = await db
    .select({
      id: announcements.id,
      title: announcements.title,
      content: announcements.content,
      level: announcements.level,
      publishedAt: announcements.publishedAt
    })
    .from(announcements)
    .where(and(eq(announcements.status, 'published'), eq(announcements.scope, 'global')))
    .orderBy(desc(announcements.publishedAt))
    .limit(5)

  const list: SiteAnnouncement[] = published.map((item) => ({
    id: item.id,
    title: item.title,
    content: item.content,
    level: item.level,
    publishedAt: item.publishedAt.toISOString()
  }))

  const inline = asString(site.announcement)
  if (list.length === 0 && inline) {
    list.push({
      id: 'site-announcement',
      title: '站点公告',
      content: inline,
      level: 'info',
      publishedAt: new Date().toISOString()
    })
  }

  return {
    name: asString(site.name, 'Sparrow Panel'),
    logo: asString(site.logo),
    logoUrl: await resolveSiteLogoUrl(asString(site.logo)),
    icp: asString(site.icp),
    announcement: inline,
    registerOpen: asBoolean(register.open, true),
    inviteRequired: asBoolean(register.inviteRequired, false),
    announcements: list
  }
}

/**
 * 只取 Logo 地址，供布局/侧边栏使用。
 *
 * 和 getSiteName 一样：取不到就返回空串，让调用方回落到内置品牌图标，
 * 不因为数据库抖动把整页渲染打挂。
 */
export async function getSiteLogoUrl(): Promise<string> {
  try {
    const [row] = await db
      .select({ value: settings.value })
      .from(settings)
      .where(eq(settings.key, 'site'))
      .limit(1)
    return await resolveSiteLogoUrl(asString(parseJson(row?.value).logo))
  } catch {
    return ''
  }
}

/**
 * 只取站点名。订阅下载文件名要用它，没必要为了一个字符串把公告也查一遍。
 * 取不到时回落到默认名，不抛错。
 */
export async function getSiteName(): Promise<string> {
  try {
    const [row] = await db
      .select({ value: settings.value })
      .from(settings)
      .where(eq(settings.key, 'site'))
      .limit(1)
    return asString(parseJson(row?.value).name, 'Sparrow Panel')
  } catch {
    return 'Sparrow Panel'
  }
}

/** 探活用：面板存活 + 节点在线数；数据库不可用时不抛错，降级为 degraded */
export async function getPanelStatus(): Promise<PanelStatus> {
  const base = {
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString()
  }

  try {
    const { rows } = await db.execute(sql`
      select
        (select count(*) from nodes) as total,
        (select count(*) from nodes where status = 'online') as online
    `)
    const row = (rows[0] ?? {}) as Record<string, unknown>
    return {
      status: 'ok',
      ...base,
      nodes: { total: Number(row.total ?? 0), online: Number(row.online ?? 0) }
    }
  } catch (error) {
    console.error('[public/status] database unavailable', error)
    return { status: 'degraded', ...base, nodes: { total: 0, online: 0 } }
  }
}
