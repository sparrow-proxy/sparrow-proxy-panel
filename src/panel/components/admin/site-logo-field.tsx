'use client'

import { useRef } from 'react'
import { Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { SiteLogo } from '@/components/brand/site-logo'
import { useDeleteSiteLogo, useUploadSiteLogo } from '@/lib/api/admin'

/**
 * 站点 Logo：上传 / 预览 / 清除。
 *
 * 只管「上传件」。外链地址在父组件的「Logo 地址」输入框里，
 * 两者优先级是 上传件 > 外链 > 内置品牌图标（见 lib/services/site.ts）。
 */
export function SiteLogoField({ logoUrl }: { logoUrl: string }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const upload = useUploadSiteLogo()
  const remove = useDeleteSiteLogo()
  const busy = upload.isPending || remove.isPending

  function onFile(file: File | undefined) {
    if (!file) return
    upload.mutate(file, {
      onSuccess: () => toast.success('Logo 已上传'),
      onError: (error) => toast.error(`上传失败：${error.message}`)
    })
  }

  return (
    <Field>
      <FieldLabel htmlFor="site-logo-file">站点 Logo</FieldLabel>
      <div className="flex items-center gap-4">
        <div className="flex size-16 shrink-0 items-center justify-center rounded-md border bg-muted/40 p-2">
          <SiteLogo src={logoUrl} className="size-full" />
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
            >
              <Upload data-icon="inline-start" />
              {upload.isPending ? '上传中…' : '上传图片'}
            </Button>
            {logoUrl ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() =>
                  remove.mutate(undefined, {
                    onSuccess: () => toast.success('Logo 已清除'),
                    onError: (error) => toast.error(`清除失败：${error.message}`)
                  })
                }
              >
                <Trash2 data-icon="inline-start" />
                清除
              </Button>
            ) : null}
          </div>
          <input
            ref={inputRef}
            id="site-logo-file"
            type="file"
            accept="image/png,image/webp,image/x-icon"
            className="hidden"
            onChange={(event) => {
              onFile(event.target.files?.[0])
              // 清空 value：否则选同一个文件不会再次触发 change
              event.target.value = ''
            }}
          />
          <FieldDescription>
            PNG / WebP / ICO，不超过 2 MB。SVG 请填下方外链地址。
          </FieldDescription>
        </div>
      </div>
    </Field>
  )
}
