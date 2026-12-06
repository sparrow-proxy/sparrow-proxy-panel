import { describe, expect, it } from 'vitest'
import { sniffLogoMime, siteLogoHref } from './site-assets'

/**
 * Logo 的类型判定必须只看**文件头魔数**，不能信客户端给的 mime：
 * 这是公开接口，一个声明成 image/png 的 HTML 会被原样吐给所有访客。
 */
describe('sniffLogoMime', () => {
  it('识别 PNG', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00])
    expect(sniffLogoMime(png)).toBe('image/png')
  })

  it('识别 WebP（RIFF....WEBP）', () => {
    const head = Buffer.from('RIFF\x00\x00\x00\x00WEBP', 'latin1')
    expect(sniffLogoMime(head)).toBe('image/webp')
  })

  it('识别 ICO（00 00 01 00）', () => {
    const ico = Buffer.from([0x00, 0x00, 0x01, 0x00, 0x10, 0x10])
    expect(sniffLogoMime(ico)).toBe('image/x-icon')
  })

  it('SVG 不接受（能内嵌脚本，公开接口不吐）', () => {
    expect(sniffLogoMime(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull()
  })

  it('HTML / 纯文本不接受', () => {
    expect(sniffLogoMime(Buffer.from('<!doctype html><html></html>'))).toBeNull()
  })

  it('截断的 PNG 头不够 8 字节时不认', () => {
    expect(sniffLogoMime(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBeNull()
  })

  it('RIFF 头但不是 WEBP（比如 WAV）不认', () => {
    const wav = Buffer.from('RIFF\x00\x00\x00\x00WAVE', 'latin1')
    expect(sniffLogoMime(wav)).toBeNull()
  })
})

describe('siteLogoHref', () => {
  it('用 sha256 前 16 位做版本号', () => {
    const sha256 = 'abcdef0123456789' + 'f'.repeat(48)
    expect(siteLogoHref({ sha256 })).toBe('/api/v1/public/site/logo?v=abcdef0123456789')
  })

  it('内容不同 → 地址不同（缓存不需要失效）', () => {
    const a = siteLogoHref({ sha256: 'a'.repeat(64) })
    const b = siteLogoHref({ sha256: 'b'.repeat(64) })
    expect(a).not.toBe(b)
  })
})
