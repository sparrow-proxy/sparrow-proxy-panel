import { ApiError, clientIp, noContent, ok, route } from '@/lib/api/response'
import { requireApiSession } from '@/lib/auth/guard'
import { MAX_LOGO_BYTES, deleteSiteLogo, saveSiteLogo } from '@/lib/services/site-assets'

/**
 * 站点 Logo 上传 / 清除。
 *
 * multipart/form-data，字段名 file；类型与大小在 service 层按文件头魔数校验，
 * 这里只做「有没有文件」和超限的早期拒绝（避免把超大 body 读进内存）。
 */
export const POST = route(async (req: Request) => {
  const session = await requireApiSession('admin:settings:write')

  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) {
    throw new ApiError(422, 'LOGO_MISSING', '请选择要上传的图片')
  }
  if (file.size > MAX_LOGO_BYTES) {
    throw new ApiError(422, 'LOGO_TOO_LARGE', `Logo 不能超过 ${MAX_LOGO_BYTES / 1024 / 1024} MB`)
  }

  const data = Buffer.from(await file.arrayBuffer())
  const actor = { id: session.user.id, label: session.user.email, ip: clientIp(req) }

  return ok(await saveSiteLogo(actor, { filename: file.name || 'logo', data }))
})

/** 清除上传的 Logo；之后回落到 settings.site.logo 外链或内置品牌图标 */
export const DELETE = route(async (req: Request) => {
  const session = await requireApiSession('admin:settings:write')
  const actor = { id: session.user.id, label: session.user.email, ip: clientIp(req) }

  await deleteSiteLogo(actor)
  return noContent()
})
