'use client'

import { useMemo } from 'react'
import { encode } from 'uqr'
import { cn } from 'cn'

/** 静区宽度（模块数），QR 规范建议至少 4 */
const BORDER = 4

/**
 * 订阅链接二维码：真实可扫，内容即 `value`。
 * 深色模块 + 浅色底色 + 静区，保证各类扫码器都能识别。
 */
export function QrPreview({ value, className }: { value: string; className?: string }) {
  const { path, size } = useMemo(() => {
    const qr = encode(value, { ecc: 'M', border: BORDER })
    let d = ''
    for (let row = 0; row < qr.size; row += 1) {
      for (let col = 0; col < qr.size; col += 1) {
        if (qr.data[row][col]) d += `M${col} ${row}h1v1h-1z`
      }
    }
    return { path: d, size: qr.size }
  }, [value])

  return (
    <div className={cn('w-full max-w-56 rounded-xl bg-white p-3 ring-1 ring-border', className)}>
      <svg
        role="img"
        aria-label="订阅链接二维码"
        viewBox={`0 0 ${size} ${size}`}
        shapeRendering="crispEdges"
        className="block aspect-square w-full"
      >
        <rect width={size} height={size} fill="white" />
        <path d={path} fill="black" />
      </svg>
    </div>
  )
}
