'use client'

import { toast } from 'sonner'
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useTicketAssignees, useTicketCategoriesAdmin, useUpdateTicketCategory } from '@/lib/api/admin'
import type { SettingsDto } from '@/lib/api/admin'

/**
 * 工单设置：新工单邮件提醒 + 全局默认处理人 + 每个类别的处理人。
 * 「全局默认处理人」与「类别处理人」都会即时保存（类别走单独接口），
 * 邮箱开关随设置页的保存按钮一起提交。
 */
export function TicketSettings({
  value,
  onChange
}: {
  value: SettingsDto['ticket']
  onChange: (next: SettingsDto['ticket']) => void
}) {
  const assignees = useTicketAssignees()
  const categories = useTicketCategoriesAdmin()
  const updateCategory = useUpdateTicketCategory()

  const options = assignees.data ?? []

  return (
    <div className="max-w-2xl">
      <FieldGroup>
        <Field orientation="horizontal">
          <Switch
            id="ticket-email-notify"
            checked={value.emailNotify}
            onCheckedChange={(checked) => onChange({ ...value, emailNotify: checked })}
          />
          <FieldContent>
            <FieldLabel htmlFor="ticket-email-notify">新工单邮件提醒</FieldLabel>
            <FieldDescription>
              开启后，新工单会自动给处理人发一封提醒邮件（需先在「邮件」里配置服务商）。
            </FieldDescription>
          </FieldContent>
        </Field>

        <Field>
          <FieldLabel>默认处理人</FieldLabel>
          <Select
            value={value.defaultAssigneeId ?? 'none'}
            onValueChange={(next) =>
              onChange({ ...value, defaultAssigneeId: next === 'none' ? null : next })
            }
          >
            <SelectTrigger className="w-full sm:w-72" aria-label="默认处理人">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">不指定（留待手动分派）</SelectItem>
              {options.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.username}（{item.email}）
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldDescription>
            类别没有单独配置处理人时，新工单分给这个人；都没有就保持「未分派」。
          </FieldDescription>
        </Field>

        <div className="flex flex-col gap-3 rounded-lg border p-4">
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-medium">按类别分派</span>
            <span className="text-xs text-muted-foreground">
              用户提交时选择的类别决定工单落到谁头上，修改后即时生效（只影响新工单）。
            </span>
          </div>

          {categories.isPending ? <Skeleton className="h-24 w-full" /> : null}
          {categories.isError ? (
            <p className="text-xs text-destructive">类别加载失败，请刷新重试。</p>
          ) : null}

          {(categories.data ?? []).map((category) => (
            <div
              key={category.id}
              className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 first:border-t-0 first:pt-0"
            >
              <div className="flex flex-col gap-0.5">
                <span className="text-sm">
                  {category.name}
                  {category.isFallback ? (
                    <span className="ml-2 text-xs text-muted-foreground">兜底类别</span>
                  ) : null}
                </span>
                {category.assigneeName ? (
                  <span className="text-xs text-muted-foreground">当前处理人：{category.assigneeName}</span>
                ) : null}
              </div>
              <Select
                value={category.assigneeId ?? 'none'}
                onValueChange={(next) =>
                  updateCategory.mutate(
                    { id: category.id, assigneeId: next === 'none' ? null : next },
                    {
                      onSuccess: () => toast.success(`已更新「${category.name}」的处理人`),
                      onError: (error) => toast.error(error.message)
                    }
                  )
                }
                disabled={updateCategory.isPending}
              >
                <SelectTrigger className="w-56" aria-label={`${category.name} 处理人`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">跟随默认处理人</SelectItem>
                  {options.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.username}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ))}
        </div>
      </FieldGroup>
    </div>
  )
}
