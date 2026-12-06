# MCP 运营端点

> 一句话：**把后台的管理动作暴露成 MCP 工具，让本地 Agent（OpenCode / Claude Desktop 等）用 `spm_` Token 直接运营站点，不共享浏览器会话，也不复用用户 PAT。**

## 1. 定位与边界

| 能力 | 说明 |
|---|---|
| 端点 | `POST /api/v1/mcp`（Streamable HTTP，无状态；`GET` 返回 405） |
| 协议 | 通过 `mcp-handler@2` + `@modelcontextprotocol/server@2` 实现，兼容 2026-07-28 与 2025-06-18 |
| 凭据 | `Authorization: Bearer spm_<48 hex>`，仅此端点有效 |
| 开关 | `settings` 表 key=`mcp` 的 `enabled`，默认关闭；关闭时一律 403 `MCP_DISABLED` |
| 权限 | 工具声明的权限点，取 **Token scopes ∩ 账号角色权限点** |
| 审计 | 所有写操作落 `audit_logs`，`meta.via = 'mcp'` |

**不暴露的域**：插件安装/卸载、支付网关密钥、角色与权限点维护、`/setup` 初始化、登录注册（`auth/**`）、节点 Agent 通信（`agent/**`）、密码与邮件测试。这些要么是不可逆的部署动作，要么会绕过凭据隔离。

## 2. 数据模型

`mcp_tokens`（迁移 `drizzle/0005_hard_ultimates.sql`）：

| 列 | 说明 |
|---|---|
| `id` | uuid 主键 |
| `user_id` | 归属管理员，`ON DELETE cascade` |
| `name` | 展示名，用于审计与人眼识别设备 |
| `token_prefix` | 明文前 16 位 + `…`，用于列表展示 |
| `token_hash` | `SHA-256(明文)`，唯一索引，不存明文 |
| `scopes` | `text[]`，工具权限点白名单 |
| `last_used_at` | 节流更新（60s 一次） |
| `expires_at` / `revoked_at` | 过期与吊销；吊销幂等 |

开关存在 `settings` 表（key=`mcp`，`{"enabled":bool}`），不新增表。

## 3. 目录与分层

```
lib/mcp/
├── server.ts          # createMcpHandler + 注册全部工具
├── define-tool.ts     # 统一包装：鉴权 → 权限 → confirm → service → 审计 → 内容映射
└── tools/
    ├── coupons.ts  plans.ts  orders.ts  subscriptions.ts
    ├── nodes.ts    node-groups.ts
    ├── users.ts    insights.ts     # 设置只读、日志、统计
lib/services/mcp.ts    # 开关 + Token 生命周期 + resolveMcpToken
app/api/v1/mcp/route.ts
app/api/v1/admin/mcp/{route.ts,tokens/route.ts,tokens/[id]/route.ts}
```

约束（`pnpm check:layers` 强制）：

- `lib/mcp/**` 不得 `import '@/lib/db'`，也不得出现 `db.*` —— 只能调 `lib/services/*`。
- 单个 `lib/mcp/tools/*.ts` 超过 140 行给出警告，按域拆分。

## 4. 工具清单（46 个）

| 域 | 工具 | 权限点 |
|---|---|---|
| 优惠券 | `coupon_list` `coupon_create` `coupon_update` `coupon_delete` | `admin:coupon:read` / `admin:coupon:write` |
| 商品 | `plan_list` `plan_create` `plan_update` `plan_duplicate` `plan_delete` | `admin:plan:read` / `:write` / `:delete` |
| 订单 | `order_list` `order_get` `order_complete` `order_refund` | `admin:order:read` / `:write` / `:refund` |
| 订阅 | `subscription_list` `subscription_get` `subscription_update` `subscription_extend` `subscription_batch` | `admin:subscription:read` / `:write` |
| 节点 | `node_list` `node_get` `node_create` `node_update` `node_delete` `node_sync` `node_command` | `admin:node:read` / `:write` / `:delete` |
| 节点组/证书 | `node_group_list` `node_group_create` `node_group_update` `certificate_list` `certificate_create` `certificate_delete` | `admin:node:read` / `:write` |
| 用户 | `user_list` `user_get` `user_update` `user_balance` | `admin:user:read` / `:write` / `:balance` |
| 工单 | `ticket_list` `ticket_get` `ticket_categories` `ticket_reply` `ticket_update` | `admin:ticket:read` / `admin:ticket:write` |
| 概览 | `settings_get` `log_list` `stats_overview` `stats_traffic` `stats_revenue` `stats_nodes` | `admin:settings:read` / `admin:log:read` / `admin:dashboard:read` |

约定：

- 工具入参直接复用 `lib/api/{schemas,commerce-schemas,node-schemas,admin-ops}.ts` 的 zod schema，不另写一套校验。
- 返回统一为 `{ok:true,data}` / `{ok:false,error:{code,message,data}}` 的 JSON 文本块，`isError` 与之一致，Agent 可直接读错误码。
- `node_get` 会剥离 `registrationToken`；`node_create` 的一次性注册令牌保留（Agent 拿不到就等于新增失败）。
- `user_update` / `user_balance` / `ticket_reply` / `ticket_update` 的审计由各自 service 内部写，工具层不重复写。
- 工单的自动分派在 `createTicket` 里完成（类别处理人 → 全局默认处理人），MCP 侧只负责读取与回复。
- 破坏性工具必须 `confirm: true`，否则 422 `MCP_CONFIRM_REQUIRED`，审计级别 `warn`。
- 同一 Token 每分钟最多 120 次调用（进程内滑动窗口，`lib/mcp/rate-limit.ts`），超限 429 `MCP_RATE_LIMITED` 并带 `retryAfter` 秒数。

## 5. 鉴权流程

```
POST /api/v1/mcp
  ├─ settings.mcp.enabled === false        → 403 MCP_DISABLED
  ├─ 无 Authorization: Bearer              → 401 MCP_AUTH_REQUIRED
  ├─ SHA-256 比对失败 / 吊销 / 过期 / 用户停用 → 401 MCP_TOKEN_INVALID
  └─ 通过：req.auth = {token, clientId, scopes, extra:{tokenId,tokenName,userId,email,permissions}}
        └─ 每个工具内再做权限点校验（失败 403 PERM_DENIED，data.permission 指明缺哪一项）
```

`mcp-handler` 只负责协议层，不校验凭据；`withMcpAuth` 未使用，鉴权放在 route 里显式做，原因是需要在交给 handler 之前先判断总开关。

## 6. 管理端接口

| 方法 | 路径 | 权限点 | 说明 |
|---|---|---|---|
| GET | `/api/v1/admin/mcp` | `admin:settings:read` | `{enabled, tokens}` |
| PUT | `/api/v1/admin/mcp` | `admin:settings:write` | `{enabled}`，写 `setting.update` 审计 |
| POST | `/api/v1/admin/mcp/tokens` | `admin:settings:write` | 创建 Token，201 返回一次性明文 |
| DELETE | `/api/v1/admin/mcp/tokens/{id}` | `admin:settings:write` | 吊销，204 |

UI 在「系统设置 → MCP」：启用开关、端点地址、按域勾选权限点的 Token 创建表单、一次性明文、OpenCode 配置片段（环境变量版 / 内联版 / CLI 命令）与 Token 列表。

## 7. 接入 OpenCode

```bash
export SPARROW_MCP_TOKEN=spm_xxx
```

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "sparrow-panel": {
        "type": "remote",
        "url": "https://panel.example.com/api/v1/mcp",
        "oauth": false,
        "headers": { "Authorization": "Bearer {env:SPARROW_MCP_TOKEN}" }
      }
    }
  }
}
```

等价 CLI：

```bash
opencode mcp add sparrow-panel --global \
  --url https://panel.example.com/api/v1/mcp \
  --header 'Authorization: Bearer {env:SPARROW_MCP_TOKEN}'
```

必须显式 `oauth: false`：MCP 客户端发现 401 会尝试走 OAuth，而本端点只接受静态 Token。

## 8. 风险与取舍

| 风险 | 处理 |
|---|---|
| Token 泄露 | 一次性明文、只存 hash、可单独吊销、可选有效期；不复用会话或 PAT |
| Agent 误删/误退款 | 破坏性操作强制 `confirm: true`；审计 `warn` 可追溯 |
| 提示注入让 Agent 乱调工具 | 权限点取交集，Token 只勾必要域；默认只读 |
| MCP 协议演进 | 只依赖 `mcp-handler@2` 的无状态模式，无 Redis、无会话粘滞 |
| 单机单体假设 | 与 `overview.md` 一致：无新增外部依赖，限流走进程内计数 |

## 9. 后续

- P1：`settings_get` 目前只读站点/注册/开关，站内告警类配置待补。
- P2：批量导入商品/优惠券（接受数组的 `*_bulk_create`）。
