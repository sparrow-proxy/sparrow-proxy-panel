'use client'

import { useState } from 'react'
import { Clock, Send, UserCog } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { AttachmentList, AttachmentPicker } from '@/components/common/ticket-attachments'
import { TicketStatusBadge, TICKET_STATUS_LABELS } from '@/components/common/ticket-status'
import {
  useAdminTicket,
  useReplyTicket,
  useTicketAssignees,
  useTicketCategoriesAdmin,
  useUpdateTicket,
  type AdminTicketSummaryDto
} from '@/lib/api/admin'
import type { TicketStatus } from '@/lib/api/types'
import { formatDate } from '@/lib/format'

interface TicketSheetProps {
  ticket: AdminTicketSummaryDto | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function TicketSheet({ ticket, open, onOpenChange }: TicketSheetProps) {
  if (!ticket) return null
  return <TicketSheetBody key={ticket.id} ticket={ticket} open={open} onOpenChange={onOpenChange} />
}

function TicketSheetBody({
  ticket,
  open,
  onOpenChange
}: Omit<TicketSheetProps, 'ticket'> & { ticket: AdminTicketSummaryDto }) {
  const detail = useAdminTicket(open ? ticket.id : null)
  const categories = useTicketCategoriesAdmin()
  const assignees = useTicketAssignees()
  const reply = useReplyTicket(ticket.id)
  const update = useUpdateTicket(ticket.id)

  const [content, setContent] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [internal, setInternal] = useState(false)

  const data = detail.data ?? ticket
  const messages = detail.data?.messages ?? []

  function send() {
    const text = content.trim()
    if (!text) {
      toast.error('请输入回复内容')
      return
    }
    reply.mutate(
      { content: text, internal, files },
      {
        onSuccess: () => {
          setContent('')
          setFiles([])
          toast.success(internal ? '已添加内部备注' : '已回复用户')
        },
        onError: (error) => toast.error(error.message)
      }
    )
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="data-[side=right]:sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-muted-foreground">{data.ticketNo}</span>
            {data.subject}
            <TicketStatusBadge status={data.status} />
          </SheetTitle>
          <SheetDescription>
            {data.user.username} · {data.user.email} · 提交于 {formatDate(data.createdAt)}
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4">
          {/* 处理人 / 状态 / 类别 */}
          <div className="grid gap-3 sm:grid-cols-3">
            <Field>
              <FieldLabel>状态</FieldLabel>
              <Select
                value={data.status}
                onValueChange={(value) =>
                  update.mutate(
                    { status: value as TicketStatus },
                    {
                      onSuccess: () => toast.success('状态已更新'),
                      onError: (error) => toast.error(error.message)
                    }
                  )
                }
              >
                <SelectTrigger aria-label="工单状态">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(TICKET_STATUS_LABELS) as TicketStatus[]).map((status) => (
                    <SelectItem key={status} value={status}>
                      {TICKET_STATUS_LABELS[status]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field>
              <FieldLabel>处理人</FieldLabel>
              <Select
                value={data.assigneeId ?? 'unassigned'}
                onValueChange={(value) =>
                  update.mutate(
                    { assigneeId: value === 'unassigned' ? null : value },
                    {
                      onSuccess: () => toast.success('处理人已更新'),
                      onError: (error) => toast.error(error.message)
                    }
                  )
                }
              >
                <SelectTrigger aria-label="工单处理人">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="unassigned">未分派</SelectItem>
                  {(assignees.data ?? []).map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.username}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field>
              <FieldLabel>类别</FieldLabel>
              <Select
                value={data.categoryId ?? 'none'}
                onValueChange={(value) =>
                  update.mutate(
                    { categoryId: value === 'none' ? null : value },
                    {
                      onSuccess: () => toast.success('类别已更新'),
                      onError: (error) => toast.error(error.message)
                    }
                  )
                }
              >
                <SelectTrigger aria-label="工单类别">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">未分类</SelectItem>
                  {(categories.data ?? []).map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>

          {/* 对话 */}
          {detail.isLoading ? (
            <Skeleton className="h-56 w-full" />
          ) : (
            <div className="flex flex-col gap-3">
              {messages.map((message) => (
                <div
                  key={message.id}
                  className={
                    message.authorType === 'admin'
                      ? 'ml-8 rounded-lg border border-primary/20 bg-primary/5 p-3'
                      : 'mr-8 rounded-lg border bg-muted/40 p-3'
                  }
                >
                  <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">
                      {message.authorName ?? (message.authorType === 'admin' ? '管理员' : '用户')}
                    </span>
                    <Badge variant="outline">
                      {message.authorType === 'admin' ? '管理端' : '用户'}
                    </Badge>
                    {message.internal ? <Badge variant="warning">内部备注</Badge> : null}
                    <span className="inline-flex items-center gap-1">
                      <Clock className="size-3" aria-hidden="true" />
                      {formatDate(message.createdAt)}
                    </span>
                  </div>
                  <p className="text-sm whitespace-pre-wrap">{message.content}</p>
                  <AttachmentList attachments={message.attachments} />
                </div>
              ))}
            </div>
          )}

          {/* 回复 */}
          <FieldGroup className="rounded-lg border p-3">
            <Field>
              <FieldLabel htmlFor="ticket-reply">回复</FieldLabel>
              <Textarea
                id="ticket-reply"
                rows={4}
                value={content}
                onChange={(event) => setContent(event.target.value)}
                placeholder="直接回答用户的问题；内部备注用户看不到"
              />
              <FieldDescription>
                {data.assigneeName ? `当前处理人：${data.assigneeName}` : '当前未分派，建议先指派处理人'}
              </FieldDescription>
            </Field>
            <Field>
              <FieldLabel>截图（可选）</FieldLabel>
              <AttachmentPicker value={files} onChange={setFiles} disabled={reply.isPending} />
            </Field>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                <Checkbox
                  checked={internal}
                  onCheckedChange={(checked) => setInternal(checked === true)}
                />
                仅内部备注（用户不可见）
              </label>
              <Button onClick={send} disabled={reply.isPending}>
                {internal ? (
                  <UserCog data-icon="inline-start" />
                ) : (
                  <Send data-icon="inline-start" />
                )}
                {reply.isPending ? '发送中…' : internal ? '添加备注' : '回复用户'}
              </Button>
            </div>
          </FieldGroup>
        </div>
      </SheetContent>
    </Sheet>
  )
}
