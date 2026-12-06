import { customType } from 'drizzle-orm/pg-core'

/**
 * bytea：二进制内容直接存库，部署不需要额外挂载数据卷
 * （panel 容器在 compose 里没有 volumes，/app 对 nextjs 只读，落盘会在重建后丢文件）。
 *
 * ⚠️ drizzle-kit 0.31 的 pgNativeTypes 里没有 bytea，生成的 SQL 会写成
 * `"data" "bytea"`（带引号、非法）。每次新增 bytea 列的迁移都需要手工去掉引号。
 */
export const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea'
  }
})
