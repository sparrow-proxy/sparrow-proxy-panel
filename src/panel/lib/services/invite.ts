import 'server-only'
import { desc, eq, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { db } from '@/lib/db'
import { users } from '@/lib/db/schema'
import { generateInviteCode } from '@/lib/invite/code'

/**
 * 邀请域服务层。
 *
 * 模型刻意保持最简：一个用户一个邀请码（`users.invite_code`），
 * 邀请关系存在被邀请人身上（`users.invited_by_id`）。没有独立的 invites 表，
 * 因此没有次数上限 / 过期时间——需要这些能力时再拆表。
 *
 * 邀请码在用户创建时就生成，这里只提供「兜底补齐」（历史数据 / 异常缺失）
 * 与查询，不做「用户主动重置」：重置会让已经发出去的邀请链接失效。
 */

export interface InviteSummary {
  /** 本人的邀请码 */
  code: string
  /** 已成功邀请的人数 */
  invitedCount: number
  /** 邀请人（自己被谁邀请来的），没有则为 null */
  inviter: { id: string; username: string; emailMasked: string } | null
}

export interface InvitedUserItem {
  id: string
  username: string
  emailMasked: string
  createdAt: string
}

export interface AdminInviteRelation {
  /** 本人的邀请码 */
  code: string
  /** 邀请人（管理端看完整邮箱） */
  inviter: { id: string; username: string; email: string } | null
  invitedCount: number
}

/** 邮箱打码：a***@example.com，避免用户端看到被邀请人的完整邮箱 */
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@')
  if (!local || !domain) return '***'
  return `${local.slice(0, 1)}***@${domain}`
}

/** 兜底补齐邀请码：并发下靠 where 条件保证只有一个写入生效 */
async function ensureInviteCode(userId: string): Promise<string> {
  const [row] = await db
    .select({ inviteCode: users.inviteCode })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  if (!row) throw new Error('[invite] 用户不存在')
  if (row.inviteCode) return row.inviteCode

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const updated = await db
      .update(users)
      .set({ inviteCode: generateInviteCode() })
      .where(sql`${users.id} = ${userId} and (${users.inviteCode} is null or ${users.inviteCode} = '')`)
      .returning({ inviteCode: users.inviteCode })
    if (updated[0]?.inviteCode) return updated[0].inviteCode
  }

  throw new Error('[invite] 无法为用户生成唯一邀请码')
}

interface InviterRow {
  inviterId: string | null
  inviterUsername: string | null
  inviterEmail: string | null
  invitedCount: number
}

/**
 * 「我的邀请人 + 我邀请了多少人」的查询。
 * 单独导出是为了让测试能校验生成的 SQL（别名表在 sql 模板里容易渲染错）。
 */
export function inviteRelationQuery(userId: string) {
  const inviter = alias(users, 'inviter')
  const invited = alias(users, 'invited')

  return db
    .select({
      inviterId: users.invitedById,
      inviterUsername: inviter.username,
      inviterEmail: inviter.email,
      // 子查询里必须显式写真实表名：sql 模板渲染 alias 时只输出别名，
      // 写成 from ${invited} 会变成 from "invited" 而报 relation does not exist
      invitedCount: sql<number>`(
        select count(*)::int
        from ${users} as ${invited}
        where ${invited.invitedById} = ${users.id}
      )`
    })
    .from(users)
    .leftJoin(inviter, eq(inviter.id, users.invitedById))
    .where(eq(users.id, userId))
    .limit(1)
}

/** 一次查完「我的邀请人 + 我邀请了多少人」 */
async function selectInviter(userId: string): Promise<InviterRow> {
  const [row] = await inviteRelationQuery(userId)

  return {
    inviterId: row?.inviterId ?? null,
    inviterUsername: row?.inviterUsername ?? null,
    inviterEmail: row?.inviterEmail ?? null,
    invitedCount: Number(row?.invitedCount ?? 0)
  }
}

/** 用户端：我的邀请码 + 邀请人 + 已邀请人数 */
export async function getInviteSummary(userId: string): Promise<InviteSummary> {
  const code = await ensureInviteCode(userId)
  const me = await selectInviter(userId)

  return {
    code,
    invitedCount: me.invitedCount,
    inviter: me.inviterId
      ? {
          id: me.inviterId,
          username: me.inviterUsername ?? '未知用户',
          emailMasked: maskEmail(me.inviterEmail ?? '')
        }
      : null
  }
}

/** 用户端：我邀请来的人（邮箱打码） */
export async function listInvitedUsers(userId: string): Promise<InvitedUserItem[]> {
  const rows = await db
    .select({ id: users.id, username: users.username, email: users.email, createdAt: users.createdAt })
    .from(users)
    .where(eq(users.invitedById, userId))
    .orderBy(desc(users.createdAt))
    .limit(100)

  return rows.map((row) => ({
    id: row.id,
    username: row.username,
    emailMasked: maskEmail(row.email),
    createdAt: row.createdAt.toISOString()
  }))
}

/** 管理端：某个用户的邀请码、邀请人（完整邮箱）与邀请人数 */
export async function getAdminInviteRelation(userId: string): Promise<AdminInviteRelation> {
  const code = await ensureInviteCode(userId)
  const me = await selectInviter(userId)

  return {
    code,
    inviter: me.inviterId
      ? {
          id: me.inviterId,
          username: me.inviterUsername ?? '未知用户',
          email: me.inviterEmail ?? ''
        }
      : null,
    invitedCount: me.invitedCount
  }
}
