'use client'

import { PageHeader } from '@/components/common/page-header'
import { UserTickets } from '@/components/user/ticket-panel'

export default function TicketsPage() {
  return (
    <>
      <PageHeader
        title="工单"
        description="遇到问题时提交工单；按类别自动分配给对应处理人，回复会显示在这里。"
      />
      <UserTickets />
    </>
  )
}
