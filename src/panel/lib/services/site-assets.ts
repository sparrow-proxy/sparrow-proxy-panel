import 'server-only'
import { ApiError } from '@/lib/api/response'
import { writeAudit, type AuditContext } from '@/lib/api/audit'
import { siteAssetStore } from '@/lib/storage/pg'

/**
 * 站点级静态资源（目前只有 Logo）。
 *
 * 与工单附件的区别：Logo 是**公开**资源，必须能被未登录访客拿到，
 * 所以走单独的公开路由 + 长缓存；不能复用 ticketAttachments 那套鉴权读法。
 */

export const LOGO_ASSET_KEY = 'logo'

/** Logo 是站点门面，2 MB 足够放 4K PNG；比附件上限（5 MB）低，公开接口少吸点带宽 */
export const MAX_LOGO_BYTES = 2 * 1024 * 1024

/**
 * 允许的类型靠**文件头魔数**判定，不信客户端给的 `file.type`：
 * 声明成 image/png 的 HTML 也能被浏览器按 nosniff 之外的路径执行，公开接口必须挡掉。
 *
 * 不收 SVG：SVG 可以内嵌 <script>，而 Logo 是被原样返回给所有访客的，
 * 需要 SVG 的站点继续用「外链」字段（外链由管理员自己负责内容）。
 */
const LOGO_KINDS: { mimeType: string; matches: (data: Buffer) => boolean }[] = [
  {
    mimeType: 'image/png',
    matches: (data) =>
      data.length >= 8 &&
      data[0] === 0x89 &&
      data[1] === 0x50 &&
      data[2] === 0x4e &&
      data[3] === 0x47 &&
      data[4] === 0x0d &&
      data[5] === 0x0a &&
      data[6] === 0x1a &&
      data[7] === 0x0a
  },
  {
    // RIFF....WEBP
    mimeType: 'image/webp',
    matches: (data) =>
      data.length >= 12 &&
      data.toString('ascii', 0, 4) === 'RIFF' &&
      data.toString('ascii', 8, 12) === 'WEBP'
  },
  {
    // ICO 目录头：00 00 01 00
    mimeType: 'image/x-icon',
    matches: (data) =>
      data.length >= 4 && data[0] === 0x00 && data[1] === 0x00 && data[2] === 0x01 && data[3] === 0x00
  }
]

/** 按魔数识别；识别不了返回 null，由调用方报 422 */
export function sniffLogoMime(data: Buffer): string | null {
  return LOGO_KINDS.find((kind) => kind.matches(data))?.mimeType ?? null
}

export interface SiteLogoMeta {
  mimeType: string
  size: number
  sha256: string
  updatedAt: string
}

export interface SiteLogoContent extends SiteLogoMeta {
  data: Buffer
}

/** 对外地址：带内容哈希做版本号，换图即换 URL，可以安全地 immutable 缓存一年 */
export function siteLogoHref(meta: { sha256: string }): string {
  return `/api/v1/public/site/logo?v=${meta.sha256.slice(0, 16)}`
}

function toMeta(meta: { mimeType: string; size: number; sha256: string; updatedAt: Date }): SiteLogoMeta {
  return {
    mimeType: meta.mimeType,
    size: meta.size,
    sha256: meta.sha256,
    updatedAt: meta.updatedAt.toISOString()
  }
}

export async function getSiteLogoMeta(): Promise<SiteLogoMeta | null> {
  const meta = await siteAssetStore.stat(LOGO_ASSET_KEY)
  return meta ? toMeta(meta) : null
}

export async function getSiteLogoContent(): Promise<SiteLogoContent | null> {
  const blob = await siteAssetStore.get(LOGO_ASSET_KEY)
  if (!blob) return null
  return { ...toMeta(blob), data: blob.data }
}

/** 上传/替换 Logo。类型与大小都在这里收口，route 只负责取 file。 */
export async function saveSiteLogo(
  actor: AuditContext,
  input: { filename: string; data: Buffer }
): Promise<SiteLogoMeta> {
  const { data } = input

  if (data.byteLength === 0) {
    throw new ApiError(422, 'LOGO_EMPTY', 'Logo 文件为空')
  }
  if (data.byteLength > MAX_LOGO_BYTES) {
    throw new ApiError(422, 'LOGO_TOO_LARGE', `Logo 不能超过 ${MAX_LOGO_BYTES / 1024 / 1024} MB`)
  }

  const mimeType = sniffLogoMime(data)
  if (!mimeType) {
    throw new ApiError(422, 'LOGO_TYPE_INVALID', '只支持 PNG / WebP / ICO；SVG 请用外链')
  }

  const meta = toMeta(await siteAssetStore.put(LOGO_ASSET_KEY, { mimeType, data }))

  await writeAudit(actor, {
    action: 'setting.logo.update',
    targetType: 'settings',
    targetId: LOGO_ASSET_KEY,
    message: '更新站点 Logo',
    meta: { mimeType, size: meta.size, sha256: meta.sha256 }
  })

  return meta
}

export async function deleteSiteLogo(actor: AuditContext): Promise<void> {
  const removed = await siteAssetStore.delete(LOGO_ASSET_KEY)
  if (!removed) return

  await writeAudit(actor, {
    action: 'setting.logo.delete',
    targetType: 'settings',
    targetId: LOGO_ASSET_KEY,
    message: '清除站点 Logo'
  })
}
