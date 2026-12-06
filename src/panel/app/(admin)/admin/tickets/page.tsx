'use client'

import { useEffect, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import { LifeBuoy } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DataTable } from '@/components/common/data-table'
import { FilterBar } from '@/components/admin/filter-bar'
import { PageHeader } from '@/components/common/page-header'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { StatCard } from '@/components/common/stat-card'
import { TicketStatusBadge } from '@/components/common/ticket-status'
import { TicketSheet } from '@/components/admin/ticket-sheet'
import { formatRelative } from '@/lib/format'
import {
  useAdminTickets,
  useTicketAssignees,
  useTicketCategoriesAdmin,
  type AdminTicketSummaryDto
} from '@/lib/api/admin'
import type { TicketStatus } from '@/lib/api/types'

const STATUS_OPTIONS: Array<{ value: 'all' | TicketStatus; label: string }> = [
  { value: 'all', label: '全部状态' },
  { value: 'open', label: '待处理' },
  { value: 'pending', label: '待用户回复' },
  { value: 'resolved', label: '已解决' },
  { value: 'closed', label: '已关闭' }
]

export default function AdminTicketsPage() {
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [status, setStatus] = useState<'all' | TicketStatus>('all')
  const [assignee, setAssignee] = useState('all')
  const [categoryId, setCategoryId] = useState('all')
  const [page, setPage] = useState(1)
  const [active, setActive] = useState<AdminTicketSummaryDto | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebounced(search.trim())
      setPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [search])

  const { data, isLoading, isError, error } = useAdminTickets({
    q: debounced,
    status,
    assignee,
    categoryId: categoryId === 'all' ? undefined : categoryId,
    page
  })
  const assignees = useTicketAssignees()
  const categories = useTicketCategoriesAdmin()

  const rows = data?.data ?? []
  const total = data?.meta.total ?? 0
  const pageSize = data?.meta.pageSize ?? 20
  const pageCount = Math.max(1, Math.ceil(total / pageSize))

  const columns: ColumnDef<AdminTicketSummaryDto>[] = [
    {
      accessorKey: 'ticketNo',
      header: '单号',
      cell: ({ row }) => (
        <span className="font-mono text-xs tabular-nums text-muted-foreground">
          {row.original.ticketNo}
        </span>
      )
    },
    {
      accessorKey: 'subject',
      header: '标题',
      cell: ({ row }) => (
        <div className="flex flex-col gap-0.5">
          <span className="font-medium">{row.original.subject}</span>
          <span className="text-xs text-muted-foreground">
            {row.original.user.username} · {row.original.user.email}
          </span>
        </div>
      )
    },
    {
      accessorKey: 'categoryName',
      header: '类别',
      cell: ({ row }) =>
        row.original.categoryName ? (
          <Badge variant="outline">{row.original.categoryName}</Badge>
        ) : (
          <span className="text-xs text-muted-foreground">未分类</span>
        )
    },
    {
      accessorKey: 'status',
      header: '状态',
      cell: ({ row }) => <TicketStatusBadge status={row.original.status} />
    },
    {
      accessorKey: 'assigneeName',
      header: '处理人',
      cell: ({ row }) =>
        row.original.assigneeName ? (
          <span className="text-sm">{row.original.assigneeName}</span>
        ) : (
          <Badge variant="warning">未分派</Badge>
        )
    },
    {
      accessorKey: 'lastMessageAt',
      header: '最后消息',
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground">
          {formatRelative(row.original.lastMessageAt)}
        </span>
      )
    },
    {
      id: 'actions',
      header: '操作',
      cell: ({ row }) => (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setActive(row.original)
            setSheetOpen(true)
          }}
        >
          处理
        </Button>
      )
    }
  ]

  return (
    <>
      <PageHeader
        title="工单"
        description="按类别自动分派处理人；回复后工单转「待用户回复」，解决后标记已解决"
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="工单总数" value={total.toLocaleString('zh-CN')} hint="当前筛选结果" icon={LifeBuoy} />
        <StatCard
          label="本页待处理"
          value={String(rows.filter((row) => row.status === 'open').length)}
          hint="需要尽快回复"
          icon={LifeBuoy}
        />
        <StatCard
          label="本页未分派"
          value={String(rows.filter((row) => !row.assigneeId).length)}
          hint="建议指派处理人"
          icon={LifeBuoy}
        />
        <StatCard
          label="本页已解决"
          value={String(rows.filter((row) => row.status === 'resolved').length)}
          hint="等待用户确认或关闭"
          icon={LifeBuoy}
        />
      </div>

      <FilterBar search={search} onSearchChange={setSearch} placeholder="搜索单号、标题或用户">
        <Select
          value={status}
          onValueChange={(value) => {
            setStatus(value as 'all' | TicketStatus)
            setPage(1)
          }}
        >
          <SelectTrigger className="w-36" aria-label="状态筛选">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUS_OPTIONS.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={assignee}
          onValueChange={(value) => {
            setAssignee(value)
            setPage(1)
          }}
        >
          <SelectTrigger className="w-36" aria-label="处理人筛选">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部处理人</SelectItem>
            <SelectItem value="unassigned">未分派</SelectItem>
            {(assignees.data ?? []).map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.username}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={categoryId}
          onValueChange={(value) => {
            setCategoryId(value)
            setPage(1)
          }}
        >
          <SelectTrigger className="w-40" aria-label="类别筛选">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部类别</SelectItem>
            {(categories.data ?? []).map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <span className="text-xs text-muted-foreground">共 {total} 条</span>
      </FilterBar>

      {isLoading ? (
        <Skeleton className="h-80 w-full" />
      ) : isError ? (
        <p className="text-sm text-destructive">加载失败：{(error as Error).message}</p>
      ) : (
        <DataTable
          columns={columns}
          data={rows}
          emptyTitle="没有匹配的工单"
          emptyDescription="调整筛选条件后重试"
        />
      )}

      {total > pageSize ? (
        <div className="flex items-center justify-end gap-2">
          <span className="text-xs text-muted-foreground">
            第 {page} / {pageCount} 页
          </span>
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            上一页
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= pageCount}
            onClick={() => setPage((p) => p + 1)}
          >
            下一页
          </Button>
        </div>
      ) : null}

      <TicketSheet ticket={active} open={sheetOpen} onOpenChange={setSheetOpen} />
    </>
  )
}
