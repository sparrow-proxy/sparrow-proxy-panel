import { randomBytes } from 'node:crypto'

/**
 * 邀请码：纯展示 / 校验用的短码，不是凭据（不需要保密到「只存哈希」的程度，
 * 因为它只影响「谁能注册」且每个账号只有一个，泄露后果可控）。
 *
 * 规则：
 * - 长度 10 位，字符集去掉了 0/O/1/I 这些易混淆字符（码只用大写，不存在 l/1 混淆）
 * - 大小写不敏感：存储与比较统一用大写，输入端负责 trim + toUpperCase
 * - 唯一性由 users.invite_code 唯一索引保证，生成侧冲突时重试
 */

export const INVITE_CODE_LENGTH = 10
export const INVITE_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'

/** 生成一个邀请码（不保证全局唯一，调用方需处理唯一约束冲突） */
export function generateInviteCode(): string {
  const bytes = randomBytes(INVITE_CODE_LENGTH)
  let code = ''
  for (let i = 0; i < INVITE_CODE_LENGTH; i += 1) {
    code += INVITE_CODE_ALPHABET[bytes[i]! % INVITE_CODE_ALPHABET.length]
  }
  return code
}

/** 规范化用户输入：去掉首尾空白与分隔符，统一大写 */
export function normalizeInviteCode(input: string | null | undefined): string {
  return (input ?? '').replace(/[\s-]/g, '').toUpperCase()
}

/** 校验格式（规范化之后的值） */
export function isValidInviteCode(code: string): boolean {
  if (code.length !== INVITE_CODE_LENGTH) return false
  for (const char of code) {
    if (!INVITE_CODE_ALPHABET.includes(char)) return false
  }
  return true
}
