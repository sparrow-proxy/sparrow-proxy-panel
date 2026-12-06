#!/usr/bin/env bash
# ============================================================
# Sparrow Panel —— 升级脚本（生产环境用）
#
#   ./update.sh
#
# 做的事：
#   1. git pull --ff-only 拉最新代码
#   2. 备份数据库（迁移前，失败会中断升级）
#   2.5 备份面板数据目录 data/themes（主题文件不在数据库里；失败只告警）
#   3. docker compose up -d --build 重建并启动
#      （migrate 容器会自动执行新迁移，失败则 panel 不会启动）
#   4. 等面板健康，打印迁移与状态摘要
#
# 幂等：重复执行安全。没新提交时会跳过重建（除非 --force）。
#
# 用法：
#   ./update.sh                    # 拉代码 → 备份 → 重建 → 等健康
#   ./update.sh --no-backup        # 不备份数据库（不建议）
#   ./update.sh --no-pull          # 不 git pull，只用当前代码重建
#   ./update.sh --no-build         # 不重建镜像，只重启（改了 .env 时用）
#   ./update.sh --force            # 强制重建（即使没有新提交）
#   ./update.sh --help
# ============================================================
set -euo pipefail

cd "$(dirname "$0")"

DO_PULL=1
DO_BUILD=1
DO_BACKUP=1
FORCE=0

log()  { printf '\033[32m→\033[0m %s\n' "$*"; }
warn() { printf '\033[33m!\033[0m %s\n' "$*"; }
die()  { printf '\033[31m✗\033[0m %s\n' "$*" >&2; exit 1; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --no-pull)   DO_PULL=0; shift ;;
    --no-build)  DO_BUILD=0; shift ;;
    --no-backup) DO_BACKUP=0; shift ;;
    --force)     FORCE=1; shift ;;
    -h|--help)   sed -n '2,22p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "未知参数: $1（--help 查看用法）" ;;
  esac
done

# ---------- 0. Docker ----------
command -v docker >/dev/null 2>&1 || die "没装 Docker：先执行 deploy/bootstrap.sh"

DOCKER=(docker)
if ! docker info >/dev/null 2>&1; then
  ERR="$(docker info 2>&1 || true)"
  if grep -qi 'permission denied' <<<"$ERR"; then
    sudo docker info >/dev/null 2>&1 || die "没有权限访问 Docker，且 sudo 也失败。检查：sudo systemctl enable --now docker"
    DOCKER=(sudo docker)
    warn "当前用户不在 docker 组，本次用 sudo 执行"
  elif grep -qi 'cannot connect\|is the docker daemon running\|connection refused' <<<"$ERR"; then
    die "Docker 守护进程未运行。执行：sudo systemctl enable --now docker"
  else
    sudo docker info >/dev/null 2>&1 || die "Docker 不可用：$ERR"
    DOCKER=(sudo docker)
  fi
fi

COMPOSE=("${DOCKER[@]}" compose)
"${COMPOSE[@]}" ps >/dev/null 2>&1 || die "请在本仓库的 deploy/ 目录执行（需要 compose.yaml 与 .env）"
[[ -f .env ]] || die "deploy/.env 不存在，先跑 ./up.sh 完成首次部署"

# 读 .env 里的单个键（不 source，避免执行 .env 里的任意内容）
read_env() {
  [[ -f .env ]] || return 0
  sed -n "s/^$1=//p" .env | head -1
}
PG_USER="$(read_env POSTGRES_USER)"
PG_DB="$(read_env POSTGRES_DB)"
PG_USER="${PG_USER:-sparrow}"
PG_DB="${PG_DB:-sparrow}"

# ---------- 1. caddy 是否在内置 edge profile ----------
# compose 的 profile 是按需启用的：caddy 容器在跑就带 --profile edge 重建，
# 否则只重建 DB + 面板（外部反代模式）。判断依据是当前项目里有没有 caddy 容器。
EDGE=0
if "${COMPOSE[@]}" ps -a --format '{{.Service}}' 2>/dev/null | grep -qx 'caddy'; then
  EDGE=1
fi
COMPOSE_ARGS=()
[[ "$EDGE" -eq 1 ]] && COMPOSE_ARGS+=(--profile edge)

# ---------- 2. 拉代码 ----------
GIT=(git -C .. -c safe.directory=*)
OLD_HEAD=""
NEW_HEAD=""

if [[ "$DO_PULL" -eq 1 ]]; then
  if "${GIT[@]}" rev-parse --git-dir >/dev/null 2>&1; then
    OLD_HEAD="$("${GIT[@]}" rev-parse --short HEAD 2>/dev/null || echo '')"
    # 未提交的改动（含未跟踪文件）会让 git pull 冲突或覆盖，升级前先拦下来
    if [[ -n "$("${GIT[@]}" status --porcelain 2>/dev/null)" ]]; then
      warn "服务器上的代码有本地改动，git pull 可能冲突："
      "${GIT[@]}" status --short | head -10 | sed 's/^/    /'
      die "请先处理（提交、stash 或丢弃）后再升级"
    fi
    log "拉取最新代码…"
    "${GIT[@]}" pull --ff-only || die "git pull 失败（本地有分叉或网络不通），升级中止"
    NEW_HEAD="$("${GIT[@]}" rev-parse --short HEAD 2>/dev/null || echo '')"
    if [[ -n "$OLD_HEAD" && "$OLD_HEAD" != "$NEW_HEAD" ]]; then
      log "代码已更新：$OLD_HEAD → $NEW_HEAD"
      "${GIT[@]}" log --oneline "$OLD_HEAD..$NEW_HEAD" | sed 's/^/    /'
    else
      log "代码已是最新（$NEW_HEAD）"
    fi
  else
    warn "不是 git 仓库，跳过拉代码"
  fi
fi

# 没有新提交时默认不重建（省一次几分钟的构建）；--force 可强制
NEED_BUILD=1
if [[ "$DO_BUILD" -eq 1 && "$DO_PULL" -eq 1 && "$FORCE" -eq 0 && -n "$OLD_HEAD" && "$OLD_HEAD" == "$NEW_HEAD" ]]; then
  NEED_BUILD=0
  log "无新提交，跳过重建（--force 可强制重建）"
fi

# ---------- 2.5 脚本自身被更新则重新执行 ----------
# Bash 会把整个脚本读进内存再执行，`git pull` 改了 update.sh 本身也不会影响
# 正在跑的这一份 —— 新逻辑（例如建 data 目录、chown uid 1001）要等下一次才生效。
# 这里检测到自身变化就 exec 新版本，避免「升级完发现修复没生效」。
if [[ -n "$OLD_HEAD" && -n "$NEW_HEAD" && "$OLD_HEAD" != "$NEW_HEAD" ]]; then
  if "${GIT[@]}" diff --name-only "$OLD_HEAD" "$NEW_HEAD" -- deploy/update.sh 2>/dev/null | grep -q .; then
    log "update.sh 自身已更新，用新版本继续"
    # 已经在 sudo 下就跑新脚本；否则带上 sudo（与应用 Docker 的方式一致）
    if [[ "$(id -u)" -eq 0 ]]; then
      exec bash "$0" --no-pull "$@"
    elif command -v sudo >/dev/null 2>&1; then
      exec sudo bash "$0" --no-pull "$@"
    fi
    warn "无法自动重新执行 update.sh，请再跑一次 ./update.sh 让新逻辑生效"
  fi
fi

# ---------- 3. 备份数据库（迁移前） ----------
BACKUP_FILE=""
if [[ "$DO_BACKUP" -eq 1 ]]; then
  BACKUP_DIR="${SPARROW_BACKUP_DIR:-/var/backups/sparrow}"
  if mkdir -p "$BACKUP_DIR" 2>/dev/null && [[ -w "$BACKUP_DIR" ]]; then
    BACKUP_FILE="$BACKUP_DIR/$(date +%F-%H%M%S).dump"
    log "备份数据库 → $BACKUP_FILE"
    if "${COMPOSE[@]}" exec -T postgres pg_dump -U "$PG_USER" -Fc "$PG_DB" > "$BACKUP_FILE" 2>/dev/null \
      && [[ -s "$BACKUP_FILE" ]]; then
      log "备份完成（$(du -h "$BACKUP_FILE" | cut -f1)）"
    else
      rm -f "$BACKUP_FILE"
      die "数据库备份失败，升级中止（可用 --no-backup 跳过，但迁移不可逆）"
    fi
  else
    warn "备份目录不可写（$BACKUP_DIR），跳过备份。需要备份请加权限或设 SPARROW_BACKUP_DIR"
  fi
fi

# ---------- 3.5 备份面板数据目录（主题文件等） ----------
# 数据库备份不含 data/ 下的主题文件：装了主题的站点只恢复库会出现
# 「settings.active_theme 指向一个不存在的目录」。这里单独打包一份，失败只告警不中止。
#
# 顺带把这个目录建好并授权：老部署第一次升到「带 data volume」的版本时，
# 如果目录不存在，docker 会自己建一个 root:root 的，容器里的 nextjs(uid 1001)
# 写不进去，主题安装和备份会直接 EACCES。
DATA_DIR="${PANEL_DATA_DIR:-./data}"
[[ "$DATA_DIR" = /* ]] || DATA_DIR="$(pwd)/${DATA_DIR#./}"

# 非 root 运行时，deploy/ 通常是 root 所有，mkdir 需要 sudo
if ! mkdir -p "$DATA_DIR"/{themes,tmp,backups} 2>/dev/null; then
  if command -v sudo >/dev/null 2>&1 && sudo mkdir -p "$DATA_DIR"/{themes,tmp,backups} 2>/dev/null; then
    :
  else
    warn "无法创建数据目录 $DATA_DIR（主题安装会失败）；请手动 mkdir 并 chown 1001:1001"
  fi
fi

# 属主必须是容器里的 nextjs(uid 1001)，否则主题安装/备份会 EACCES
if ! chown -R 1001:1001 "$DATA_DIR" 2>/dev/null; then
  if command -v sudo >/dev/null 2>&1; then
    sudo chown -R 1001:1001 "$DATA_DIR" 2>/dev/null || warn "chown $DATA_DIR 失败，请手动 sudo chown -R 1001:1001 $DATA_DIR"
  else
    warn "chown $DATA_DIR 失败，请手动 sudo chown -R 1001:1001 $DATA_DIR"
  fi
fi
log "面板数据目录：$DATA_DIR"

DATA_BACKUP=""
if [[ "$DO_BACKUP" -eq 1 ]]; then
  if [[ -d "$DATA_DIR/themes" ]] && [[ -n "$(ls -A "$DATA_DIR/themes" 2>/dev/null)" ]]; then
    DATA_BACKUP_DIR="${SPARROW_BACKUP_DIR:-/var/backups/sparrow}"
    if mkdir -p "$DATA_BACKUP_DIR" 2>/dev/null && [[ -w "$DATA_BACKUP_DIR" ]]; then
      DATA_BACKUP="$DATA_BACKUP_DIR/data-$(date +%F-%H%M%S).tar.gz"
      log "备份面板数据目录 → $DATA_BACKUP"
      if tar -czf "$DATA_BACKUP" -C "$DATA_DIR" themes 2>/dev/null && [[ -s "$DATA_BACKUP" ]]; then
        log "数据目录备份完成（$(du -h "$DATA_BACKUP" | cut -f1)）"
      else
        rm -f "$DATA_BACKUP"
        DATA_BACKUP=""
        warn "数据目录备份失败（不影响升级；主题文件仍在 $DATA_DIR）"
      fi
    else
      warn "备份目录不可写（$DATA_BACKUP_DIR），跳过数据目录备份"
    fi
  else
    log "没有已安装的主题，跳过数据目录备份"
  fi
fi

# ---------- 4. 重建并启动 ----------
if [[ "$DO_BUILD" -eq 0 ]]; then
  log "不重建镜像，只重启"
  "${COMPOSE[@]}" ${COMPOSE_ARGS[@]+"${COMPOSE_ARGS[@]}"} up -d
elif [[ "$NEED_BUILD" -eq 0 ]]; then
  log "启动服务（不重建）"
  "${COMPOSE[@]}" ${COMPOSE_ARGS[@]+"${COMPOSE_ARGS[@]}"} up -d
else
  log "构建并启动（首次 3-8 分钟）"
  "${COMPOSE[@]}" ${COMPOSE_ARGS[@]+"${COMPOSE_ARGS[@]}"} up -d --build
fi

# ---------- 5. 等健康 ----------
log "等待 panel 就绪…"
READY=0
for i in $(seq 1 80); do
  STATUS="$("${COMPOSE[@]}" ps --format '{{.Service}} {{.Status}}' 2>/dev/null || true)"
  if grep -qE '^panel .*healthy' <<<"$STATUS"; then
    READY=1
    log "panel 已就绪"
    break
  fi
  if grep -qE '^panel .*(Exited|restarting)' <<<"$STATUS"; then
    warn "panel 启动失败，最近日志："
    "${COMPOSE[@]}" logs --tail 40 panel 2>&1 | sed 's/^/    /'
    echo
    warn "迁移日志："
    "${COMPOSE[@]}" logs --tail 30 migrate 2>&1 | sed 's/^/    /'
    exit 1
  fi
  sleep 3
  if [[ $i -eq 80 ]]; then
    warn "等待超时，手动检查：${DOCKER[*]} compose logs -f panel"
  fi
done

# ---------- 6. 迁移结果 ----------
MIGRATE_LOG="$("${COMPOSE[@]}" logs --tail 40 migrate 2>/dev/null || true)"
if grep -q '\[migrate\] 完成' <<<"$MIGRATE_LOG"; then
  log "数据库迁移："
  grep -E '\[migrate\]' <<<"$MIGRATE_LOG" | tail -5 | sed 's/^/    /'
elif grep -qi '\[migrate\] 失败' <<<"$MIGRATE_LOG"; then
  warn "迁移失败！"
  grep -E '\[migrate\]' <<<"$MIGRATE_LOG" | tail -10 | sed 's/^/    /'
  exit 1
fi

echo
"${COMPOSE[@]}" ps
echo
if [[ "$READY" -eq 1 ]]; then
  log "升级完成"
else
  warn "面板未在预期时间内就绪，请看日志：${DOCKER[*]} compose logs -f panel"
fi
if [[ -n "$BACKUP_FILE" ]]; then
  printf '  备份：%s\n' "$BACKUP_FILE"
fi
if [[ -n "$DATA_BACKUP" ]]; then
  printf '  数据：%s\n' "$DATA_BACKUP"
fi
printf '  日志： %s compose logs -f panel\n' "${DOCKER[*]}"
printf '  回滚： git checkout <上一个commit> && ./update.sh --force\n'
echo
