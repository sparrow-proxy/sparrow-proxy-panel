import { cn } from '@/lib/utils'
import { SparrowMark } from './sparrow-mark'

/**
 * 站点标识：有上传/外链的 Logo 就渲染它，否则回落到内置的麻雀图标。
 *
 * 纯展示组件，不读数据库（src 由布局传下来），所以 Server / Client Component 都能用。
 * 侧边栏是 Client Component，不能自己查库，Logo 地址由 server layout 解析后透传。
 */
export function SiteLogo({ src, className }: { src?: string | null; className?: string }) {
  if (!src) return <SparrowMark className={className} />

  return (
    // 用原生 img 而不是 next/image：Logo 可能是任意外链域名，
    // next/image 需要预先声明 remotePatterns，改一次域名就得改配置。
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className={cn('object-contain', className)} />
  )
}
