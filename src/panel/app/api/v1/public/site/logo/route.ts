import { route } from '@/lib/api/response'
import { getSiteLogoContent } from '@/lib/services/site-assets'

/**
 * 公开的站点 Logo：未登录访客（首页、登录页、订阅页）都要能取。
 *
 * 缓存策略分两种：
 *   - URL 带 ?v=<sha256 前 16 位>（前端渲染时就是这种）：内容寻址，可以 immutable 一年
 *   - 不带 v（比如直接访问 /api/v1/public/site/logo）：只缓存 60s，并给 ETag 支持 304
 *
 * 安全头：nosniff + CSP sandbox。类型在入库时已按魔数限定为 PNG/WebP/ICO，
 * 这两行是防止将来放宽白名单时被当成 HTML/SVG 执行。
 */
export const GET = route(async (req: Request) => {
  const logo = await getSiteLogoContent()
  if (!logo) {
    return new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } })
  }

  const version = new URL(req.url).searchParams.get('v')
  const etag = `"${logo.sha256}"`
  const versioned = version !== null && logo.sha256.startsWith(version)

  const headers: Record<string, string> = {
    'content-type': logo.mimeType,
    'content-length': String(logo.data.byteLength),
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; sandbox",
    etag
  }

  if (versioned) {
    headers['cache-control'] = 'public, max-age=31536000, immutable'
  } else {
    headers['cache-control'] = 'public, max-age=60'
    if (req.headers.get('if-none-match') === etag) {
      return new Response(null, { status: 304, headers })
    }
  }

  return new Response(new Uint8Array(logo.data), { headers })
})
