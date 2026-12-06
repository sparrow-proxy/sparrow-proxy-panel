import 'server-only'
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/server'
import { defineTool } from '@/lib/mcp/define-tool'
import { ticketReplySchema } from '@/lib/api/schemas'
import { ticketUpdateSchema } from '@/lib/api/admin-ops'
import {
  getAdminTicket,
  listTicketCategoriesAdmin,
  listTickets,
  replyTicket,
  updateTicket
} from '@/lib/services/admin-tickets'

/**
 * 工单运营工具：让本地 Agent 拉取工单、读上下文、给出回复。
 *
 * 建议工作流：ticket_list 找待处理 → ticket_get 读完整对话 → ticket_reply 回复
 * （回复后工单转「待用户回复」）→ 需要时 ticket_update 改状态 / 指派处理人。
 *
 * 写操作由 service 内部写审计（与 user_update 一致），这里不再重复记一次。
 */

const listSchema = z.object({
  q: z.string().optional().describe('按单号 / 标题 / 用户邮箱模糊搜索'),
  status: z
    .enum(['all', 'open', 'pending', 'resolved', 'closed'])
    .default('all')
    .describe('open=待处理 pending=待用户回复 resolved=已解决 closed=已关闭'),
  assignee: z.string().optional().describe('处理人账号 ID；传 unassigned 只看未分派'),
  categoryId: z.string().uuid().optional().describe('问题类别 ID'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20)
})

const getSchema = z.object({ id: z.string().uuid('工单 ID 不合法') })

const replySchema = ticketReplySchema.extend({
  id: z.string().uuid('工单 ID 不合法')
})

const updateSchema = ticketUpdateSchema.extend({
  id: z.string().uuid('工单 ID 不合法')
})

export function registerTicketTools(server: McpServer) {
  defineTool(server, {
    name: 'ticket_list',
    title: '查询工单',
    description:
      '分页查询工单，返回单号、标题、类别、状态、处理人与提交人。默认按最后消息时间倒序。',
    permission: 'admin:ticket:read',
    inputSchema: listSchema,
    run: (args) =>
      listTickets({
        q: args.q ?? '',
        status: args.status,
        categoryId: args.categoryId,
        assigneeId: args.assignee && args.assignee !== 'unassigned' ? args.assignee : undefined,
        unassigned: args.assignee === 'unassigned',
        page: args.page,
        pageSize: args.pageSize
      })
  })

  defineTool(server, {
    name: 'ticket_get',
    title: '工单详情',
    description:
      '读取单个工单的完整对话（含内部备注，internal=true 的消息用户端不可见），回答前先用它了解上下文。',
    permission: 'admin:ticket:read',
    inputSchema: getSchema,
    run: ({ id }) => getAdminTicket(id)
  })

  defineTool(server, {
    name: 'ticket_categories',
    title: '查询工单类别',
    description:
      '列出工单类别与各自的默认处理人；isFallback=true 是「我也不确定是什么问题」的兜底类别。',
    permission: 'admin:ticket:read',
    inputSchema: z.object({}),
    run: () => listTicketCategoriesAdmin()
  })

  defineTool(server, {
    name: 'ticket_reply',
    title: '回复工单',
    description:
      '以管理员身份回复工单。回复后工单转为「待用户回复」；internal=true 只写内部备注，用户端不可见且不改变状态。（service 内部写审计）',
    permission: 'admin:ticket:write',
    inputSchema: replySchema,
    run: ({ id, ...input }, ctx) =>
      replyTicket({ id: ctx.auth.userId, label: `${ctx.auth.email}（MCP）` }, id, input)
  })

  defineTool(server, {
    name: 'ticket_update',
    title: '更新工单',
    description:
      '修改工单状态、处理人或类别；assigneeId 传 null 表示取消分派。（service 内部写审计）',
    permission: 'admin:ticket:write',
    inputSchema: updateSchema,
    run: ({ id, ...patch }, ctx) =>
      updateTicket({ id: ctx.auth.userId, label: `${ctx.auth.email}（MCP）` }, id, patch)
  })
}
