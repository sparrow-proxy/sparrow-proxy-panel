import { describe, expect, it } from 'vitest'
import {
  INVITE_CODE_ALPHABET,
  INVITE_CODE_LENGTH,
  generateInviteCode,
  isValidInviteCode,
  normalizeInviteCode
} from './code'

describe('邀请码', () => {
  it('生成固定长度、只用字母表内的字符', () => {
    for (let i = 0; i < 50; i += 1) {
      const code = generateInviteCode()
      expect(code).toHaveLength(INVITE_CODE_LENGTH)
      for (const char of code) expect(INVITE_CODE_ALPHABET).toContain(char)
    }
  })

  it('字母表不含易混淆字符 0 O 1 I', () => {
    for (const char of '0O1I') expect(INVITE_CODE_ALPHABET).not.toContain(char)
  })

  it('规范化：去空白、去分隔符、统一大写', () => {
    expect(normalizeInviteCode(' ab-cd ef ')).toBe('ABCDEF')
    expect(normalizeInviteCode(null)).toBe('')
    expect(normalizeInviteCode(undefined)).toBe('')
  })

  it('格式校验：长度与字符集', () => {
    expect(isValidInviteCode(generateInviteCode())).toBe(true)
    expect(isValidInviteCode('ABC')).toBe(false)
    expect(isValidInviteCode('ABCDEFGHIJ0')).toBe(false)
    expect(isValidInviteCode('abcdefghij')).toBe(false)
  })

  it('两次生成的码几乎不会撞（唯一性由数据库兜底）', () => {
    const codes = new Set(Array.from({ length: 500 }, () => generateInviteCode()))
    expect(codes.size).toBe(500)
  })
})
