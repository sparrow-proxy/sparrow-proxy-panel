import 'server-only'
import { McpServer } from '@modelcontextprotocol/server'
import { createMcpHandler } from 'mcp-handler'
import { registerCouponTools } from './tools/coupons'
import { registerPlanTools } from './tools/plans'
import { registerOrderTools } from './tools/orders'
import { registerSubscriptionTools } from './tools/subscriptions'
import { registerNodeTools } from './tools/nodes'
import { registerNodeGroupTools } from './tools/node-groups'
import { registerUserTools } from './tools/users'
import { registerInsightTools } from './tools/insights'
import { registerTicketTools } from './tools/tickets'

/**
 * MCP 服务端：无状态 Streamable HTTP，每个 POST 新建一个 McpServer 并注册全部工具。
 * 鉴权与「是否启用」在 route 层完成，这里只负责工具清单。
 */

export const SERVER_INFO = { name: 'sparrow-panel', version: '1.0.0' } as const

const INSTRUCTIONS = [
  'Sparrow Panel 运营接口。工具名以 coupon_ / plan_ / order_ / subscription_ / node_ / user_ / ticket_ / stats_ 开头。',
  '写操作会记录审计日志；删除、退款、调余额、批量调整、手动完成订单属于破坏性操作，必须显式传 confirm: true。',
  '工单：ticket_list 找待处理 → ticket_get 读对话 → ticket_reply 回复；回复后工单转「待用户回复」。',
  '金额单位为元，流量上限单位为字节，限速单位为 Mbps。'
].join('\n')

export function initializeMcpServer(server: McpServer) {
  registerCouponTools(server)
  registerPlanTools(server)
  registerOrderTools(server)
  registerSubscriptionTools(server)
  registerNodeTools(server)
  registerNodeGroupTools(server)
  registerUserTools(server)
  registerInsightTools(server)
  registerTicketTools(server)
}

export const mcpHandler = createMcpHandler(initializeMcpServer, {
  serverInfo: SERVER_INFO,
  instructions: INSTRUCTIONS
})
