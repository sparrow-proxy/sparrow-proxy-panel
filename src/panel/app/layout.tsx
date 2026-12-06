import type { Metadata } from 'next'
import localFont from 'next/font/local'
import { getLocale } from 'next-intl/server'
import { NextIntlClientProvider } from 'next-intl'
import { Providers } from '@/components/providers'
import { getSiteLogoMeta, siteLogoHref } from '@/lib/services/site-assets'
import './globals.css'

/**
 * Public Sans 自托管（src/panel/fonts/）。
 *
 * 为什么不用 next/font/google：它在**构建期**要去 fonts.googleapis.com 拉字体，
 * 内网/纯净网络直接构建失败（仓库里曾有过 compose.override.yaml 钉 IP 绕过，
 * 但那是本地 hack，不能让部署者踩）。自托管后构建零外网依赖。
 *
 * 这是一份可变字体，覆盖 400-700 字重；latin 子集已含全部 ASCII，
 * 中文/日文回落到 system-ui（见 globals.css 的 --font-sans 兜底链）。
 */
const sans = localFont({
  src: '../fonts/public-sans-latin.woff2',
  variable: '--font-public-sans',
  display: 'swap',
  weight: '400 700',
  fallback: ['ui-sans-serif', 'system-ui', 'sans-serif']
})

/**
 * 品牌图标的兜底地址：原来放在 app/ 下走 Next 的文件约定（构建期固化），
 * 现在挪到 public/brand/ 由 generateMetadata 运行时输出 —— 这样才能被上传的 Logo 覆盖。
 */
interface IconLink {
  url: string
  type: string
}

const FALLBACK_ICON: IconLink = { url: '/brand/app-icon.svg', type: 'image/svg+xml' }
const FALLBACK_APPLE_ICON: IconLink = { url: '/brand/apple-icon.png', type: 'image/png' }

/**
 * 构建期不查库。
 *
 * Next 在 build 阶段会预渲染少数静态产物（如 opengraph-image），此时通常没有数据库，
 * 直接查会打出一堆 "ECONNREFUSED" 的吓人日志。构建期用静态图标，运行时再读真实配置。
 */
function isBuildPhase(): boolean {
  return process.env.NEXT_PHASE === 'phase-production-build'
}

/**
 * metadata 用 generateMetadata（请求时求值）而不是常量 export。
 *
 * 原因：常量 export 在**构建期**求值，`metadataBase` 会把当时的站点地址固化成
 * 构建产物里的一串字面量。容器里改站点地址（换域名/IPv6 地址）不重新构建就生效不了，
 * OG / Twitter 图片会指向错误的 host。
 */
export async function generateMetadata(): Promise<Metadata> {
  // SITE_URL 不带 NEXT_PUBLIC_ 前缀 → 不会被构建期内联，运行时读取
  const siteUrl = process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'

  /**
   * 上传了 Logo 就让浏览器标签页跟着变。
   *
   * 图标必须走 metadata.icons 而不是 app/icon.svg 文件约定：文件约定在构建期固化，
   * 运行期改不了；且实测文件约定会盖掉 metadata.icons，所以那几个静态文件已经挪到
   * public/brand/ 当兜底。
   *
   * apple-touch-icon 只认 PNG，上传件不是 PNG 时仍用静态那张。
   */
  const icons: { icon: IconLink[]; apple: IconLink[] } = {
    icon: [FALLBACK_ICON],
    apple: [FALLBACK_APPLE_ICON]
  }

  try {
    const logo = isBuildPhase() ? null : await getSiteLogoMeta()
    if (logo) {
      const href = siteLogoHref(logo)
      icons.icon = [{ url: href, type: logo.mimeType }]
      if (logo.mimeType === 'image/png') icons.apple = [{ url: href, type: 'image/png' }]
    }
  } catch (error) {
    // 库不可用不应让整页渲染失败，回落到静态品牌图标
    console.error('[layout] 读取站点 Logo 失败，回落到静态图标', error)
  }

  return {
    // 用于解析 OG / Twitter 图片的绝对地址；没有它 Next 只会警告并用 localhost
    metadataBase: new URL(siteUrl),
    title: {
      default: 'Sparrow Panel',
      template: '%s · Sparrow Panel'
    },
    description: '自托管代理服务运营面板：售卖、配额、订阅、节点一体化',
    applicationName: 'Sparrow Panel',
    icons,
    openGraph: {
      title: 'Sparrow Panel',
      description: '自托管代理服务运营面板：售卖、配额、订阅、节点一体化',
      siteName: 'Sparrow Panel',
      type: 'website',
      locale: 'zh_CN'
    },
    twitter: {
      card: 'summary_large_image',
      title: 'Sparrow Panel',
      description: '自托管代理服务运营面板：售卖、配额、订阅、节点一体化'
    }
  }
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale()

  return (
    <html lang={locale} suppressHydrationWarning>
      <body className={`${sans.variable} font-sans antialiased`}>
        <NextIntlClientProvider>
          <Providers>{children}</Providers>
        </NextIntlClientProvider>
      </body>
    </html>
  )
}
