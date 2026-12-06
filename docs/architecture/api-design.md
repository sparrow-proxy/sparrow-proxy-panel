# API 设计

## 0. 通用约定

| 项 | 约定 |
|---|---|
| 前缀 | `/api/v1/...`（`/api` 下不再有版本目录以外的业务前缀） |
| 编码 | `application/json; charset=utf-8`（订阅接口除外，返回纯文本） |
| 字段命名 | camelCase（数据库用 snake_case，Drizzle 层转换） |
| 时间 | ISO 8601 UTC，如 `2026-10-24T08:00:00.000Z` |
| 金额 | 字符串传递，避免 JS 浮点误差：`"19.90"` |
| 字节 | 数字（字节），前端用格式化函数转 GB/TB |
| 鉴权 | 见 §2，五套独立凭据 |

### 成功响应

单对象直接返回；**分页集合**统一封装：

```json
{
  "data": [ ... ],
  "meta": { "total": 128, "page": 1, "pageSize": 20, "hasMore": false }
}
```

两类例外，直接返回裸数组（没有分页语义）：

| 场景 | 例子 |
|---|---|
| 固定规模的查询列表 | `GET /public/plans`、`GET /user/plans`、`GET /admin/node-groups` |
| 时间序列 | `GET /user/traffic`、`GET /admin/stats/traffic` |

判据：**会分页的用 `{ data, meta }`，不会分页的用数组**。前端 `apiFetch<ListResponse<T>>` 与 `apiFetch<T[]>` 分别对应。

### 错误响应

```json
{
  "statusCode": 422,
  "code": "PLAN_OUT_OF_STOCK",
  "message": "商品库存不足",
  "data": { "field": "planId" }
}
```

`code` 是机器可读错误码，`message` 面向用户（前端可直接展示，或由 i18n key 覆盖）。

### 错误码分段

| 段 | 含义 | 示例 |
|---|---|---|
| `AUTH_*` | 认证与会话 | `AUTH_INVALID_CREDENTIALS` `AUTH_2FA_REQUIRED` `AUTH_TOKEN_EXPIRED` `AUTH_REQUIRED` |
| `PERM_*` | 权限 | `PERM_DENIED` `PERM_SCOPE_MISSING` |
| `TOKEN_*` | 编程凭据（PAT） | `TOKEN_SCOPE_DENIED` `TOKEN_NOT_FOUND` |
| `MCP_*` | MCP 运营端点 | `MCP_DISABLED` `MCP_AUTH_REQUIRED` `MCP_TOKEN_INVALID` `MCP_CONFIRM_REQUIRED` `MCP_RATE_LIMITED` |
| `USER_*` | 用户 | `USER_NOT_FOUND` `USER_DISABLED` `USER_EMAIL_TAKEN` `USER_USERNAME_TAKEN` |
| `INVITE_*` | 邀请码 | `INVITE_CODE_REQUIRED` `INVITE_CODE_INVALID` |
| `TICKET_*` / `ATTACHMENT_*` | 工单与截图 | `TICKET_NOT_FOUND` `TICKET_CLOSED` `TICKET_CATEGORY_NOT_FOUND` `TICKET_ASSIGNEE_NOT_FOUND` `ATTACHMENT_MISSING` `ATTACHMENT_TYPE_INVALID` `ATTACHMENT_TOO_LARGE` `ATTACHMENT_NOT_FOUND` `ATTACHMENT_COUNT_EXCEEDED` |
| `PLAN_*` | 商品 | `PLAN_OUT_OF_STOCK` `PLAN_INACTIVE` |
| `ORDER_*` | 订单 | `ORDER_NOT_FOUND` `ORDER_ALREADY_PAID` `ORDER_EXPIRED` |
| `PAY_*` | 支付 | `PAY_SIGN_INVALID` `PAY_GATEWAY_UNAVAILABLE` `PAY_AMOUNT_MISMATCH` |
| `SUB_*` | 订阅 | `SUB_NOT_FOUND` `SUB_EXPIRED` `SUB_OVERUSED` `SUB_DEVICE_LIMIT` |
| `NODE_*` | 节点 | `NODE_NOT_FOUND` `NODE_DUPLICATED` `NODE_ALREADY_REGISTERED` `NODE_NOT_CONNECTED` `NODE_CERT_EXPIRED` |
| `CORE_*` | 内核发布 | `CORE_RELEASE_UNAVAILABLE` `CORE_RELEASE_RATE_LIMITED` `CORE_VERSION_NOT_FOUND` `CORE_PLATFORM_NOT_FOUND` `CORE_DOWNLOAD_FAILED` |
| `AGENT_*` | 节点通信 | `AGENT_SIGN_INVALID` `AGENT_TIMESTAMP_SKEW` `AGENT_VERSION_TOO_OLD` |
| `PLUGIN_*` | 插件 | `PLUGIN_NOT_INSTALLED` `PLUGIN_PERMISSION_DENIED` `PLUGIN_HOOK_FAILED` `PLUGIN_REPO_FORBIDDEN` `PLUGIN_MANIFEST_INVALID` `PLUGIN_VERSION_INCOMPATIBLE` `PLUGIN_INSTALL_FAILED` |
| `RATE_*` | 限流 | `RATE_LIMITED` |

### 分页

- 管理端用 **keyset（游标）分页**：传 `cursor`（上一页最后一条的排序值），返回 `meta.nextCursor`
- 用户端列表量小，可用 `page`/`pageSize`（上限 100）
- 所有列表接口强制上限，禁止 `limit` 无上限

---

## 1. 路由总览

```
/api/v1
├── auth/          登录、注册、验证码、2FA、找回密码
├── user/          用户端资源（当前登录者）
├── admin/         管理端资源（RBAC）
├── agent/         节点通信（HMAC 签名，独立于用户体系）
├── plugin/        插件回调入口（per-plugin token）
├── mcp/           MCP 协议端点（本地 Agent 运营后台，spm_ 凭据）
├── public/        公开接口（商品列表、公告、站点配置）
└── ...             特殊路径见 §5
```

### 1.1 已实现清单（93 个 handler，与本表逐条核对）

| 域 | 已实现 |
|---|---|
| auth | `login` `logout` `me` `register` `email-code` `password/forgot` `password/reset` |
| setup | `setup`（一次性初始化）、`setup/status` |
| user | `overview` `profile` `password` `sessions`(+`{id}`) `tokens`(+`{id}`) `plans` `plans/{id}` `orders` `orders/{no}` `orders/{no}/cancel` `orders/{no}/pay` `subscriptions` `subscriptions/{id}` `traffic` |
| admin | `plans`(+`{id}`/`duplicate`) `orders`(+`{id}`/`complete`/`refund`) `subscriptions`(+`{id}`/`batch`) `nodes`(+`{id}`/`sync`) `node-groups` `node-certificates`(+`{id}`) `users`(+`{id}`/`balance`/`sessions`) `coupons`(+`{id}`) `logs/{audit,login,tasks,agent}` `settings` `settings/mail/test` `payment/gateways`(+`{key}`/`test`) `payment/default` `stats/{overview,traffic,revenue,nodes}` `jobs/{name}/run` `plugins`(+`{key}`/`jobs`) `plugin-sources` `plugins/install`（501，流水线未实现） `mcp` `mcp/tokens`(+`{id}`) |
| agent | `register` `heartbeat` `config` `traffic` `commands` `commands/{id}/ack` |
| mcp | `mcp`（MCP Streamable HTTP，POST/GET）、`admin/mcp`、`admin/mcp/tokens`(+`{id}`) |
| public | `plans` `site` `status` |
| 特殊 | `/sub/{token}`、`/sub/{token}/info` |

> 下文表格里其余条目是**设计目标**（如 2FA、订阅设备管理与重置流量），尚未实现。

---

## 2. 鉴权模型

五套凭据、三类调用方，**互不复用**，避免一处配置失误导致越权：会话（浏览器）与 PAT（编程）都属于用户身份，但校验路径独立；节点 HMAC、插件 Token、MCP Token 各自独立。

### 2.1 用户 / 管理员

- 浏览器：自建会话，cookie 里放 32 字节随机 id（HttpOnly + Secure + SameSite=Lax），`sessions` 表只存 `SHA-256(id)`
- 编程访问：`Authorization: Bearer spx_xxx`（personal_access_token，带 scope）
- 管理端接口：会话 + 权限点校验（`requirePermission('admin:node:write')`）

#### PAT（API Token）鉴权细则

**只读凭据**：PAT 只能调用用户端 `/api/v1/user` 的 GET 读接口，不能下单、不能改资料/密码、不能管理会话与 Token 本身。

请求方式只有一种：

```
Authorization: Bearer spx_<48 hex>
```

- scheme 大小写不敏感；**不接受** query 参数、cookie、表单里的 token（会经访问日志 / Referer 泄漏）
- 服务端只存 `sha256(token)` 与可读前缀，鉴权时比对摘要
- 校验维度：token 存在、`revoked_at` 为空、未过期、用户 `status = active`；任一不满足统一 **401 `AUTH_REQUIRED`**（不区分「不存在」和「已吊销」，避免枚举）
- `last_used_at` 节流写入：仅当为空或距上次使用超过 60 秒才更新，避免每个请求一次写库
- 有 cookie 会话时以会话为准，浏览器访问不受 scope 限制；只有没有会话时才看 Bearer 头

scope ↔ 接口对应关系：

| scope | 可调用的只读接口 |
|---|---|
| `profile:read` | `GET /user/profile`、`GET /user/overview`、`GET /user/plans`、`GET /user/plans/{id}` |
| `subscription:read` | `GET /user/subscriptions`、`GET /user/subscriptions/{id}` |
| `traffic:read` | `GET /user/traffic` |
| `orders:read` | `GET /user/orders`、`GET /user/orders/{orderNo}` |

scope 不足返回 **403 `TOKEN_SCOPE_DENIED`**，`data.scope` 给出缺少的 scope。

**明确不接受 PAT 的端点**（继续只认 cookie 会话，代码里走 `requireApiSession()` / `requirePermission()`）：

| 范围 | 原因 |
|---|---|
| `/api/v1/auth/**` | 登录/登出/注册/验证码/找回密码，编程凭据不参与 |
| `/api/v1/user/password` | 不能改密 |
| `/api/v1/user/sessions`、`/api/v1/user/sessions/{id}` | 不能查看/踢登录设备 |
| `/api/v1/user/tokens`、`/api/v1/user/tokens/{id}` | 只读凭据不能自我提权或管理其它凭据 |
| 用户端所有 POST / PATCH / DELETE（含下单、取消、支付、改订阅） | PAT 是只读凭据 |
| `/api/v1/admin/**` | 管理端走 RBAC 权限点，PAT 不参与 |

实现：`lib/auth/token.ts`（`resolveAccessToken`）+ `lib/auth/guard.ts`（`requireUserApi(req, scope)`）。

### 2.2 节点（Agent）

请求头：

| Header | 说明 |
|---|---|
| `X-Node-Id` | 节点 ID（uuid） |
| `X-Timestamp` | Unix 毫秒时间戳 |
| `X-Nonce` | 随机串（16 字节 hex），防重放 |
| `X-Signature` | `HMAC-SHA256(secret, <canonical>)` 的 hex |

canonical 构造（**必须逐字节一致**，双方实现放同一份测试向量）：

```
METHOD \n PATH \n TIMESTAMP \n NONCE \n SHA256(body)
```

校验规则：
1. `timestamp` 与服务器时间偏差 ≤ 5 分钟
2. `nonce` 在 10 分钟内未出现（进程内存 Map + TTL；单机场景足够）
3. HMAC 常量时间比较（`hmac.Equal`）
4. `secret` 每节点独立，轮换时支持双密钥过渡期（旧密钥 24h 内有效）

### 2.3 插件

`Authorization: Bearer <plugin_token>`，token 由面板签发，绑定 `plugin_id` + 权限点。插件调用面板内部 API 时使用，插件卸载即失效。

### 2.4 MCP（本地 Agent 运营）

`Authorization: Bearer spm_<48 hex>`，与 PAT 的 `spx_` 前缀区分，只对 `/api/v1/mcp` 生效。

- 校验顺序：MCP 总开关（`settings.mcp.enabled`）→ Bearer 是否存在 → `SHA-256` 比对 `mcp_tokens.token_hash` → 未吊销、未过期、用户 `status=active`。
- 权限 = **Token scopes ∩ 账号角色权限点**（角色为 `'*'` 时取 scopes 全集）；每个工具声明一个权限点，缺失时直接拒绝，不做降级。
- 破坏性工具（删除、退款、调余额、批量调整、手动完成订单）必须显式传 `confirm: true`。
- 每次写操作都写 `audit_logs`，`meta` 带 `{via:'mcp', tokenId, tokenName, tool}`；节点相关操作与后台页面口径一致。
- 详细设计见 [mcp-server.md](./mcp-server.md)。

---

## 3. 用户端接口

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/v1/auth/register` | 注册（邮箱 + 密码 + 验证码 + 可选邀请码；开启「仅邀请码注册」时邀请码必填，缺失 422 `INVITE_CODE_REQUIRED`，无效 422 `INVITE_CODE_INVALID`） |
| POST | `/api/v1/auth/login` | 登录 |
| POST | `/api/v1/auth/logout` | 登出 |
| POST | `/api/v1/auth/email-code` | 发送邮箱验证码（注册/找回密码共用） |
| POST | `/api/v1/auth/2fa/verify` | 2FA 校验（登录第二步，**未实现**） |
| POST | `/api/v1/auth/password/forgot` | 找回密码（发邮件） |
| POST | `/api/v1/auth/password/reset` | 重置密码 |
| GET | `/api/v1/user/profile` | 个人信息（id / username / email / telegramId / roleCode / twoFactorEnabled / createdAt / lastLoginAt；不含密码与 2FA 密钥）；**支持 PAT（`profile:read`）** |
| PATCH | `/api/v1/user/profile` | 修改资料（`username` / `telegramId`，邮箱不可改；用户名大小写不敏感唯一，冲突 409 `USER_USERNAME_TAKEN`） |
| POST | `/api/v1/user/password` | 修改密码（当前密码错误 422 `AUTH_INVALID_CREDENTIALS`；新旧相同 422 `AUTH_PASSWORD_UNCHANGED`；成功后吊销除当前会话外的全部会话） |
| GET | `/api/v1/user/sessions` | 登录设备列表（ip / userAgent / current / createdAt / lastSeenAt / expiresAt） |
| DELETE | `/api/v1/user/sessions/{id}` | 吊销自己的会话（吊销当前会话等同登出并清 cookie；非本人 404 `SESSION_NOT_FOUND`） |
| GET | `/api/v1/user/overview` | 首页概览（配额、到期、最近订单、公告）；**支持 PAT（`profile:read`）** |
| GET | `/api/v1/user/plans` | 可购买商品；**支持 PAT（`profile:read`）** |
| GET | `/api/v1/user/plans/{id}` | 商品详情；**支持 PAT（`profile:read`）** |
| POST | `/api/v1/user/orders` | 下单（返回支付信息） |
| GET | `/api/v1/user/orders` | 订单列表；**支持 PAT（`orders:read`）** |
| GET | `/api/v1/user/orders/{orderNo}` | 订单详情；**支持 PAT（`orders:read`）** |
| POST | `/api/v1/user/orders/{orderNo}/cancel` | 取消订单 |
| POST | `/api/v1/user/orders/{orderNo}/pay` | 触发支付（返回网关跳转 URL） |
| GET | `/api/v1/user/subscriptions` | 订阅列表；**支持 PAT（`subscription:read`）** |
| GET | `/api/v1/user/subscriptions/{id}` | 订阅详情（含各格式订阅链接）；**支持 PAT（`subscription:read`）** |
| PATCH | `/api/v1/user/subscriptions/{id}` | 修改设备数/限速/格式 |
| POST | `/api/v1/user/subscriptions/{id}/reset` | 重置流量（计费或权限控制） |
| POST | `/api/v1/user/subscriptions/{id}/devices` | 踢下线（清设备记录） |
| GET | `/api/v1/user/traffic` | 流量明细（按时间范围聚合）；**支持 PAT（`traffic:read`）** |
| GET | `/api/v1/user/tokens` | API Token 列表（只回 prefix / scopes / createdAt / lastUsedAt / expiresAt / revokedAt）；**不接受 PAT** |
| POST | `/api/v1/user/tokens` | 创建 Token（`name` / `scopes` / `expiresInDays`；明文只在响应里返回一次，库内只存 sha256 + 前缀） |
| DELETE | `/api/v1/user/tokens/{id}` | 吊销 Token（幂等；非本人 404 `TOKEN_NOT_FOUND`） |
| GET | `/api/v1/user/invite` | 我的邀请码 / 已邀请人数 / 邀请来源（邀请人邮箱打码） |
| GET | `/api/v1/user/invite/users` | 我邀请的人（邮箱打码，最多 100 条） |
| GET | `/api/v1/user/tickets` | 我的工单（按状态筛选，分页） |
| POST | `/api/v1/user/tickets` | 提交工单（`categoryId` / `subject` / `content`；按类别自动分派处理人并邮件提醒） |
| GET | `/api/v1/user/tickets/{id}` | 工单详情（不返回内部备注；非本人 404 `TICKET_NOT_FOUND`） |
| POST | `/api/v1/user/tickets/{id}/messages` | 用户补充/回复（工单转回待处理；已关闭 422 `TICKET_CLOSED`） |
| POST | `/api/v1/user/tickets/{id}/close` | 关闭自己的工单 |
| GET | `/api/v1/user/ticket-categories` | 可选的问题类别（含兜底类别） |
| POST | `/api/v1/user/ticket-attachments` | 上传工单截图（multipart，字段 `file`；图片 ≤ 5 MB），返回附件 id |
| GET | `/api/v1/user/ticket-attachments/{id}` | 读取截图（工单归属人或工单管理员；其余 404） |
| GET | `/api/v1/user/notifications` | 站内信 |

---

## 4. 管理端接口

统一前缀 `/api/v1/admin`，全部走 `requirePermission`。

| 方法 | 路径 | 权限点 |
|---|---|---|
| GET | `/admin/stats/overview` | `admin:dashboard:read` |
| GET | `/admin/stats/{metric}` | `admin:dashboard:read` |
| CRUD | `/admin/plans` | `admin:plan:read` / `write` / `delete` |
| POST | `/admin/plans/{id}/duplicate` | `admin:plan:write` |
| GET | `/admin/orders` | `admin:order:read` |
| POST | `/admin/orders/{id}/complete` | `admin:order:write`（手动完成） |
| POST | `/admin/orders/{id}/refund` | `admin:order:refund` |
| GET | `/admin/subscriptions` | `admin:subscription:read` |
| PATCH | `/admin/subscriptions/{id}` | `admin:subscription:write` |
| POST | `/admin/subscriptions/batch` | `admin:subscription:write`（批量改配额/延期） |
| GET | `/admin/nodes` | `admin:node:read` |
| POST | `/admin/nodes` | `admin:node:write` |
| PATCH | `/admin/nodes/{id}` | `admin:node:write` |
| DELETE | `/admin/nodes/{id}` | `admin:node:delete` |
| POST | `/admin/nodes/{id}/sync` | `admin:node:write`（触发下发） |
| GET | `/admin/node-groups` | `admin:node:read` |
| GET | `/admin/node-certificates` | `admin:node:read` |
| POST | `/admin/node-certificates` | `admin:node:write`（含 ACME 申请） |
| GET | `/admin/users` | `admin:user:read`（列表含 `inviter` 邀请来源） |
| GET | `/admin/users/{id}/invite` | `admin:user:read`（邀请码 / 邀请人完整邮箱 / 已邀请人数） |
| PATCH | `/admin/users/{id}` | `admin:user:write`（角色、状态、备注） |
| POST | `/admin/users/{id}/balance` | `admin:user:balance` |
| POST | `/admin/users/{id}/subscription` | `admin:user:write`（手工开通） |
| POST | `/admin/users/{id}/kick` | `admin:user:write` |
| GET | `/admin/users/{id}/sessions` | `admin:user:read` |
| GET | `/admin/tickets` | `admin:ticket:read`（按状态 / 类别 / 处理人筛选，`assigneeId=unassigned` 看未分派） |
| GET | `/admin/tickets/{id}` | `admin:ticket:read`（完整对话，含内部备注） |
| PATCH | `/admin/tickets/{id}` | `admin:ticket:write`（改状态 / 处理人 / 类别） |
| POST | `/admin/tickets/{id}/messages` | `admin:ticket:write`（回复；`internal=true` 只写内部备注） |
| GET | `/admin/ticket-categories` | `admin:ticket:read`（类别 + 默认处理人） |
| PATCH | `/admin/ticket-categories/{id}` | `admin:ticket:write`（设置该类别处理人） |
| GET | `/admin/ticket-assignees` | `admin:ticket:read`（可指派的管理员账号） |
| DELETE | `/admin/users/{id}/sessions/{sid}` | `admin:user:write` |
| GET | `/admin/plugins` | `admin:plugin:read` |
| POST | `/admin/plugins/preview` | `admin:plugin:write`（解析 git URL，返回 manifest 与权限，不落库） |
| POST | `/admin/plugins/install` | `admin:plugin:write`（异步任务，返回 taskId） |
| GET | `/admin/plugins/{key}/install-status` | `admin:plugin:read`（安装/升级进度） |
| POST | `/admin/plugins/{key}/update` | `admin:plugin:write`（装到新目录，探活后切换） |
| POST | `/admin/plugins/{key}/rollback` | `admin:plugin:write`（切回 `previous_version`） |
| POST | `/admin/plugins/{key}/restart` | `admin:plugin:write` |
| PATCH | `/admin/plugins/{key}` | `admin:plugin:write`（配置/启停/授权范围） |
| DELETE | `/admin/plugins/{key}` | `admin:plugin:delete` |
| GET | `/admin/plugins/{key}/logs` | `admin:plugin:read` |
| GET | `/admin/plugins/{key}/jobs` | `admin:plugin:read`（定时任务与最近运行） |
| GET | `/admin/plugin-sources` | `admin:plugin:read` |
| POST | `/admin/plugin-sources` | `admin:plugin:write` |
| POST | `/admin/plugin-sources/{id}/sync` | `admin:plugin:write` |
| GET | `/admin/logs/audit` | `admin:log:read` |
| GET | `/admin/logs/login` | `admin:log:read` |
| GET | `/admin/logs/tasks` | `admin:log:read` |
| GET | `/admin/settings` | `admin:settings:read` |
| PUT | `/admin/settings` | `admin:settings:write` |
| POST | `/admin/settings/mail/test` | `admin:settings:write`（用当前配置发测试信） |
| POST | `/admin/settings/logo` | `admin:settings:write`（multipart `file`；PNG/WebP/ICO，≤ 2 MB） |
| DELETE | `/admin/settings/logo` | `admin:settings:write`（清除上传件，回落到外链/内置图标） |
| GET | `/admin/agent/release` | `admin:settings:read`（当前 Agent 版本 / 平台 / 是否命中缓存） |
| GET | `/admin/payment/gateways` | `admin:settings:read`（渠道声明 + 脱敏配置） |
| PUT | `/admin/payment/gateways/{key}` | `admin:settings:write`（`••••` 表示不修改密钥） |
| POST | `/admin/payment/gateways/{key}/test` | `admin:settings:write`（逐项 checks） |
| PUT | `/admin/payment/default` | `admin:settings:write`（默认渠道） |
| POST | `/admin/jobs/{name}/run` | `admin:settings:write`（手动触发定时任务） |
| GET | `/admin/stats/{overview,traffic,revenue,nodes}` | `admin:dashboard:read` |
| GET | `/admin/coupons` | `admin:coupon:read` |
| CRUD | `/admin/coupons` | `admin:coupon:write` |
| GET | `/admin/roles` | `admin:role:read` |

---

## 5. 特殊路径（不在标准 REST 风格内）

| 路径 | 说明 |
|---|---|
| `GET /api/v1/public/plans` | 商品列表（匿名可访问，带缓存头） |
| `GET /api/v1/public/site` | 站点配置（站点名、Logo、公告、是否开放注册） |
| `GET /api/v1/public/site/logo?v=<sha256 前 16 位>` | 站点 Logo 二进制（公开；带正确 `v` 时 `immutable` 缓存一年，不带 `v` 时 `max-age=60` + ETag/304；没有上传件返回 404） |
| `GET /sub/{token}` | 订阅输出（纯文本，格式由 `?format=` 或 Accept 头决定） |
| `GET /sub/{token}/info` | 订阅信息（JSON，用户端"订阅设置"用） |
| `POST /api/v1/pay/{gateway}/callback` | 支付回调（网关插件注册） |
| `POST /api/v1/plugin/callback/{pluginKey}` | 插件主动回调 |
| `GET /api/v1/public/status` | 面板状态（供节点/监控探活） |
| `GET /api/v1/public/agent/release` | Agent 发布元信息：**实时代理 GitHub Release**（版本 / 平台 / 下载地址 / sha256）；Release 无可用资产返回 `source: "none"`，GitHub 不可达返回 503 |
| `GET /api/v1/public/core/release?kind=` | 内核（`sing-box` / `xray`）发布元信息，同样代理 GitHub Release；`assets[platform].url` 指向下面的中转下载 |
| `GET /api/v1/public/core/download/{kind}/{version}/{platform}` | 内核二进制中转下载；只放行清单里出现过的三元组（白名单），流式转发上游，响应头带 `x-sparrow-sha256` |

订阅输出要点：
- 返回体为纯文本（`content-type: text/plain; charset=utf-8`）
- 格式解析顺序：`?format=` → 旧链接的 `?target=` → `Accept` 头 → 默认 `clash`
  - `clash`：`clash` / `clash-meta` / `yaml` / `meta`
  - `v2ray`：`v2ray` / `v2rayng` / `vmess` / `xray`
  - `singbox`：`singbox` / `sing-box` / `sing_box` / `json`
- `content-disposition` 的文件名用站点名（中文走 RFC 5987 `filename*`，ASCII 兜底 `subscription`），
  扩展名依次为 `yaml` / `txt` / `json`
- `Cache-Control: private, max-age=60`；`ETag` 由「订阅 id + 格式 + 已用流量 + 状态 + 到期时间 + 节点数」拼成，
  命中 `If-None-Match` 返回 304
- 附带 `subscription-userinfo` 与 `profile-update-interval: 24`
- 订阅不可用（过期/超量/暂停）时返回 200 + 纯文本说明，客户端不会当成网络错误
- 目前**没有按 token 限流**（旧文档写的 429 限流未实现）

输出内容（`src/panel/lib/subscription/rules.ts`）：

| 格式 | 结构 |
|---|---|
| `clash` | `proxies` + 10 个 `proxy-groups`：节点选择 / 自动选择（`url-test`，gstatic 204，300s，tolerance 50）/ AI 服务 / 流媒体 / 电报 / 哔哩哔哩 / 苹果服务 / 微软服务 / 国内直连 / 广告拦截，规则以 `- MATCH,节点选择` 收尾 |
| `singbox` | `dns.servers` 用 1.12+ 新格式 `{type: "https", tag, server}`；同名 selector / urltest / 分服务出站；`route.rules` 的 `final` 指向节点选择 |
| `v2ray` | 只输出 vless / vmess / trojan / shadowsocks（hysteria2 / tuic 没有 v2ray 出站格式），`streamSettings` 按协议能力矩阵收口 |

规则**全部内联**域名后缀与 CIDR，不引用远程 `rule_set`：实测拉不到 `raw.githubusercontent.com`
时 sing-box 会 `WARN … initialize rule-set take too much time` 后 `FATAL start service`，
整份配置起不来。sing-box 1.12 起也移除了 geosite / geoip 内置库，所以「国内直连」在
sing-box 侧只覆盖内网网段，CN 分流只在 Clash 输出里生效（`GEOSITE,cn` + `GEOIP,CN`）。

---

## 6. Agent 协议

Base：`/api/v1/agent`，全部需要 HMAC 签名。

| 方法 | 路径 | 说明 | 频率 |
|---|---|---|---|
| POST | `/agent/register` | 首次注册（一次性 registration token 换取 node_id + secret） | 一次 |
| POST | `/agent/heartbeat` | 心跳：状态、指标、版本、在线用户数 | 30s |
| GET | `/agent/config` | 拉取节点配置（含 `version`） | 变化时 + 5min 兜底 |
| POST | `/agent/traffic` | 上报流量（批量，幂等） | 30s |
| POST | `/agent/events` | 上报事件（崩溃、证书过期等） | 事件驱动 |
| GET | `/agent/commands` | 拉取待执行命令（长轮询，最长 25s） | 长轮询 |
| POST | `/agent/commands/{id}/ack` | 命令回执（成功/失败 + 结果） | 事件驱动 |
| GET | `/agent/version` | 面板要求的最低 Agent 版本 | 心跳时附带 |
| GET | `/agent/download/{artifact}` | 二进制/证书/geo 文件下载 | 事件驱动 |

### 6.1 注册

```jsonc
// POST /api/v1/agent/register
// Header: X-Registration-Token（一次性，面板生成）
{ "hostname": "hk-01", "ip": "1.2.3.4", "agentVersion": "1.0.0", "os": "linux", "arch": "amd64" }
```

响应：

```jsonc
{
  "nodeId": "uuid",
  "nodeSecret": "…",       // 仅此一次返回，之后不可再取
  "heartbeatInterval": 30,
  "configPollInterval": 300
}
```

注册是**幂等拒绝**语义：节点一旦注册成功（`agent_secret_hash` 非空），再次携带同一令牌
注册会返回 `409 NODE_ALREADY_REGISTERED`，不会覆写密钥。令牌 24 小时内可重复使用，
而该路由无登录态，因此必须靠这一层保护避免令牌泄露后被他人抢先注册顶替节点。

若节点创建时「对外域名」留空，`host` 为 NULL，面板会用本次注册请求的来源 IP
（`x-forwarded-for` / `x-real-ip`，由反向代理写入）自动回填；来源 IP 属于私网/保留段时
保持 NULL，节点显示为「待接入」，且不会出现在订阅里（没有可用接入地址）。

### 6.2 心跳

```jsonc
// POST /api/v1/agent/heartbeat
{
  "status": "online",
  "cpu": 12.5, "memory": 43.1, "disk": 61.0,
  "netRx": 1024000, "netTx": 2048000,
  "onlineUsers": 37,
  "agentVersion": "1.0.0",
  "coreVersion": "1.12.0",
  "core": "sing-box",
  "coreError": "FATAL start inbound: listen tcp 0.0.0.0:443: bind: address already in use",
  "reportedAt": "2026-10-24T08:00:00Z"
}
```

`cpu`/`memory`/`disk` 是百分比（0-100）。Agent 在 Linux 上直接读 `/proc/stat`、
`/proc/meminfo` 和根分区 `statfs`，`netRx`/`netTx` 取 `/proc/net/dev` 各网卡
（排除回环）的开机累计字节数。CPU 需要两次采样求差，因此进程启动后的第一次心跳
上报 0，之后每次心跳给出上一个心跳周期内的平均占用。非 Linux 平台（本地开发机）
这些字段恒为 0。

`coreError` 只在 `status` 为 `offline` 时出现，内容是内核自己写到 stdout/stderr
的最后 2KB（TrimSpace 后）。内核自带的 `check` 子命令只校验语法，端口被占用、
证书无效、协议组合非法（如 tuic + REALITY）这类问题只有真正 `run` 起来才会暴露，
而且表现为启动后几百毫秒内 FATAL 退出。Agent 因此会在启动后等 1.5 秒确认进程
仍在，失败就把这段输出带给面板，节点详情页直接展示，管理员不用登机器看日志。
内核正常时该字段缺省，面板落库为 NULL。

响应：

```jsonc
{ "ack": true, "configVersion": 42, "minAgentVersion": "1.0.0" }
```

### 6.3 拉取配置

```jsonc
// GET /api/v1/agent/config
// Request: X-Config-Version: 41
// Response 200
{
  "version": 42,
  "core": "sing-box",
  "config": { /* 内核配置 JSON */ },
  "rules": {
    "users": [ { "email": "u_xxx", "uid": 1001, "limit": 10737418240, "downloadSpeed": 0, "uploadSpeed": 0 } ]
  },
  "certificates": [ { "name": "cert-a", "cert": "…", "key": "…" } ],
  "reload": true
}
```

若 `X-Config-Version` 与当前一致 → 返回 `304 Not Modified`（省流量，节点常在弱网）。

#### 协议能力矩阵

sing-box 的 inbound 结构不是「所有协议都能随便组合」。面板下发配置前会先按下面的矩阵收敛
（实现见 `lib/agent/protocol-capabilities.ts`），非法组合在创建/更新节点时就会被拒绝：

| 协议 | TLS | REALITY | 传输层 | 合法组合 |
|---|---|---|---|---|
| vless / vmess / trojan | 可选 | 可选 | 可选 | `{none, tls, reality}` × `{tcp, ws, grpc, http}` |
| shadowsocks | **不可用** | 不可用 | **不可用** | `none` × `tcp` |
| hysteria2 / tuic | **必须** | **不可用** | **不可用** | `tls` × `tcp` |

依据（sing-box v1.14.7 源码 + 真机 `check` / `run` 验证）：

- `option/shadowsocks.go` 的 inbound/outbound 都没有 TLS 容器，inbound 也没有 transport；
  带上就报 `inbounds[0].tls: json: unknown field "tls"`。
- `protocol/hysteria2/inbound.go` 与 `protocol/tuic/inbound.go` 都是
  `options.TLS == nil || !options.TLS.Enabled → TLS required`——注意 `check` 能过，`run` 才炸。
- REALITY 只在 TCP 系协议上有实现：tuic 带 reality 能通过 `check`，
  `run` 时报 `unsupported usage for reality`；REALITY 也不能同时带证书（`certificate is unavailable in reality`）。
- `_V2RayTransportOptions.Type` 的枚举只有 `http, ws, quic, grpc, httpupgrade`，
  **kcp 在内核里根本不存在**（`unknown transport type: kcp`）。面板因此不再提供 kcp/quic；
  库里已有的历史值在下发时被收敛成 `tcp`。

三处都走同一张表：下发内核配置（`lib/agent/config.ts`）、渲染订阅（`lib/subscription/render.ts`）、
建节点表单（`components/admin/node/node-create-dialog.tsx`，切换协议时自动收敛非法选项）。

#### 证书

`tlsMode = tls` 时，证书内容**直接内联**在下发的 `tls.certificate` / `tls.key` 数组里，
不走文件路径：

```jsonc
"tls": {
  "enabled": true,
  "server_name": "a.example.com",
  "alpn": ["h2", "http/1.1"],
  "certificate": ["-----BEGIN CERTIFICATE-----\n…"],
  "key": ["-----BEGIN PRIVATE KEY-----\n…"]
}
```

原因：Agent 侧的 `internal/cache.SaveCertificates` 没有任何调用点（证书从未落盘），
而且 `sparrow-agent.service` 的 `ReadWritePaths` 里也没有 `/etc/sparrow`。
下发路径只会让内核报 `missing certificate`。sing-box 的 `InboundTLSOptions` 同时支持内联与路径两种写法。

节点没绑定证书时，面板下发 `insecure: true`（`certificate`/`key` 都为空 + insecure 时内核会自动生成自签证书），
订阅侧同步带上 `skip-cert-verify` / `insecure` / `allowInsecure`，保证至少能连上。

QUIC 系协议（hysteria2/tuic）的 ALPN 由协议自己定（h3），面板不替它指定。

#### 内核配置里的入站用户

面板下发的 `config.inbounds[0].users` 只包含 **sing-box 认识的字段**，多余的字段会被内核
直接拒绝（`json: unknown field "email"`），导致 Agent 保留旧配置、内核根本没起来：

| 协议 | users 条目字段 |
|---|---|
| vless | `name` / `uuid` / `flow`（可选） |
| vmess | `name` / `uuid` |
| trojan、hysteria2、shadowsocks | `name` / `password`（shadowsocks 的加密方法在 inbound 顶层 `method`） |
| tuic | `name` / `uuid` / `password` |

`name` 填用户的邮箱（同一邮箱开多个订阅时追加 `#<uid>` 后缀区分）。sing-box 服务端把
`users[].name` 当作用户标识回填到 `metadata.User`，Agent 再按这个名字反查面板 uid。

凭据（uuid / password）由「订阅 token + 节点 id」派生，与订阅里下发给客户端的完全是同一份
（见 `lib/subscription/credentials.ts`）——两边算法不一致的话，客户端拿到的凭据在节点上会被内核拒绝。

`rules.users` 里的 `email → uid` 映射由 Agent 侧 `core.BindUsers(kernel, resp.Rules.Users)`
在应用配置前注入（内核配置里没有 uid 字段，这层映射只能靠面板下发）。

#### REALITY

`tlsMode = reality` 时，面板下发：

```jsonc
"tls": {
  "enabled": true,
  "server_name": "www.example.com",
  "reality": {
    "enabled": true,
    "handshake": { "server": "www.example.com", "server_port": 443 },
    "private_key": "<base64url 的 32 字节私钥>",
    "short_id": "<16 位 hex>"
  }
}
```

- `private_key`：X25519 私钥原始 32 字节的 base64url 编码，面板生成后用 MASTER_KEY 加密落库
  （`nodes.reality_private_key`），下发时解密。sing-box 会拒绝解码后不是 32 字节的 key。
- `short_id`：两端都按 hex 解码，解码后最长 8 字节。
- `server_name` 必填：sing-box 把它放进证书允许名单，同时它也是 REALITY 的握手伪装目标；
  节点没填时面板用 `DEFAULT_REALITY_SERVER` 兜底。
- 公钥写进订阅（`reality-opts.public-key` / `reality.public_key`），客户端拿它加密握手。


### 6.4 流量上报

```jsonc
// POST /api/v1/agent/traffic
{
  "seq": 1024,                       // 单调递增，用于幂等去重
  "items": [
    { "uid": 1001, "upload": 1048576, "download": 10485760 },
    { "uid": 1002, "upload": 0, "download": 524288 }
  ]
}
```

幂等规则：面板记录每个节点已处理的 `max_seq`，`seq <= max_seq` 的请求直接忽略并返回 200（保证重试安全）。

响应 `{ "accepted": 3, "seq": 1024 }`，返回 `202`（异步落库）。

### 6.5 命令

```jsonc
// GET /api/v1/agent/commands  （长轮询，最长 25s）
{
  "commands": [
    { "id": "uuid", "command": "reload_config", "payload": {}, "issuedAt": "..." }
  ]
}
```

命令类型：`reload_config` / `restart_core` / `upgrade_core` / `update_agent` / `set_log_level` / `sync_now`。
执行完调用 `POST /agent/commands/{id}/ack`，body `{ "status": "success", "result": {...} }`。

- `upgrade_core` 的 payload 是 `{ "kind": "sing-box" | "xray" }`（面板按节点的 `core` 字段填），
  Agent 从 `/api/v1/public/core/release` 取清单下载安装，成功后重启内核
- `update_agent` 由 Agent 走 `internal/update`（`source=panel` 时请求
  `/api/v1/public/agent/release`），替换二进制后提示重启服务生效

管理端下发入口：`POST /api/v1/admin/nodes/{id}/commands`（需要 `admin:node:write`），
body `{ "command": "restart_core" }`；节点未接入 Agent 返回 409 `NODE_NOT_CONNECTED`。

---

## 7. 限流

| 范围 | 限制 |
|---|---|
| 登录接口 | 5 次 / 分钟 / IP；连续失败 10 次锁定 15 分钟 |
| 注册接口 | 3 次 / 小时 / IP |
| 订阅输出 | 10 次 / 分钟 / token；60 次 / 小时 / IP |
| Agent 心跳 | 120 次 / 分钟 / node_id（容忍时钟漂移与重试） |
| Agent 配置拉取 | 30 次 / 分钟 / node_id |
| 通用 API | 用户 600 次 / 分钟；管理端 1200 次 / 分钟 |
| 插件安装 / 升级 | 5 次 / 小时（单实例），防止被当成任意 git 拉取代理 |

上表是**目标值**，REST 侧尚未实现（`lib/rate-limit.ts` 还不存在，登录/注册等接口目前只靠 Argon2id 与失败计数）。
已落地的只有 MCP 运营端点：按 Token 维度 120 次 / 分钟，进程内滑动窗口，代码在 `lib/mcp/rate-limit.ts`。

实现约定：进程内滑动窗口计数（Map + 过期清理）；`proxy.ts` 只做基于 cookie 的粗粒度拦截（例如未登录跳登录页），不承担业务限流。
单机单实例下无需分布式限流；多副本场景再替换为 PG 表或 Redis 实现（实现收敛在单个文件内）。

## 8. 版本与兼容

- URL 版本：`/api/v1` 固定，破坏性变更走 `/api/v2`（并保留 v1 至少 3 个月）
- **契约先行**：`packages/contracts` 的 zod schema 是唯一真相，改字段流程见 [契约变更流程](../frontend/frontend-architecture.md#9-契约变更流程)
- Agent 向后兼容：面板维护 `minAgentVersion`，新字段只增不删；Agent 遇到未知字段忽略
- 契约漂移检测：CI 重新生成 OpenAPI 与 Go client，`git diff --exit-code` 不通过即失败
