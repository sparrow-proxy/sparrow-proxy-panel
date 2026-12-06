import { z } from 'zod'
import { ok, route } from '@/lib/api/response'
import { sendLoginCode } from '@/lib/services/auth'

const schema = z.object({
  email: z.string().email(),
  /** 决定邮件文案；注册页不传，默认按「注册」发信 */
  purpose: z.enum(['register', 'login']).optional()
})

export const POST = route(async (req: Request) => {
  const { email, purpose } = schema.parse(await req.json())
  return ok(await sendLoginCode(email, purpose))
})
