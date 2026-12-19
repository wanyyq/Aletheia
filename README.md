# Aletheia

> ἄλήθεια —— “真理”“不隐藏的状态”。一个私人投票 / 问卷调查系统，让真实数据显现。

仅管理员可创建问卷；管理员或指定的临时密码（只读，仅能查看某一份问卷的数据）可访问后台。投票端可独立部署到 Vercel / Cloudflare Pages 等静态托管。

## 目录结构

```
├─ admin-web   管理员后台（React 19 + Vite + Shadcn UI React Aria + Tailwind CSS v4）
├─ Server      后端服务（Node.js + Express + SQLite）
├─ web         投票端源代码（原生 HTML/CSS/JS + GSAP + 本地字体）
├─ web-dist    投票端构建产物（已生成，约 139 KiB，待手动加密后上传 Pages）
├─ opencode    需求与提示词文档（未改动）
└─ other-chat  你的草稿（未改动）
```

## 功能

- 问卷设置：标题、引导语、结束语、截止时间、最大份数、手动结束、严格 IP 去重开关
- 题型：单选、多选（可设置最多可选数）、填空、问答题；每题可设必答 / 选做
- 草稿保存、发布（发布后题目锁定）、结束设置调整（延长截止时间或提高份数可让因截止/满额结束的问卷重新开放）
- 完整统计：有效答卷数、平均用时、最近提交、各选项计数与占比条形图、文本答案搜索分页、单份答卷明细、删除答卷
- 导出：CSV（含 BOM，防公式注入）与 JSON
- 临时查看账户：绑定单份问卷、只读查看统计 / 答卷 / 导出，可设过期时间，可随时撤销并使其会话立即失效
- 投票端：手机优先 Duolingo 风格界面、小格子背景、本地字体与本地 GSAP、无任何外部 CDN 请求，产物 < 150KB
- 安全：服务端校验全部输入；“交互图形验证 + 工作量证明（PoW） + 一次性短期通行证”；设备令牌去重 + IP 频率限制（可切换严格 IP）；蜜罐字段；CSRF 防护；HttpOnly Cookie；scrypt 临时密码哈希；SQLite 预编译语句；CORS 白名单；响应安全头与后台 CSP

## 环境要求

- Node.js >= 20.11（已在 Node 22.18 测试）
- pnpm（构建 admin-web）

## 快速开始

### 1. 后端 Server

```bash
cd Server
npm install
```

`Server/.env` 已为你生成了本地配置（含随机管理员密码与 `APP_SECRET`，已被 `.gitignore` 忽略，不会被提交）：

- 管理员账号见 `Server/.env` 中的 `ADMIN_USERNAME` / `ADMIN_PASSWORD`（请查看并修改为你自己的强密码）
- `APP_SECRET` 必须保持足够长且随机，请勿泄露
- 其余变量可参考 `Server/.env.example` 调整

启动：

```bash
npm start
# 或开发模式：npm run dev
```

默认监听 `http://127.0.0.1:8787`：

- 管理后台：`http://127.0.0.1:8787/admin/`（由 Node 服务器直接托管 `admin-web/dist`）
- 健康检查：`http://127.0.0.1:8787/api/health`

> 管理员页面与服务器同源运行，适合通过 SSH 隧道 / Nginx / Caddy 本机反代访问。

### 2. 管理员后台 admin-web

已使用文档要求的命令初始化：

```bash
pnpm dlx shadcn@latest init --preset bbVJxYW --base aria --template vite -n admin-web -y
```

后续重新构建（若修改后台源码）：

```bash
cd admin-web
pnpm install
pnpm build
```

构建产物位于 `admin-web/dist`，请先完成构建再启动 Server（若首次构建发生在服务启动后，请重启 Server 以启用 `/admin/` 静态托管），然后访问 `/admin/`。
已配置 `base: './'`、`HashRouter`、`target: 'esnext'`、本地字体与 `lucide-react` 按需分包，产物为纯静态 SPA。

### 3. 投票端 web 与 web-dist

1. 编辑 `web/config.js`，把 `apiBase` 改为后端服务器地址（例如 `"https://api.example.com"`，不要以 `/` 结尾；若同域反代可留空）
2. 在 `Server/.env` 中设置 `PUBLIC_VOTE_BASE_URL` 为投票端最终访问地址（例如 `https://aletheia-vote.pages.dev`），后台“复制链接”会生成 `${PUBLIC_VOTE_BASE_URL}/?id=<publicId>`
3. 在 `Server/.env` 中设置 `ALLOWED_ORIGINS` 为投票端域名（逗号分隔，例如 `https://aletheia-vote.pages.dev`；可设为 `*` 但不建议长期开放）
4. 构建产物：

```bash
cd web
node build.mjs   # 或 npm run build
```

会生成 `web-dist/`（约 139 KiB < 150KB），包含：

```
web-dist/
├─ index.html
├─ styles.css
├─ app.js
├─ config.js
├─ resources/google_sans_flex.woff
└─ vendor/gsap.min.js
```

5. 按你的计划手动加密 `web-dist` 后上传到任意 Pages 平台。注意：**每次重新构建都会用 `web/config.js` 覆盖 `web-dist/config.js`**，因此请修改 `web/config.js` 后再构建。

## 部署与反向代理

- 投票端的验证 PoW 使用浏览器 Web Crypto（`crypto.subtle`），**必须通过 HTTPS 访问**（Pages 默认 HTTPS；本地测试请用 `http://localhost` 而不是局域网 IP 的 HTTP）。
- `Server/.env` 默认 `HOST=127.0.0.1`、`TRUST_PROXY=loopback`，适合 Nginx / Caddy / SSH 反代：
  ```nginx
  location / {
    proxy_pass http://127.0.0.1:8787;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  }
  ```
- 如反代未透传 `Host` 导致后台 Origin 校验失败，可设置 `ADMIN_ALLOWED_ORIGINS=https://admin.example.com`。
- HTTPS 下可设 `COOKIE_SECURE=true`（默认 `auto` 会按请求协议判断）。
- SQLite 数据位于 `Server/data/aletheia.db`（WAL 模式，`-wal`/`-shm` 同目录）；备份请备份整个 `Server/data/`。
- 单进程即可；频率限制默认已按校园网 NAT 场景放宽，可通过 `RATE_*` 环境变量调整。

## 环境变量速查（Server/.env）

| 变量 | 说明 | 默认 / 示例 |
| --- | --- | --- |
| `HOST` / `PORT` | 监听地址与端口 | `127.0.0.1` / `8787` |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | 管理员登录凭据（密码至少 8 位） | 见本地 `.env` |
| `APP_SECRET` | HMAC 密钥（设备/IP 哈希等），至少 24 字符 | 本地随机生成 |
| `ALLOWED_ORIGINS` | 公开投票 API 的 CORS 白名单，`*` 或逗号分隔 | `*` |
| `ADMIN_ALLOWED_ORIGINS` | 后台额外允许的 Origin（可选） | 空 |
| `TRUST_PROXY` | Express trust proxy | `loopback` |
| `COOKIE_SECURE` | Cookie Secure：`auto`/`true`/`false` | `auto` |
| `DB_PATH` | SQLite 路径（相对 Server 目录） | `./data/aletheia.db` |
| `ADMIN_WEB_DIST` | 后台静态产物目录 | `../admin-web/dist` |
| `PUBLIC_VOTE_BASE_URL` | 投票端地址（生成分享链接） | 空 |
| `CHALLENGE_TTL_MS` | 图形挑战有效期 | `300000` |
| `PASS_TTL_MS` | 验证通行证有效期 | `900000` |
| `POW_DIFFICULTY` | PoW 前导零（hex 位数，1-5） | `3` |
| `MIN_VERIFY_MS` / `MIN_SUBMIT_MS` | 最短验证 / 提交耗时 | `600` / `600` |
| `RATE_PUBLIC_PER_MIN` 等 | 按 IP 的分钟级限流阈值 | 见 `.env.example` |

## 人机验证与防刷设计

1. **图形序列挑战**：服务端生成 3 个随机“形状 + 颜色”序列并渲染为 PNG 图片（不暴露答案文本/DOM），另给 6 个可点击图形选项；客户端需按图片从左到右顺序点选。
2. **工作量证明（PoW）**：客户端对 `SHA-256(salt:answer:nonce)` 寻找满足前缀零的 nonce，为批量脚本增加成本。
3. **一次性短期通行证**：验证通过后服务端签发随机通行证（数据库存哈希、绑定问卷 + 设备、短时效、单次核销）；未通过验证时前端不进入答题，提交时服务端无有效通行证一律拒绝。
4. **防重复投票**：浏览器本地设备令牌（服务端 HMAC 哈希唯一约束）+ IP 频率限制；可按问卷开启“严格 IP 去重”（注意校园网 / 公司 NAT 下多用户共享出口 IP，默认关闭）。
5. **额外校验**：蜜罐字段、最短操作耗时、服务端逐题校验题型/选项归属/必答/长度/最多可选数、提交事务内复检截止时间与份数、后台 Origin 校验 + CSRF Token、登录限流、非法 JSON / 超限请求体处理、CSV/JSON 导出流式输出。

## 测试

```bash
# 后端冒烟测试（使用临时数据库，74 项检查，测试后自动清理）
cd Server
npm test

# 后台类型检查 / Lint / 构建
cd admin-web
pnpm lint
pnpm build

# 投票端构建与体积校验（超过 150,000 字节会失败）
cd web
node build.mjs
```

## 开源许可

本项目采用 **GNU Affero General Public License v3.0 (AGPL-3.0)**，详见根目录 `LICENSE`。
如修改后通过网络向他人提供服务，请遵守 AGPL-3.0 第 13 条关于向网络用户提供对应源代码的要求。仓库推送由你本人操作，本项目未修改任何 git 全局设置。
