'use client'

import type { ColumnDef } from '@tanstack/react-table'
import { useQuery } from '@tanstack/react-query'
import { Ticket, UserCheck } from 'lucide-react'
import { CopyButton } from '@/components/common/copy-button'
import { DataTable } from '@/components/common/data-table'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { apiFetch, queryKeys } from '@/lib/api/client'
import { siteUrl } from '@/lib/site-origin'
import { formatDate } from '@/lib/format'
import type { InviteSummaryDto, InvitedUserDto } from '@/lib/api/types'

const invitedColumns: ColumnDef<InvitedUserDto, unknown>[] = [
  {
    accessorKey: 'username',
    header: '用户名',
    cell: ({ row }) => <span className="font-medium">{row.original.username}</span>
  },
  {
    accessorKey: 'emailMasked',
    header: '邮箱',
    cell: ({ row }) => (
      <span className="font-mono text-xs tabular-nums text-muted-foreground">
        {row.original.emailMasked}
      </span>
    )
  },
  {
    accessorKey: 'createdAt',
    header: '注册时间',
    cell: ({ row }) => (
      <span className="font-mono text-xs tabular-nums">{formatDate(row.original.createdAt)}</span>
    )
  }
]

/** 邀请：我的邀请码 / 邀请链接 + 邀请来源 + 我邀请的人 */
export function InvitePanel() {
  const summary = useQuery({
    queryKey: queryKeys.invite,
    queryFn: () => apiFetch<InviteSummaryDto>('/api/v1/user/invite')
  })

  const invited = useQuery({
    queryKey: queryKeys.invitedUsers,
    queryFn: () => apiFetch<InvitedUserDto[]>('/api/v1/user/invite/users')
  })

  if (summary.isPending) return <Skeleton className="h-64 w-full" />

  if (summary.isError || !summary.data) {
    return (
      <Alert variant="destructive">
        <Ticket data-icon aria-hidden="true" />
        <AlertTitle>邀请信息加载失败</AlertTitle>
        <AlertDescription>请刷新页面重试。</AlertDescription>
      </Alert>
    )
  }

  const { code, invitedCount, inviter } = summary.data
  const link = siteUrl(`/register?invite=${code}`)

  return (
    <div className="flex flex-col gap-6">
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="invite-code">我的邀请码</FieldLabel>
          <div className="flex items-center gap-2">
            <Input id="invite-code" value={code} readOnly className="font-mono uppercase" />
            <CopyButton value={code} label="复制邀请码" className="shrink-0" />
          </div>
          <FieldDescription>每个账号只有一个邀请码，长期有效；把邀请码或下面的链接发给朋友即可。</FieldDescription>
        </Field>

        <Field>
          <FieldLabel htmlFor="invite-link">邀请链接</FieldLabel>
          <div className="flex items-center gap-2">
            <Input id="invite-link" value={link} readOnly className="font-mono text-xs" />
            <CopyButton value={link} label="复制链接" className="shrink-0" />
          </div>
          <FieldDescription>对方打开后邀请码会自动填入注册页。</FieldDescription>
        </Field>

        <div className="grid gap-2 rounded-lg border border-border bg-muted/40 p-4 text-xs text-muted-foreground sm:grid-cols-2">
          <span>
            已邀请 <span className="font-mono tabular-nums text-foreground">{invitedCount}</span> 人
          </span>
          <span>
            邀请来源：
            {inviter ? (
              <span className="text-foreground">
                {inviter.username}（{inviter.emailMasked}）
              </span>
            ) : (
              '无（直接注册）'
            )}
          </span>
        </div>
      </FieldGroup>

      <section className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <UserCheck className="size-4 text-muted-foreground" aria-hidden="true" />
          <h3 className="text-sm font-medium">我邀请的人</h3>
          {invited.data ? <Badge variant="secondary">{invited.data.length}</Badge> : null}
        </div>

        {invited.isPending ? <Skeleton className="h-32 w-full" /> : null}
        {invited.isError ? (
          <p className="text-xs text-muted-foreground">受邀列表加载失败，请刷新重试。</p>
        ) : null}
        {invited.data ? (
          <DataTable
            columns={invitedColumns}
            data={invited.data}
            emptyTitle="还没有邀请到人"
            emptyDescription="把邀请码或邀请链接发给朋友，对方注册成功后这里会出现记录。"
          />
        ) : null}
      </section>
    </div>
  )
}
