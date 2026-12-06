import { PageHeader } from '@/components/common/page-header'
import { UserTickets } from '@/components/user/ticket-panel'

/**
 * 服务端组件：把 ?plan= 透给客户端。
 * 商品详情页的「咨询客服」会带上套餐名，提交工单时自动预填标题。
 */
export default async function TicketsPage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  const raw = params.plan
  const planName = typeof raw === 'string' ? raw.slice(0, 120) : undefined

  return (
    <>
      <PageHeader
        title="工单"
        description="遇到问题时提交工单；按类别自动分配给对应处理人，回复会显示在这里。"
      />
      <UserTickets planName={planName} />
    </>
  )
}
