import { Badge } from '@/components/ui/badge'
import type { TicketStatus } from '@/lib/api/types'

/** 工单状态徽标：pending 在订单里是「待支付」，在工单里是「待用户回复」，所以单独维护 */
export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  open: '待处理',
  pending: '待用户回复',
  resolved: '已解决',
  closed: '已关闭'
}

const TONES: Record<TicketStatus, 'warning' | 'info' | 'success' | 'secondary'> = {
  open: 'warning',
  pending: 'info',
  resolved: 'success',
  closed: 'secondary'
}

export function TicketStatusBadge({ status }: { status: TicketStatus }) {
  return (
    <Badge variant={TONES[status]} className="font-medium">
      {TICKET_STATUS_LABELS[status]}
    </Badge>
  )
}
