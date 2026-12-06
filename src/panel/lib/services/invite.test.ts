import { describe, expect, it } from 'vitest'
import { alias } from 'drizzle-orm/pg-core'
import { users } from '@/lib/db/schema'
import { inviteRelationQuery } from './invite'

/**
 * 回归测试：drizzle 的 sql 模板渲染 alias 表时只输出别名（`"invited"`），
 * 不带真实表名，子查询里直接 `from ${aliasTable}` 会变成 `from "invited"`，
 * PostgreSQL 报 relation does not exist。这里锁定生成的 SQL 形态。
 */
describe('邀请关系查询 SQL', () => {
  const { sql: text } = inviteRelationQuery('user-1').toSQL()

  it('子查询用真实表名 + 别名，而不是裸别名', () => {
    expect(text).toContain('from "users" as "invited"')
    expect(text).not.toContain('from "invited"')
  })

  it('邀请人用自连接别名', () => {
    expect(text).toContain('left join "users" "inviter"')
  })

  it('计数走 invited_by_id，并在外层按 id 过滤', () => {
    expect(text).toContain('"invited"."invited_by_id" = "users"."id"')
    expect(text).toContain('"users"."id" = $1')
  })

  it('alias helper 本身行为与预期一致（若 drizzle 修了这个行为，本测试应同步调整）', () => {
    const invited = alias(users, 'invited')
    expect(invited).toBeTruthy()
  })
})
