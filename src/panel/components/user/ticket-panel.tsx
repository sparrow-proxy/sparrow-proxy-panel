'use client'

import { useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { LifeBuoy, Plus, Send, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DataTable } from '@/components/common/data-table'
import { TicketStatusBadge, TICKET_STATUS_LABELS } from '@/components/common/ticket-status'
import {
  AttachmentList,
  AttachmentPicker
} from '@/components/common/ticket-attachments'
import { uploadTicketAttachments } from '@/lib/api/uploads'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { ApiClientError, apiFetch, queryKeys, type ListResponse } from '@/lib/api/client'
import type { TicketCategoryDto, TicketDetailDto, TicketStatus, TicketSummaryDto } from '@/lib/api/types'
import { formatDate, formatRelative } from '@/lib/format'

const STATUS_FILTERS: Array<{ value: 'all' | TicketStatus; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'open', label: '待处理' },
  { value: 'pending', label: '待我回复' },
  { value: 'resolved', label: '已解决' },
  { value: 'closed', label: '已关闭' }
]

function toastError(error: unknown, fallback: string) {
  toast.error(fallback, { description: error instanceof ApiClientError ? error.message : '请稍后重试' })
}

export function UserTickets({ planName }: { planName?: string }) {
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<'all' | TicketStatus>('all')
  // 从商品详情「咨询客服」进来时直接弹出提交框（服务端已把 plan 透传进来）
  const [createOpen, setCreateOpen] = useState(Boolean(planName))
  const [activeId, setActiveId] = useState<string | null>(null)

  const list = useQuery({
    queryKey: queryKeys.tickets({ status }),
    queryFn: () => {
      const params = new URLSearchParams({ page: '1', pageSize: '100' })
      if (status !== 'all') params.set('status', status)
      return apiFetch<ListResponse<TicketSummaryDto>>(`/api/v1/user/tickets?${params.toString()}`)
    }
  })

  const columns: ColumnDef<TicketSummaryDto>[] = [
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
            {row.original.categoryName ?? '未分类'}
          </span>
        </div>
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
      cell: ({ row }) => (
        <span className="text-sm text-muted-foreground">{row.original.assigneeName ?? '待分派'}</span>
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
      header: '',
      cell: ({ row }) => (
        <div className="flex justify-end">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setActiveId(row.original.id)
            }}
          >
            查看
          </Button>
        </div>
      )
    }
  ]

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1">
          {STATUS_FILTERS.map((item) => (
            <Button
              key={item.value}
              size="sm"
              variant={status === item.value ? 'default' : 'outline'}
              onClick={() => setStatus(item.value)}
            >
              {item.label}
            </Button>
          ))}
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus data-icon="inline-start" />
          提交工单
        </Button>
      </div>

      {list.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : list.isError ? (
        <p className="text-sm text-destructive">工单列表加载失败，请刷新重试。</p>
      ) : (
        <DataTable
          columns={columns}
          data={list.data?.data ?? []}
          emptyTitle="还没有工单"
          emptyDescription="遇到问题时提交工单，我们会尽快回复你。"
        />
      )}

      <NewTicketDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        defaultSubject={planName ? `咨询套餐：${planName}` : undefined}
        defaultCategoryKey="billing"
        onCreated={() => queryClient.invalidateQueries({ queryKey: ['tickets'] })}
      />

      <TicketThreadSheet
        id={activeId}
        open={Boolean(activeId)}
        onOpenChange={(open) => {
          if (!open) setActiveId(null)
        }}
        onChanged={() => queryClient.invalidateQueries({ queryKey: ['tickets'] })}
      />
    </>
  )
}

function NewTicketDialog({
  open,
  onOpenChange,
  onCreated,
  defaultSubject,
  defaultCategoryKey
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: () => void
  /** 从商品详情「咨询客服」进来时预填 */
  defaultSubject?: string
  defaultCategoryKey?: string
}) {
  const [categoryId, setCategoryId] = useState('')
  const [subject, setSubject] = useState(defaultSubject ?? '')
  const [content, setContent] = useState('')
  const [files, setFiles] = useState<File[]>([])

  const categories = useQuery({
    queryKey: ['ticket-categories'],
    enabled: open,
    queryFn: () => apiFetch<TicketCategoryDto[]>('/api/v1/user/ticket-categories')
  })

  // 没有手动选择时，用调用方指定的默认类别（如从商品页进来默认「套餐与订单」）
  const defaultCategoryId = defaultCategoryKey
    ? (categories.data?.find((item) => item.key === defaultCategoryKey)?.id ?? '')
    : ''
  const effectiveCategoryId = categoryId || defaultCategoryId

  const create = useMutation({
    mutationFn: async (body: { categoryId: string; subject: string; content: string; files: File[] }) => {
      const { files: pendingFiles, ...payload } = body
      const uploaded = await uploadTicketAttachments(pendingFiles)
      return apiFetch<TicketDetailDto>('/api/v1/user/tickets', {
        method: 'POST',
        body: { ...payload, attachmentIds: uploaded.map((item) => item.id) }
      })
    },
    onSuccess: (ticket) => {
      toast.success(`工单 ${ticket.ticketNo} 已提交`, { description: '我们会尽快回复你' })
      setCategoryId('')
      setSubject(defaultSubject ?? '')
      setContent('')
      setFiles([])
      onOpenChange(false)
      onCreated()
    },
    onError: (error) => toastError(error, '提交失败')
  })

  const fallback = categories.data?.find((item) => item.isFallback)

  function submit() {
    if (!effectiveCategoryId) {
      toast.error('请选择问题类别')
      return
    }
    if (subject.trim().length < 2) {
      toast.error('标题至少 2 个字')
      return
    }
    if (content.trim().length < 5) {
      toast.error('请把问题描述得再具体一些')
      return
    }
    create.mutate({
      categoryId: effectiveCategoryId,
      subject: subject.trim(),
      content: content.trim(),
      files
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>提交工单</DialogTitle>
          <DialogDescription>
            选一个最接近的类别，系统会按类别把工单分配给对应处理人。
            {fallback ? `不确定就选「${fallback.name}」。` : ''}
          </DialogDescription>
        </DialogHeader>

        <FieldGroup>
          <Field>
            <FieldLabel>问题类别</FieldLabel>
            <Select value={effectiveCategoryId} onValueChange={setCategoryId}>
              <SelectTrigger className="w-full" aria-label="问题类别">
                <SelectValue placeholder="选择类别" />
              </SelectTrigger>
              <SelectContent>
                {(categories.data ?? []).map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                    {item.isFallback ? '（不确定时选这个）' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {categories.data?.find((item) => item.id === effectiveCategoryId)?.description ? (
              <FieldDescription>
                {categories.data.find((item) => item.id === effectiveCategoryId)?.description}
              </FieldDescription>
            ) : null}
          </Field>

          <Field>
            <FieldLabel htmlFor="ticket-subject">标题</FieldLabel>
            <Input
              id="ticket-subject"
              value={subject}
              maxLength={120}
              placeholder="一句话说明问题，如：Clash 导入订阅后节点全部超时"
              onChange={(event) => setSubject(event.target.value)}
            />
          </Field>

          <Field>
            <FieldLabel htmlFor="ticket-content">详细描述</FieldLabel>
            <Textarea
              id="ticket-content"
              rows={6}
              value={content}
              maxLength={5000}
              placeholder="使用的客户端与版本、问题出现时间、已尝试过的操作、报错截图描述……"
              onChange={(event) => setContent(event.target.value)}
            />
            <FieldDescription>信息越完整，处理越快。</FieldDescription>
          </Field>

          <Field>
            <FieldLabel>截图（可选）</FieldLabel>
            <AttachmentPicker value={files} onChange={setFiles} disabled={create.isPending} />
          </Field>
        </FieldGroup>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button onClick={submit} disabled={create.isPending}>
            <Send data-icon="inline-start" />
            {create.isPending ? '提交中…' : '提交'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function TicketThreadSheet({
  id,
  open,
  onOpenChange,
  onChanged
}: {
  id: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onChanged: () => void
}) {
  const queryClient = useQueryClient()
  const [content, setContent] = useState('')
  const [files, setFiles] = useState<File[]>([])

  const detail = useQuery({
    queryKey: ['ticket', id],
    enabled: Boolean(id) && open,
    queryFn: () => apiFetch<TicketDetailDto>(`/api/v1/user/tickets/${id}`)
  })

  const reply = useMutation({
    mutationFn: async (input: { content: string; files: File[] }) => {
      const uploaded = await uploadTicketAttachments(input.files)
      return apiFetch<TicketDetailDto>(`/api/v1/user/tickets/${id}/messages`, {
        method: 'POST',
        body: { content: input.content, attachmentIds: uploaded.map((item) => item.id) }
      })
    },
    onSuccess: (data) => {
      queryClient.setQueryData(['ticket', id], data)
      setContent('')
      setFiles([])
      onChanged()
    },
    onError: (error) => toastError(error, '回复失败')
  })

  const close = useMutation({
    mutationFn: () =>
      apiFetch<TicketDetailDto>(`/api/v1/user/tickets/${id}/close`, { method: 'POST' }),
    onSuccess: (data) => {
      queryClient.setQueryData(['ticket', id], data)
      toast.success('工单已关闭')
      onChanged()
    },
    onError: (error) => toastError(error, '关闭失败')
  })

  const ticket = detail.data

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="data-[side=right]:sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle className="flex flex-wrap items-center gap-2">
            {ticket ? (
              <>
                <span className="font-mono text-xs text-muted-foreground">{ticket.ticketNo}</span>
                {ticket.subject}
                <TicketStatusBadge status={ticket.status} />
              </>
            ) : (
              '工单详情'
            )}
          </SheetTitle>
          <SheetDescription>
            {ticket
              ? `${ticket.categoryName ?? '未分类'} · 处理人 ${ticket.assigneeName ?? '待分派'} · ${TICKET_STATUS_LABELS[ticket.status]}`
              : '加载中…'}
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4">
          {detail.isPending ? (
            <Skeleton className="h-56 w-full" />
          ) : !ticket ? (
            <p className="text-sm text-destructive">工单加载失败，请关闭后重试。</p>
          ) : (
            <div className="flex flex-col gap-3">
              {ticket.messages.map((message) => (
                <div
                  key={message.id}
                  className={
                    message.authorType === 'user'
                      ? 'ml-8 rounded-lg border border-primary/20 bg-primary/5 p-3'
                      : 'mr-8 rounded-lg border bg-muted/40 p-3'
                  }
                >
                  <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">
                      {message.authorType === 'admin' ? '客服' : '我'}
                    </span>
                    <span>{formatDate(message.createdAt)}</span>
                  </div>
                  <p className="text-sm whitespace-pre-wrap">{message.content}</p>
                  <AttachmentList attachments={message.attachments} />
                </div>
              ))}
            </div>
          )}

          {ticket && ticket.status !== 'closed' ? (
            <FieldGroup className="rounded-lg border p-3">
              <Field>
                <FieldLabel htmlFor="user-ticket-reply">补充说明</FieldLabel>
                <Textarea
                  id="user-ticket-reply"
                  rows={4}
                  value={content}
                  onChange={(event) => setContent(event.target.value)}
                  placeholder="补充信息或回复客服；提交后工单会重新进入待处理"
                />
              </Field>
              <Field>
                <FieldLabel>截图（可选）</FieldLabel>
                <AttachmentPicker value={files} onChange={setFiles} disabled={reply.isPending} />
              </Field>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  variant="outline"
                  onClick={() => close.mutate()}
                  disabled={close.isPending}
                >
                  <XCircle data-icon="inline-start" />
                  关闭工单
                </Button>
                <Button
                  onClick={() => {
                    if (!content.trim()) {
                      toast.error('请输入内容')
                      return
                    }
                    reply.mutate({ content: content.trim(), files })
                  }}
                  disabled={reply.isPending}
                >
                  <Send data-icon="inline-start" />
                  {reply.isPending ? '发送中…' : '发送'}
                </Button>
              </div>
            </FieldGroup>
          ) : ticket ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <LifeBuoy className="size-4" aria-hidden="true" />
              工单已关闭，如需继续沟通请新建工单。
              <Badge variant="outline">{TICKET_STATUS_LABELS[ticket.status]}</Badge>
            </div>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  )
}
