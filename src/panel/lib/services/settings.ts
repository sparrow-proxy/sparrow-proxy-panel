import 'server-only'
import type { z } from 'zod'
import { eq, inArray } from 'drizzle-orm'
import { db } from '@/lib/db'
import { settings } from '@/lib/db/schema'
import type { AuditContext } from '@/lib/api/audit'
import { writeAudit } from '@/lib/api/audit'
import { parseJson } from '@/lib/api/admin-ops'
import type { settingsSchema } from '@/lib/api/schemas'
import {
  mergeMailConfig,
  normalizeMailConfig,
  toMailSettingsView,
  type MailSettingsView,
  type StoredMailConfig
} from '@/lib/notify/config'
import type { MailConfig } from '@/lib/notify/types'
import { applyPaymentSettingsPatch, getLegacyPaymentView } from '@/lib/payments'
import type { LegacyPaymentPatch, LegacyPaymentView } from '@/lib/payments'
import { resolveSiteLogoUrl } from './site'

/**
 * 系统设置服务层：按 key 读写 settings 表，缺省值兜底。
 * 邮件密钥（Resend apiKey / SMTP 密码）只回显「是否已设置」，不把明文送回浏览器。
 * 支付渠道已经搬到插件体系（plugins 表），本文件只保留旧设置页的两个开关视图：
 * 读 = 插件 status，写 = 转交给 lib/payments。
 */

export type SettingsPatch = Partial<z.infer<typeof settingsSchema>>

const KEYS = ['site', 'register', 'payment', 'mail', 'ticket'] as const
type SettingsKey = (typeof KEYS)[number]

const DEFAULTS = {
  site: { name: 'Sparrow Panel', logo: '', logoUrl: '', announcement: '', icp: '' },
  register: { open: true, emailVerify: false, giftTrafficGb: 0, inviteRequired: false },
  /**
   * 工单：新工单是否发邮件提醒处理人；没有单独配置处理人的类别 / 未分派时落到这个人
   */
  ticket: { emailNotify: true, defaultAssigneeId: null as string | null }
} as const

type SectionValues = {
  site: { name: string; logo: string; logoUrl: string; announcement: string; icp: string }
  register: { open: boolean; emailVerify: boolean; giftTrafficGb: number; inviteRequired: boolean }
  ticket: { emailNotify: boolean; defaultAssigneeId: string | null }
  payment: LegacyPaymentView
  mail: MailConfig
}

/** 旧设置页仍然按两个开关展示，视图层保持兼容 */
type PaymentView = LegacyPaymentView

type StoredSections = { [K in SettingsKey]: SectionValues[K] }

export interface SettingsView {
  site: SectionValues['site']
  register: SectionValues['register']
  ticket: SectionValues['ticket']
  payment: PaymentView
  mail: MailSettingsView
}

async function readSections(): Promise<StoredSections> {
  const rows = await db
    .select()
    .from(settings)
    .where(inArray(settings.key, [...KEYS]))
  const stored = new Map(rows.map((row) => [row.key, row.value]))

  const site = {
    ...DEFAULTS.site,
    ...(parseJson<Partial<SectionValues['site']>>(stored.get('site')) ?? {})
  }

  return {
    // logoUrl 是派生值（上传件 > 外链），永远以库里现状重算，不信任 settings 里存的旧值
    site: { ...site, logoUrl: await resolveSiteLogoUrl(site.logo) },
    register: {
      ...DEFAULTS.register,
      ...(parseJson<Partial<SectionValues['register']>>(stored.get('register')) ?? {})
    },
    ticket: {
      ...DEFAULTS.ticket,
      ...(parseJson<Partial<SectionValues['ticket']>>(stored.get('ticket')) ?? {})
    },
    // 旧结构 { epayEnabled, stripeEnabled } 的视图：现在等于 plugins.status
    payment: await getLegacyPaymentView(),
    // 旧扁平结构（host/port/username/password）在 normalize 里映射到 smtp
    mail: normalizeMailConfig(parseJson<StoredMailConfig>(stored.get('mail')))
  }
}

function toSettingsView(sections: StoredSections): SettingsView {
  return {
    site: sections.site,
    register: sections.register,
    ticket: sections.ticket,
    payment: sections.payment,
    mail: toMailSettingsView(sections.mail)
  }
}

export async function getSettings(): Promise<SettingsView> {
  return toSettingsView(await readSections())
}

/** 注册策略的轻量读取（注册接口只需要这一个开关） */
export async function getRegisterConfig(): Promise<SectionValues['register']> {
  const rows = await db.select().from(settings).where(eq(settings.key, 'register')).limit(1)
  return {
    ...DEFAULTS.register,
    ...(parseJson<Partial<SectionValues['register']>>(rows[0]?.value) ?? {})
  }
}

/** 工单策略的轻量读取（建单 / 分派时用） */
export async function getTicketConfig(): Promise<SectionValues['ticket']> {
  const rows = await db.select().from(settings).where(eq(settings.key, 'ticket')).limit(1)
  return {
    ...DEFAULTS.ticket,
    ...(parseJson<Partial<SectionValues['ticket']>>(rows[0]?.value) ?? {})
  }
}

/**
 * 服务端内部读取邮件原始配置（含明文密钥）。
 * 仅供 lib/notify 解析 provider 使用，绝不能直接返回给 HTTP 响应。
 */
export async function getMailConfig(): Promise<MailConfig> {
  const rows = await db.select().from(settings).where(eq(settings.key, 'mail')).limit(1)
  return normalizeMailConfig(parseJson<StoredMailConfig>(rows[0]?.value))
}

export async function updateSettings(
  actor: AuditContext,
  patch: SettingsPatch
): Promise<SettingsView> {
  const current = await readSections()
  const next: StoredSections = {
    site: { ...current.site, ...(patch.site ?? {}) },
    register: { ...current.register, ...(patch.register ?? {}) },
    ticket: { ...current.ticket, ...(patch.ticket ?? {}) },
    payment: current.payment,
    // 密钥为空 / 脱敏占位符时保留原值
    mail: mergeMailConfig(current.mail, patch.mail as StoredMailConfig | undefined)
  }

  const updatedKeys = KEYS.filter((key) => patch[key] !== undefined)

  // payment 不再写 settings 表：渠道配置归 plugins.config，启用状态归 plugins.status
  for (const key of updatedKeys) {
    if (key === 'payment') continue
    // logoUrl 是派生值，不落库（否则库里会存一个换图后就过期的地址）
    const value = JSON.stringify(
      key === 'site'
        ? {
            name: next.site.name,
            logo: next.site.logo,
            announcement: next.site.announcement,
            icp: next.site.icp
          }
        : next[key]
    )
    await db
      .insert(settings)
      .values({ key, value, updatedAt: new Date() })
      .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } })
  }

  if (patch.payment !== undefined) {
    next.payment = await applyPaymentSettingsPatch(patch.payment as LegacyPaymentPatch | undefined)
  }

  // 保存后重算 logoUrl（上传件可能在这次请求之前就换过）
  next.site = { ...next.site, logoUrl: await resolveSiteLogoUrl(next.site.logo) }

  await writeAudit(actor, {
    action: 'setting.update',
    targetType: 'settings',
    targetId: updatedKeys.join(','),
    message: `更新系统设置：${updatedKeys.join('、') || '无'}`
  })

  return toSettingsView(next)
}
