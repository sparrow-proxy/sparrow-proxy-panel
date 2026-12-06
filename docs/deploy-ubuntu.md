# 部署手册

两个脚本，各管一件事：

| 脚本 | 在哪跑 | 干什么 |
|---|---|---|
| `deploy/bootstrap.sh` | 服务器（远端推送执行） | **只装环境**：Docker + compose 插件 + git；swap / ufw 可选 |
| `deploy/up.sh` | 服务器（仓库目录内） | **只起服务**：生成 `.env` → `docker compose up -d --build` |

另有 `deploy/update.sh`（仓库目录内）：**只管升级** —— `git pull` → 备份数据库 → 重建 → 等健康。

Node、PostgreSQL、Caddy 全部在容器里，宿主机不用装。

---

## 1. 装环境（远端执行，不用先克隆）

私有仓库，把本机脚本推过去执行：

```bash
# 在本机仓库目录
ssh root@<服务器> 'bash -s -- --swap' < deploy/bootstrap.sh
```

`--swap` 是**可选**的：只在内存 < 2 GB、担心构建 OOM 时才加。
其它可选参数：`--firewall`（启用 ufw 并只放行 22/80/443）、`--no-docker`（已装 Docker 时跳过）。

公开仓库可以直接 curl：

```bash
curl -fsSL https://raw.githubusercontent.com/sparrow-proxy/sparrow-proxy-panel/main/deploy/bootstrap.sh \
  | sudo bash -s -- --swap
```

装完会打印下一步命令。

## 2. 起服务（本地 compose）

```bash
git clone git@github.com:sparrow-proxy/sparrow-proxy-panel.git /opt/sparrow/app
cd /opt/sparrow/app/deploy
sudo ./up.sh --domain panel.example.com
```

`up.sh` 做的事：

1. 没有 `.env` 就生成：随机 `POSTGRES_PASSWORD`、`MASTER_KEY`、`SETUP_TOKEN`
2. 域名 → 自动写 `SITE_DOMAIN` 与 `SITE_URL`（+ 兼容用的 `NEXT_PUBLIC_SITE_URL`）
3. `docker compose up -d --build`
4. 等 `panel` healthy，打印站点地址与初始化令牌

无域名/内网：`./up.sh`（默认 `:80` 纯 HTTP）。其它参数：`--email`、`--no-build`、`--down`。

常用参数：

| 参数 | 说明 |
|---|---|
| `--domain <d>` | 内置 Caddy 的站点。`:80` = 纯 HTTP（无域名） |
| `--site-url <url>` | 站点对外地址（订阅链接、支付回调用）。IPv6 要带方括号 |
| `--bind <addr>` | panel 监听地址。留空 = 所有接口；默认 `127.0.0.1`（只给反代用） |
| `--port <n>` | panel 端口，默认 3000 |
| `--no-caddy` | 不启内置反代（机器上已有 Caddy/Nginx 时用） |

### 起来了什么

```
postgres         内部 5432   PostgreSQL 17，不映射宿主端口
migrate          一次性      跑完 exited(0)，panel 等它成功才启动
panel            127.0.0.1:3000  Next standalone，只监听宿主回环
caddy（可选）     80/443      内置反代：自动签证书
```

`caddy` 在 compose 的 `edge` profile 里，`./up.sh` 默认带上；加 `--no-caddy` 就不启动它。

> **只有公网 IPv6 的家庭机器**：Docker 要开 IPv6、IPv6 地址要带方括号，
> 详见 [deploy-ipv6-home.md](deploy-ipv6-home.md)。

## 3. 首次初始化

打开 `https://<域名>/setup`：

1. 站点名、管理员邮箱、用户名、密码
2. 初始化令牌 = `deploy/.env` 里的 `SETUP_TOKEN`
3. 提交 → 自动登录进 `/admin`

再访问 `/setup` 只显示"站点已初始化"。

## 4. 验证

```bash
cd /opt/sparrow/app/deploy
docker compose ps                                  # 三个 Up + 一个 exited(0)
curl -s https://<域名>/api/v1/public/status         # 200
sudo ss -lntp | grep -E ':(80|443|3000|5432)'      # 应只看到 80/443
```

## 5. 日常运维

```bash
cd /opt/sparrow/app/deploy

docker compose logs -f panel      # 日志
docker compose restart panel      # 重启
./up.sh --down                    # 停止（数据库在 volume，主题文件在 deploy/data）
./up.sh --no-build                # 改了 .env 后生效

# 升级（推荐：自动备份 + 迁移检查）
./update.sh
```

`update.sh` 会依次做：`git pull --ff-only` → 备份数据库到 `/var/backups/sparrow/` →
备份面板数据目录（`data/themes` → `data-*.tar.gz`）→ `docker compose up -d --build`
（`migrate` 容器自动跑新迁移，失败则 panel 不启动）→
等 panel healthy → 打印迁移日志与容器状态。

```bash
./update.sh --help                # 全部参数
./update.sh --no-backup           # 跳过备份（不建议）
./update.sh --no-build            # 只重启，不重建（改了 .env 时用）
./update.sh --force               # 没有新提交也强制重建
```

回滚：`git checkout <上一个 commit> && ./update.sh --force`（数据库迁移一般不可逆，
需要的话用升级时生成的备份 `pg_restore` 恢复）。

### 面板数据目录（`deploy/data`）

除了数据库，面板还有一份**必须持久化**的运行时数据，落在宿主机：

```
deploy/data/            # = ${PANEL_DATA_DIR:-./data}，bind mount 到容器 /app/data
  themes/               # 已安装的主题文件（数据库里只有元信息）
  tmp/                  # 主题安装临时目录
  backups/              # 面板自己产生的备份 / 导出
```

`up.sh` 会建好这个目录并 `chown` 给容器里的 `nextjs`（uid 1001）。想放到数据盘就在
`deploy/.env` 里设绝对路径：

```bash
PANEL_DATA_DIR=/mnt/data/sparrow
```

> ⚠️ 目录属主不是 uid 1001 时，主题安装和备份会报 `EACCES`。修：
> `sudo chown -R 1001:1001 /opt/sparrow/app/deploy/data`

备份（每天 3 点，保留 14 天）：

```bash
sudo mkdir -p /var/backups/sparrow
sudo tee /etc/cron.d/sparrow-backup >/dev/null <<'EOF'
0 3 * * * root cd /opt/sparrow/app/deploy && docker compose exec -T postgres pg_dump -U sparrow -Fc sparrow > /var/backups/sparrow/$(date +\%F).dump && find /var/backups/sparrow -name '*.dump' -mtime +14 -delete
EOF
```

主题文件不在数据库里，cron 备份要**再加一行**（装了主题才需要）：

```bash
0 3 * * * root tar -czf /var/backups/sparrow/data-$(date +\%F).tar.gz -C /opt/sparrow/app/deploy/data themes 2>/dev/null; find /var/backups/sparrow -name 'data-*.tar.gz' -mtime +14 -delete
```

恢复：

```bash
# 数据库
docker compose exec -T postgres pg_restore -U sparrow -d sparrow --clean --if-exists < /var/backups/sparrow/2026-11-01.dump

# 主题文件（先停面板，避免安装/卸载中途读到半个目录）
docker compose stop panel
sudo tar -xzf /var/backups/sparrow/data-2026-11-01.tar.gz -C /opt/sparrow/app/deploy/data
sudo chown -R 1001:1001 /opt/sparrow/app/deploy/data
docker compose start panel
```

> 只恢复数据库、不恢复 `data/themes` 的话，`settings.active_theme` 会指向一个不存在的目录，
> 面板会回落默认主题（不会崩，但主题等于白装）。

> `deploy/.env` 里的 `MASTER_KEY` 加密了节点密钥/插件密钥，**必须单独备份**（密码管理器），它不在数据库里也不在 `data/` 里；丢了节点要重新注册。

## 5.5 境外访问优化

面板是 CSR + API 的形态，**每次点菜单 = 下载 chunk + 一次 API 往返**。高 RTT 下体感差别很大，已经做的优化：

| 手段 | 位置 | 效果 |
|---|---|---|
| 菜单悬停预取 | `lib/api/prefetch.ts` + 侧边栏 `onMouseEnter` | 悬停时就预取路由 chunk 与该页首个列表请求，点击基本瞬开 |
| 路由级骨架 | `app/(admin)/admin/loading.tsx` 等 | chunk 未到时立刻有骨架，不是白屏 |
| 查询缓存 | `providers.tsx`：`staleTime 60s` / `gcTime 10min` | 切回已看过的菜单先用缓存渲染，后台再刷新 |
| 列表保留旧数据 | `placeholderData: previous` | 换筛选条件不再整块闪骨架 |
| 静态资源长缓存 | `Caddyfile`：`/_next/static/*` immutable | 二次访问不再重复下载 |
| 压缩 | `Caddyfile`：`encode zstd gzip` | 文本资源体积降 60-80% |

还可以加的（按性价比）：

1. **CDN**（Cloudflare 等）只缓存 `/_next/static/*` 与 `/public/*`，`/api/*` 与 `/sub/*` 设 bypass。静态资源就近回源，境外首屏能快 200-500ms。
2. **面板与数据库放在离用户近的区域**：RTT 是物理距离决定的，新加坡/香港节点比欧美快得多。
3. **HTTP/3**：Caddy 在 TLS 下默认启用 h3，确认 compose 映射了 `443/udp`（已映射），弱网下丢包恢复更快。

测一下瓶颈在哪：浏览器 DevTools → Network，看点击菜单后那两条请求的 **Waiting (TTFB)**：
- 静态 chunk 慢 → CDN/region
- `/api/v1/...` 慢 → 数据库或面板 CPU，看 `docker compose logs panel`

## 5.6 用机器上已有的统一 Caddy（只跑数据库 + 面板）

一台机器要跑多个站点、已经有 Caddy 在管证书时，不需要我们内置的那个：

```bash
cd /opt/sparrow/app/deploy
sudo ./up.sh --no-caddy --domain panel.example.com
```

这样只启动 `postgres + migrate + panel`，面板监听 **127.0.0.1:3000**（不对外），
由你现有的 Caddy 反代过去。往 `/etc/caddy/Caddyfile` 里加一段即可
（完整示例见 `deploy/caddy-site-panel.conf`）：

```caddyfile
panel.example.com {
	encode zstd gzip
	@static path /_next/static/*
	header @static Cache-Control "public, max-age=31536000, immutable"
	reverse_proxy 127.0.0.1:3000 {
		header_up X-Forwarded-For {remote_host}
		header_up X-Real-IP {remote_host}
	}
}
```

```bash
sudo systemctl reload caddy
curl -sI https://panel.example.com/api/v1/public/status   # 200
```

要点：

| 项 | 说明 |
|---|---|
| 端口冲突 | 3000 被占时在 `deploy/.env` 设 `PANEL_PORT=13000`，Caddy 同步改 |
| 证书 | 完全由你现有的 Caddy 负责，面板内的 caddy 不启动、不占 80/443 |
| `NEXT_PUBLIC_SITE_URL` | 仍然要写 `https://你的域名`（订阅链接、回调地址都用它） |
| 两种模式互斥 | 想切回内置 caddy：`./up.sh`（不加 `--no-caddy`）会启动 caddy 并占 80/443，记得先停掉系统里那个 |

### 5.6.1 Caddy 也跑在容器里

Caddy 容器里的 `127.0.0.1` 是它自己，不是宿主机。两种接法：

**A. host.docker.internal（最简单，和现有站点写法一致）**

给 caddy 服务加一行 `extra_hosts`：

```yaml
services:
  caddy:
    extra_hosts:
      - "host.docker.internal:host-gateway"
```

然后反代到宿主回环：

```caddyfile
panel.sparrowx.org {
	encode zstd gzip
	@static path /_next/static/*
	header @static Cache-Control "public, max-age=31536000, immutable"
	reverse_proxy http://host.docker.internal:3000 {
		header_up X-Real-IP {remote_host}
		header_up X-Forwarded-Proto {scheme}
	}
}
```

**B. 共享 docker 网络**

```bash
docker network create web
# caddy compose: services.caddy.networks: [web] ; networks.web.external: true
# 本项目的 panel 也加入 web 后，反代写 http://panel:3000
```

两种都可以；模板见 `deploy/caddy-site-panel.conf`。

> **Caddyfile 语法硬性要求**：`{` 必须在行尾、`}` 独占一行。
> `log { output stdout }`、`reverse_proxy { ... }` 这种一行写法都会报
> `Unexpected next token after '{' on same line`。
> 另外 Caddy **没有** `reverse_proxy_headers` 这个指令，透传头要写在 `reverse_proxy` 块里的 `header_up`。

**Caddy 跑在宿主机**（不是容器）时才用 `127.0.0.1:3000`。

**Nginx 同理**，核心就一行：

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
}
```

## 6. 换掉内置 Caddy

已有 Nginx/Traefik，或者要挂到已有反代后面：

```bash
# 1) deploy/compose.yaml 里删掉 caddy 服务
# 2) 给 panel 加端口映射：  - "127.0.0.1:3000:3000"
# 3) 外部反代到 127.0.0.1:3000
```

`deploy/Caddyfile` 只是默认模板，删掉不影响面板。

## 6.5 配置发信（可选）

不配也能用，只是注册验证码会以 `devCode` 形式直接返回给前端（仅适合自用）。

配 Resend：登录 https://resend.com 建 API Key 并验证发件域名，然后
「系统设置 → 邮件」→ Provider 选 `Resend` → 填 API Key 与发件人（如 `Sparrow <noreply@yourdomain.com>`）
→ 点「发送测试邮件」确认收到。

日志里能看到上游真实返回，例如配置错误时：

```
邮件发送失败（notify-resend）：Resend HTTP 401：{"message":"API key is invalid"}
```

想先本地验证不真发信：Provider 选「本地日志」，邮件内容会出现在 `docker compose logs panel`。

## 7. 节点接入（一条命令）

二进制放在 **GitHub Release**，面板不托管：面板只提供安装脚本 `/agent/install.sh`
和发布元信息 `GET /api/v1/public/agent/release`（**实时代理 GitHub Release** 得到各平台
下载地址 + sha256），节点据此直接从 GitHub Release 下载并校验。面板镜像里不会多出 7MB
二进制，数据库里也不存任何发布元数据。

### 7.1 发布 Agent（每次升级 Agent 后）

在开发机（有 Go 与 `gh`，`gh auth login` 过）上：

```bash
cd src/agent
VERSION=0.2.0 TAG=agent/v0.2.0 sh scripts/release.sh --upload
# 交叉编译 → 生成 latest.json + SHA256SUMS → gh release create
```

**不需要再写面板**：GitHub Release 就是真相，面板按时（默认 10 分钟）或重启后自动跟上。

验证面板接口（`source` 应为 `github`，`assets` 里有 6 个平台）：

```bash
curl -fsSL https://你的域名/api/v1/public/agent/release | head -30
curl -fsSL -o /dev/null -w '%{http_code}\n' https://你的域名/agent/install.sh   # 200
```

> 面板重启后可立刻拿到最新版本；不想等就 `docker compose restart panel`（缓存只在内存里）。
> 面板容器需要能访问 `api.github.com`；未认证的限额是 60 次/小时/IP（有缓存，正常不会撞到），
> 需要时给 panel 加环境变量 `GITHUB_TOKEN=ghp_xxx`。
> 想把版本钉到别的仓库/分支：`AGENT_RELEASE_REPO=owner/repo`。

`/agent/install.sh` 是构建期从 `src/agent/deploy/install.sh` 拷贝进镜像的（见 Dockerfile），
升级安装脚本后重新构建面板镜像即可，不需要手工上传文件。

> 之前 `deploy/build-agent.sh` + `./agent-dist` 挂载的做法已废弃（二进制不进面板）。
> 只有要用自建 CDN 时，才用 `SOURCE=custom-url BASE_URL=...` 生成 `latest.json` 并自己托管文件，
> 节点安装时用 `--manifest <你的 latest.json>`。

### 7.2 在节点上安装

面板「节点管理 → 新建节点」后点页头「安装 Agent」，会弹出一个两步引导（只有复制按钮）：

**第 1 步：装 Agent 与内核**（不需要令牌，随时可跑，重复跑等于升级）

```bash
curl -fsSL https://你的域名/agent/install.sh | sudo sh -s -- --url https://你的域名 --no-register --no-start
```

**第 2 步：注册到面板**（用一次性令牌，24 小时内有效，用一次即作废）

```bash
sudo sparrow-agent register --url https://你的域名 --token <一次性令牌> && sudo systemctl restart sparrow-agent
```

> 为什么拆两步：安装不需要令牌，可以在拿到令牌前先跑；`--no-start` 是因为未注册的
> Agent 每 5 秒会报一次「尚未注册」并无限重启，装完先不启动更干净。
> 末尾的 `restart` 不能省 —— `register` 只写配置文件，服务不重启不会重新加载凭据。

**端口**：默认接入端口 443。**面板与节点同机时 443 一定被面板的 Caddy 占着**，
内核会以 `bind: address already in use` 起不来（面板节点详情会直接显示这条 `coreError`）。
此时在节点详情页把「接入端口」改成 8443 之类，并确认云厂商安全组放行该端口（ufw 未启用也没用，
安全组是前置的）。改完约 30 秒 Agent 拉到新配置自愈。

如果要顺序安装（旧版单命令，仍可用）：

```bash
curl -fsSL https://你的域名/agent/install.sh | sudo sh -s -- \
  --url https://你的域名 \
  --token <一次性令牌>
```

安装脚本默认依次尝试面板的 `/api/v1/public/agent/release` 与旧路径 `/agent/latest.json`；
两者都拿不到当前平台的地址与 sha256 时会中止，并提示可用 `--manifest` / `--from-url` 手动指定
（常见于 GitHub 上还没有 `agent/*` Release、面板被墙、或节点架构不在发布范围）。

脚本会：校验 sha256 → 装二进制到 `/usr/local/bin/sparrow-agent` → 写 `/etc/sparrow-agent/config.yaml`（0600）→ 创建数据目录 → 调用 `register` 拿 `node_id/node_secret` → 装 systemd 单元并启动 → **按面板清单安装内核**。

内核（默认 sing-box，可用 `--core xray` 换）由 Agent 自己装，二进制走面板中转
（`/api/v1/public/core/download/...`），节点不用能上 GitHub：

```bash
curl -fsSL https://你的域名/agent/install.sh | sudo sh -s -- --url https://你的域名 --token <令牌> --core xray
curl -fsSL https://你的域名/agent/install.sh | sudo sh -s -- --url https://你的域名 --token <令牌> --no-core   # 自己管内核
```

内核装失败只 warn，不影响 Agent 接入；事后补装：`sudo sparrow-agent core install -c /etc/sparrow-agent/config.yaml`。

### 7.3 节点上确认

```bash
sudo sparrow-agent doctor -c /etc/sparrow-agent/config.yaml   # 配置/内核/面板连通
sudo systemctl status sparrow-agent
sudo journalctl -u sparrow-agent -f
```

面板「节点管理」里该节点应变「在线」，`/admin/nodes` 能看到 CPU/内存/在线人数。

检查内核：

```bash
sudo sparrow-agent core status          # 已装版本 vs 面板最新版本
sudo sparrow-agent core install         # 手动装/升级（--if-missing 跳过已装）
```

> 老脚本（0.1.x 之前）不装内核，节点上需要手工 `curl -fsSL https://sing-box.app/install.sh | sudo sh`。
> 现在默认会装，`--no-core` 可关闭。

### 7.4 升级 Agent

```bash
# 开发机：发布新版本（见 7.1）——不需要碰面板
VERSION=0.3.0 TAG=agent/v0.3.0 sh scripts/release.sh --upload
docker compose restart panel    # 可选：让面板缓存立刻刷新，否则等 10 分钟

# 每个节点（幂等，会先停服务再替换）
curl -fsSL https://你的域名/agent/install.sh | sudo sh -s -- --url https://你的域名
```

也可以从面板操作：节点详情 → 运维操作 → 「升级 Agent」/「升级内核」/「重启内核」。
命令只是入队，Agent 每 25 秒轮询取一条，执行结果看节点详情的命令历史。

## 8. 排障

| 现象 | 处理 |
|---|---|
| `panel` unhealthy | `docker compose logs panel`；多半是 `DATABASE_URL` 密码与库不一致 |
| `migrate` exited 1 | `docker compose logs migrate`；改过 `POSTGRES_PASSWORD` 但 volume 还是旧密码 → 改回去或 `down -v` 重来（**删数据**） |
| `caddy` 一直 Restarting | 先看真实报错：`sudo docker compose run --rm --entrypoint caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile`；常见是 80/443 被旧 nginx/caddy 占用（`sudo ss -lntp \| grep -E ':(80\|443)'`）或 `.env` 里 `SITE_DOMAIN` 为空 |
| 证书申请失败 | 域名未解析 / 80 被占 / 云安全组没开；`docker compose logs caddy` |
| `/setup` 403 | 没填或填错 `SETUP_TOKEN`（值在 `deploy/.env`） |
| 登录后又跳回登录页 | `NEXT_PUBLIC_SITE_URL` 与实际域名不一致 |
| 构建时进程被杀 | 内存不足：`bash bootstrap.sh --swap` 后重跑 `./up.sh` |
| 构建报 `ERR_PNPM_IGNORED_BUILDS` | 依赖的安装脚本被 pnpm 拦了；Dockerfile 已改为 `--ignore-scripts` + 定向 `pnpm rebuild`，升级代码后重跑 `./up.sh` |
| 改了配置但构建行为没变 | 服务器代码没更新：`./update.sh`（或 `./up.sh --pull`）后再构建 |
| 升级时报「代码有本地改动」 | 服务器上有人改过代码，先 `cd .. && git status` 看清楚，提交或 stash 后再升级 |
| 升级时备份失败 | 备份目录不可写：`sudo mkdir -p /var/backups/sparrow && sudo chown $USER /var/backups/sparrow`，或设 `SPARROW_BACKUP_DIR` 指向可写目录 |
| 主题安装 / 备份报 `EACCES` | `deploy/data` 属主不是容器用户：`sudo chown -R 1001:1001 /opt/sparrow/app/deploy/data` |
| 升级后主题失效 | `data/themes` 没跟着恢复：从备份解包 `tar -xzf data-*.tar.gz -C deploy/data` 后重启 panel（详见 §5.4） |
| 重启机器后没起来 | `sudo systemctl enable docker`（compose 服务已设 `restart: unless-stopped`） |
| 节点一直离线 | 节点上 `sparrow-agent doctor`；面板看节点是否已注册 |
