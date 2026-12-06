import 'server-only'
import { ApiError } from '@/lib/api/response'
import { resolveMailProvider, sendMail, type MailMessage, type MailProvider } from '@/lib/notify'

/**
 * 邮件业务层：模板组装 + 测试发送。
 * provider 的解析与 HTTP 调用在 lib/notify 里，这里只关心「发什么」。
 */

const TTL_MINUTES = 10

function layout(title: string, body: string) {
  return `<!doctype html>
<html lang="zh-CN">
  <body style="margin:0;padding:24px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#18181b">
    <div style="max-width:520px;margin:0 auto;padding:32px;background:#ffffff;border-radius:12px;border:1px solid #e4e4e7">
      <h1 style="margin:0 0 16px;font-size:18px;font-weight:600">${title}</h1>
      ${body}
      <p style="margin:24px 0 0;font-size:12px;color:#71717a">此邮件由系统自动发送，请勿直接回复。</p>
    </div>
  </body>
</html>`
}

function codeBlock(code: string) {
  return `<p style="margin:0 0 16px;font-size:32px;font-weight:700;letter-spacing:8px">${code}</p>`
}

export function buildRegisterCodeMessage(to: string, code: string): MailMessage {
  return {
    to,
    subject: '注册验证码',
    html: layout(
      '注册验证码',
      `<p style="margin:0 0 16px;font-size:14px;line-height:1.6">你正在注册 Sparrow 面板账号，验证码为：</p>
       ${codeBlock(code)}
       <p style="margin:0;font-size:14px;line-height:1.6">验证码 ${TTL_MINUTES} 分钟内有效，请勿泄露给他人。若非本人操作，请忽略本邮件。</p>`
    ),
    text: `注册验证码：${code}\n验证码 ${TTL_MINUTES} 分钟内有效，请勿泄露给他人。若非本人操作，请忽略本邮件。`
  }
}

export function buildLoginCodeMessage(to: string, code: string): MailMessage {
  return {
    to,
    subject: '登录验证码',
    html: layout(
      '登录验证码',
      `<p style="margin:0 0 16px;font-size:14px;line-height:1.6">你正在登录 Sparrow 面板，验证码为：</p>
       ${codeBlock(code)}
       <p style="margin:0;font-size:14px;line-height:1.6">验证码 ${TTL_MINUTES} 分钟内有效，请勿泄露给他人。若非本人操作，请忽略本邮件。</p>`
    ),
    text: `登录验证码：${code}\n验证码 ${TTL_MINUTES} 分钟内有效，请勿泄露给他人。若非本人操作，请忽略本邮件。`
  }
}

export function buildResetCodeMessage(to: string, code: string): MailMessage {
  return {
    to,
    subject: '重置密码验证码',
    html: layout(
      '重置密码验证码',
      `<p style="margin:0 0 16px;font-size:14px;line-height:1.6">你正在重置 Sparrow 面板的登录密码，验证码为：</p>
       ${codeBlock(code)}
       <p style="margin:0;font-size:14px;line-height:1.6">验证码 ${TTL_MINUTES} 分钟内有效。若非本人操作，请忽略本邮件，你的密码不会改变。</p>`
    ),
    text: `重置密码验证码：${code}\n验证码 ${TTL_MINUTES} 分钟内有效。若非本人操作，请忽略本邮件，你的密码不会改变。`
  }
}

/** log 或未配置时允许把 devCode 回给前端，方便本地联调 */
export function exposesDevCode(provider: MailProvider | null): boolean {
  return !provider || provider.key === 'notify-log'
}

/* --------------------------------- 工单 ---------------------------------- */

export interface TicketCreatedMail {
  to: string
  assigneeName: string
  ticketNo: string
  subject: string
  categoryName: string
  fromUser: string
  content: string
  /** 管理端工单页链接 */
  url: string
}

/** 新工单提醒处理人 */
export function buildTicketCreatedMessage(input: TicketCreatedMail): MailMessage {
  const preview = input.content.length > 500 ? `${input.content.slice(0, 500)}…` : input.content

  return {
    to: input.to,
    subject: `新工单 ${input.ticketNo}：${input.subject}`,
    html: layout(
      `新工单 ${input.ticketNo}`,
      `<p style="margin:0 0 16px;font-size:14px;line-height:1.6">${input.assigneeName}，你有一个新的工单待处理：</p>
       <table style="width:100%;border-collapse:collapse;font-size:14px;line-height:1.6">
         <tr><td style="padding:4px 0;color:#71717a;width:72px">单号</td><td>${input.ticketNo}</td></tr>
         <tr><td style="padding:4px 0;color:#71717a">标题</td><td>${input.subject}</td></tr>
         <tr><td style="padding:4px 0;color:#71717a">类别</td><td>${input.categoryName}</td></tr>
         <tr><td style="padding:4px 0;color:#71717a">提交人</td><td>${input.fromUser}</td></tr>
       </table>
       <p style="margin:16px 0 8px;font-size:14px;line-height:1.6;white-space:pre-wrap;color:#3f3f46">${preview}</p>
       <p style="margin:16px 0 0;font-size:14px;line-height:1.6"><a href="${input.url}" style="color:#16a34a">前往工单列表处理</a></p>`
    ),
    text: `新工单 ${input.ticketNo}：${input.subject}\n类别：${input.categoryName}\n提交人：${input.fromUser}\n\n${preview}\n\n处理：${input.url}`
  }
}

/** 管理端「发送测试邮件」：必须已配置 provider，否则 422 */
export async function sendTestMail(to: string) {
  const provider = await resolveMailProvider()
  if (!provider) {
    throw new ApiError(422, 'MAIL_NOT_CONFIGURED', '邮件服务未配置，请先填写 Resend API Key 或切换为日志模式')
  }

  const result = await sendMail(
    {
      to,
      subject: 'Sparrow 测试邮件',
      html: layout(
        '测试邮件',
        `<p style="margin:0;font-size:14px;line-height:1.6">如果你收到这封邮件，说明当前邮件服务（${provider.name}）配置可用。</p>`
      ),
      text: `测试邮件：当前邮件服务（${provider.name}）配置可用。`
    },
    provider
  )

  return { ok: true as const, provider: provider.key, id: result.id }
}
