import 'server-only'
import { createHash } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { siteAssets } from '@/lib/db/schema'
import type { BlobInput, BlobMeta, BlobStore, StoredBlob } from './types'

/**
 * `site_assets` 表上的 BlobStore 实现。
 *
 * 只投影需要的列，永远不写 `select()` 全列：`data` 是 TOAST 列，
 * 一旦出现在 select 里就会被解压并读取，元信息查询会白读整个图片。
 */
const META_COLUMNS = {
  key: siteAssets.key,
  mimeType: siteAssets.mimeType,
  size: siteAssets.size,
  sha256: siteAssets.sha256,
  updatedAt: siteAssets.updatedAt
}

function hashOf(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

export const siteAssetStore: BlobStore = {
  async put(key: string, input: BlobInput): Promise<BlobMeta> {
    const sha256 = hashOf(input.data)
    const size = input.data.byteLength

    const [row] = await db
      .insert(siteAssets)
      .values({
        key,
        mimeType: input.mimeType,
        size,
        sha256,
        data: input.data,
        updatedAt: new Date()
      })
      .onConflictDoUpdate({
        target: siteAssets.key,
        set: {
          mimeType: input.mimeType,
          size,
          sha256,
          data: input.data,
          updatedAt: new Date()
        }
      })
      .returning(META_COLUMNS)

    return row
  },

  async get(key: string): Promise<StoredBlob | null> {
    const [row] = await db
      .select({ ...META_COLUMNS, data: siteAssets.data })
      .from(siteAssets)
      .where(eq(siteAssets.key, key))
      .limit(1)

    return row ?? null
  },

  async stat(key: string): Promise<BlobMeta | null> {
    const [row] = await db
      .select(META_COLUMNS)
      .from(siteAssets)
      .where(eq(siteAssets.key, key))
      .limit(1)

    return row ?? null
  },

  async delete(key: string): Promise<boolean> {
    const rows = await db.delete(siteAssets).where(eq(siteAssets.key, key)).returning({ key: siteAssets.key })
    return rows.length > 0
  }
}
