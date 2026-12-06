'use client'

/*
 * 这里用原生 <img> 而不是 next/image：
 * - 预览是 blob: URL，next/image 不支持
 * - 附件走带会话鉴权的同源接口，图片优化器无法带上 cookie
 */
/* eslint-disable @next/next/no-img-element */

import { useEffect, useMemo, useRef } from 'react'
import { ImagePlus, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import type { TicketAttachmentDto } from '@/lib/api/types'

export const MAX_ATTACHMENTS = 3
export const MAX_ATTACHMENT_MB = 5

const ACCEPT = 'image/png,image/jpeg,image/webp,image/gif'

/** 附件地址：同源接口，带会话 cookie 鉴权 */
export function attachmentUrl(id: string) {
  return `/api/v1/user/ticket-attachments/${id}`
}

export { uploadTicketAttachments } from '@/lib/api/uploads'

export function formatAttachmentSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** 选择截图：本地预览 + 数量/大小校验；真正上传发生在提交时 */
export function AttachmentPicker({
  value,
  onChange,
  disabled
}: {
  value: File[]
  onChange: (files: File[]) => void
  disabled?: boolean
}) {
  const inputRef = useRef<HTMLInputElement>(null)

  const previews = useMemo(() => value.map((file) => ({ file, url: URL.createObjectURL(file) })), [value])
  useEffect(() => () => previews.forEach((item) => URL.revokeObjectURL(item.url)), [previews])

  function addFiles(picked: FileList | null) {
    if (!picked) return
    const next = [...value]
    for (const file of Array.from(picked)) {
      if (next.length >= MAX_ATTACHMENTS) {
        toast.error(`最多上传 ${MAX_ATTACHMENTS} 张截图`)
        break
      }
      if (!ACCEPT.split(',').includes(file.type)) {
        toast.error(`${file.name} 不是支持的图片格式`)
        continue
      }
      if (file.size > MAX_ATTACHMENT_MB * 1024 * 1024) {
        toast.error(`${file.name} 超过 ${MAX_ATTACHMENT_MB} MB`)
        continue
      }
      next.push(file)
    }
    onChange(next.slice(0, MAX_ATTACHMENTS))
    if (inputRef.current) inputRef.current.value = ''
  }

  return (
    <div className="flex flex-col gap-2">
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        multiple
        className="hidden"
        onChange={(event) => addFiles(event.target.files)}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || value.length >= MAX_ATTACHMENTS}
          onClick={() => inputRef.current?.click()}
        >
          <ImagePlus data-icon="inline-start" />
          添加截图
        </Button>
        <span className="text-xs text-muted-foreground">
          最多 {MAX_ATTACHMENTS} 张，单张 ≤ {MAX_ATTACHMENT_MB} MB（PNG / JPEG / WebP / GIF）
        </span>
      </div>

      {previews.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {previews.map(({ file, url }) => (
            <div key={`${file.name}-${file.lastModified}`} className="relative">
              {/* 本地预览用 blob URL，不走接口 */}
              <img
                src={url}
                alt={file.name}
                className="size-20 rounded-md border object-cover"
              />
              <button
                type="button"
                aria-label={`移除 ${file.name}`}
                className="absolute -top-1.5 -right-1.5 rounded-full border bg-background p-0.5 text-muted-foreground shadow-sm hover:text-destructive"
                onClick={() => onChange(value.filter((item) => item !== file))}
              >
                <X className="size-3" />
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

/** 消息里的截图列表（用户端 / 管理端共用） */
export function AttachmentList({ attachments }: { attachments: TicketAttachmentDto[] }) {
  if (attachments.length === 0) return null
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {attachments.map((item) => (
        <a
          key={item.id}
          href={attachmentUrl(item.id)}
          target="_blank"
          rel="noreferrer"
          className="group flex flex-col gap-1"
          title={`${item.filename}（${formatAttachmentSize(item.size)}）`}
        >
          <img
            src={attachmentUrl(item.id)}
            alt={item.filename}
            className="size-24 rounded-md border object-cover transition-opacity group-hover:opacity-80"
          />
          <span className="max-w-24 truncate text-[10px] text-muted-foreground">{item.filename}</span>
        </a>
      ))}
    </div>
  )
}
