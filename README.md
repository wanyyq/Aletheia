# Aletheia

> ἄλήθεια —— “真理”“不隐藏的状态”。一个私人投票 / 问卷调查系统，让真实数据显现。

仅管理员可创建问卷；管理员或指定的临时密码（只读，仅能查看某一份问卷的数据）可访问后台。投票端可独立部署到 Vercel / Cloudflare Pages 等静态托管。

## 目录结构

```
├─ admin-web   管理员后台（React 19 + Vite + Shadcn UI React Aria + Tailwind CSS v4）
├─ Server      后端服务（Node.js + Express + SQLite）
├─ web         投票端源代码（原生 HTML/CSS/JS + GSAP + 本地字体）
├─ web-dist    投票端构建产物（已生成，约 122.5 KiB，app.js 自动 AES-GCM 加密；已被 .gitignore 忽略）
├─ opencode    需求与提示词文档（未改动）
└─ other-chat  你的草稿（未改动）
```

## 功能

- 问卷设置：标题、引导语、结束语、截止时间、最大份数、手动结束、严格 IP 去重开关
- 题型：单选、多选（可设置最多可选数）、填空、问答题；每题可设必答 / 选做
- 选择题支持将最多一个选项标记为“其他可填写”：填写者选中该选项时会就地出现输入框并必须填写具体内容；统计页显示“可填写”标记与“其他”填写内容，答卷详情、CSV / JSON 导出与草稿 JSON 均包含该内容
- 草稿保存、发布、结束设置调整（延长截止时间或提高份数可让因截止/满额结束的问卷重新开放）
- 草稿可导出为 JSON（`aletheia-survey` v1 格式），支持在问卷列表导入 JSON 并创建新草稿
- 已发布 / 已结束问卷可再次编辑并重新发布：编辑期间线上原内容不变，确认重新发布后一次性校验、清空该问卷全部已有答卷/通行证/统计并重新开放，修改立即生效（后台会二次确认并提示将清空的答卷数量）
- 完整统计与图表视图：有效答卷数、平均 / 中位 / 最快 / 最慢用时、作答用时分布图、最近提交、答卷提交趋势柱状图、单选题环形占比图、多选题条形图、各题题型图标、各题已答率与未作答数、文本答案搜索分页、单份答卷明细、删除答卷
- 投票端体验：已提交设备再次打开问卷直接提示“你已经提交过这份问卷”；单选题左侧显示 A/B/C；错误提示与提交确认使用统一自定义弹窗；作答速度过快会被服务端按题量拒绝；更平滑的 GSAP 页面 / 选项 / 成功动画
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

1. 编辑 `web/config.js`，把 `apiBase` 改为后端服务器地址（必须为 HTTPS，例如 `"https://api.example.com"`，不要以 `/` 结尾；本地测试可用 `http://localhost` / `http://127.0.0.1`；若同域反代可留空）
2. 在 `Server/.env` 中设置 `PUBLIC_VOTE_BASE_URL` 为投票端最终访问地址（例如 `https://aletheia-vote.vercel.app`），后台“复制链接”会生成 `${PUBLIC_VOTE_BASE_URL}/?id=<publicId>`；若未设置，后台会弹窗要求临时填写并保存在当前浏览器（建议同时在 `.env` 配置并重启服务）
3. 在 `Server/.env` 中设置 `ALLOWED_ORIGINS` 为投票端域名（逗号分隔，例如 `https://aletheia-vote.pages.dev`；可设为 `*` 但不建议长期开放）
4. 构建产物（会交互式询问后端 API 地址，输入可不带 `https://` 自动补全；直接回车沿用 `web/config.js` 中的默认值；非交互环境可用环境变量 `ALETHEIA_API_BASE`）：

```bash
cd web
node build.mjs   # 或 npm run build
```

会生成 `web-dist/`（约 122.5 KiB < 150KB），包含：

```
web-dist/
├─ index.html
├─ styles.css
├─ app.js
├─ config.js
├─ resources/google_sans_flex.woff
├─ vendor/gsap.min.js
├─ _headers       (Cloudflare Pages 等静态托管的防点击劫持/安全响应头)
└─ vercel.json    (Vercel 静态托管的同等响应头)
```

5. `web-dist/` 已被 `.gitignore` 忽略，不随仓库上传；`build.mjs` 会自动把 `app.js` 做 gzip 压缩 + AES-256-GCM 加密，生成内嵌密文与密钥的运行时解密 loader（页面需支持 WebCrypto 与 `DecompressionStream`），并按你输入的域名生成 `web-dist/config.js`。如果 `web-dist` 之前已被 Git 跟踪，需要手动执行一次 `git rm -r --cached web-dist` 才会停止上传。
6. 将生成的 `web-dist` 上传到 Pages / Vercel 等静态平台即可。

> 客户端加密的密钥必然随 loader 下发到浏览器，不能等同于真正的服务端保密，只能提高直接阅读/篡改源码的门槛；投票页 CSP 已为解密 loader 放行 `script-src 'self' blob:`。

## 部署与反向代理

- 投票端的验证 PoW 使用浏览器 Web Crypto（`crypto.subtle`），**必须通过 HTTPS 访问**（Pages 默认 HTTPS；本地测试请用 `http://localhost` / `http://127.0.0.1` 而不是局域网 IP 的 HTTP）。投票页 CSP 的 `connect-src` 仅允许同源、HTTPS 与本地回环地址。
- `Server/.env` 默认 `HOST=127.0.0.1`、`TRUST_PROXY=loopback`，适合 Nginx / Caddy / SSH 反代：
  ```nginx
  location / {
    proxy_pass http://127.0.0.1:8787;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  }
  ```
- **不要**在 Node 端口可被直接访问时设置 `TRUST_PROXY=true`，否则客户端可伪造 `X-Forwarded-For` 绕过 IP 限流 / 严格 IP 去重。后台 Origin 校验会比较完整协议 + 主机 + 端口，且不再信任请求自带的 `X-Forwarded-Host`；如反代未透传 `Host` / `X-Forwarded-Proto`，请设置完整的 `ADMIN_ALLOWED_ORIGINS=https://admin.example.com`。
- HTTPS 下可设 `COOKIE_SECURE=true`（默认 `auto` 会按请求协议判断）。
- 修改 `ADMIN_USERNAME` / `ADMIN_PASSWORD` / `APP_SECRET` 后，旧的管理员会话会自动失效（需要重新登录）；临时账户会话由临时账户删除/过期控制。
- SQLite 数据位于 `Server/data/aletheia.db`（WAL 模式，`-wal`/`-shm` 同目录）；正在收答卷时请使用下方“备份正在进行的投票数据”的在线备份方式。建议单进程部署。
- 频率限制默认已按校园网 NAT 场景放宽，可通过 `RATE_*` 环境变量调整；同时有全局请求上限与每 IP 未完成验证数量上限保护资源。
- `admin-web/public/_headers` 与 `vercel.json` 会在构建后进入 `admin-web/dist`，静态托管时提供后台 CSP / 防框嵌响应头；由 Server 托管时由 Server 统一设置响应头。

## 备份正在进行的投票数据

SQLite 使用 WAL 模式，**问卷正在进行、有人提交答卷时，不要只 `cp Server/data/aletheia.db`**：最新已提交的答卷可能还在 `aletheia.db-wal` 中，单拷主文件会得到不完整或旧数据。推荐使用 SQLite 在线备份 API（无需停止服务、无需停止投票）。

### 推荐：在线热备份（不停服）

项目内置备份脚本，已加入 npm scripts：

```bash
cd ~/aletheia/Aletheia/Server
npm run backup
```

等价于：

```bash
node scripts/backup.mjs
```

输出示例：

```text
备份成功：/home/ubuntu/aletheia/Aletheia/Server/backups/aletheia-20261219-153000.db
完整性：ok，问卷 2 份，答卷 37 份
```

也可以指定备份路径：

```bash
node scripts/backup.mjs /home/ubuntu/backups/aletheia-live.db
```

脚本会：
1. 通过 `better-sqlite3` 的在线备份 API 读取一致快照（包含已写入 WAL 的最新答卷）
2. 对备份文件执行 `PRAGMA integrity_check`
3. 输出备份文件内的问卷数与答卷数

备份文件默认保存在 `Server/backups/`（已被 `.gitignore` 忽略，注意不要提交到 Git）。

### 定期自动备份（可选）

使用 crontab 每天凌晨 3 点自动热备份一次（注意把 `node` 换成 `/usr/bin/node` 或 `nvm which node` 得到的真实路径）：

```bash
crontab -e
```

加入：

```cron
0 3 * * * cd /home/ubuntu/aletheia/Aletheia/Server && /home/ubuntu/.nvm/versions/node/v24.21.0/bin/node scripts/backup.mjs >> /home/ubuntu/aletheia/backup.log 2>&1
```

投票高峰期也可以手动多执行几次 `npm run backup`。另外建议在**发布/重新发布问卷、手动结束问卷、修改重要设置之前**先备份一次（重新发布会清空该问卷旧答卷）。

### 下载备份到本地 / 异地

```bash
# 在本地电脑执行
scp ubuntu@你的服务器IP:~/aletheia/Aletheia/Server/backups/aletheia-YYYYMMDD-HHMMSS.db ./
```

### 停止服务时的整库复制（备用）

如果确实需要直接复制文件，请先停止服务再复制整个 `data/` 目录（包含 `-wal`、`-shm`）：

```bash
cd ~/aletheia/Aletheia/Server
pm2 stop aletheia-server
cp -a data "data-backup-$(date +%Y%m%d-%H%M%S)"
pm2 start aletheia-server
```

### 恢复备份

恢复期间先停止服务，避免运行中的进程继续写旧库：

```bash
cd ~/aletheia/Aletheia/Server
pm2 stop aletheia-server

# 先保留当前现场，防止误操作
mv data "data-before-restore-$(date +%Y%m%d-%H%M%S)"
mkdir -p data

cp backups/aletheia-YYYYMMDD-HHMMSS.db data/aletheia.db
# 不要复制旧的 -wal / -shm 文件

pm2 start aletheia-server
curl http://127.0.0.1:8787/api/health
```

恢复后建议检查管理后台的问卷列表与答卷数量；如果把备份恢复到另一台服务器，同时保留/恢复对应的 `Server/.env`（含 `APP_SECRET`，用于设备/IP 哈希与管理员会话校验；不要提交到 Git，也不要公开泄露）。

### 数据库之外还需要备份什么

- `Server/.env`：管理员账号密码、`APP_SECRET`、域名、限流配置等。建议单独加密保存，不要和备份文件放在公开可访问目录；丢失 `APP_SECRET` 不影响已有问卷与答卷数据读取，但会改变后续设备/IP 哈希并导致旧管理员会话失效。
- `admin-web/dist`、`web-dist`：属于可重新生成的构建产物，不是数据备份必须项。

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
| `MIN_PER_QUESTION_MS` | 每题最短作答耗时（服务端按题量计算总下限，防快速乱选） | `1000` |
| `RATE_PUBLIC_PER_MIN` 等 | 按 IP 的分钟级限流阈值 | 见 `.env.example` |
| `RATE_LOGIN_GLOBAL_PER_MIN` | 登录全局每分钟上限 | `120` |
| `RATE_CHALLENGE_GLOBAL_PER_MIN` / `RATE_VERIFY_GLOBAL_PER_MIN` / `RATE_SUBMIT_GLOBAL_PER_MIN` | 验证与提交的全局每分钟上限 | `12000` / `12000` / `6000` |
| `RATE_EXPORT_PER_MIN` | 导出按 IP 分钟上限 | `12` |
| `CHALLENGE_MAX_OUTSTANDING_PER_IP` | 每 IP 未过期挑战上限 | `500` |

## 人机验证与防刷设计

1. **图形序列挑战**：服务端生成 3 个随机“形状 + 颜色”序列并渲染为 PNG 图片（不暴露答案文本/DOM），另给 6 个可点击图形选项；客户端需按图片从左到右顺序点选。
2. **工作量证明（PoW）**：客户端对 `SHA-256(salt:answer:nonce)` 寻找满足前缀零的 nonce，为批量脚本增加成本。
3. **一次性短期通行证**：验证通过后服务端签发随机通行证（数据库存哈希、绑定问卷 + 设备、短时效、单次核销）；未通过验证时前端不进入答题，提交时服务端无有效通行证一律拒绝。
4. **防重复投票**：浏览器本地设备令牌（按问卷隔离存储，服务端以问卷 + 设备做 HMAC 哈希唯一约束）+ IP 频率限制；可按问卷开启“严格 IP 去重”（注意校园网 / 公司 NAT 下多用户共享出口 IP，默认关闭）。IP / UA 哈希同样按问卷隔离，避免跨问卷关联。
5. **额外校验与资源保护**：蜜罐字段、最短操作耗时、服务端逐题校验题型/选项归属/必答/长度/最多可选数、提交事务内复检截止时间与份数、挑战原子消费防重放、后台 Origin 校验 + CSRF Token、临时密码查找索引 + 异步 scrypt 验证、登录 / 验证 / 提交 / 导出的按 IP 与全局限流、非法 JSON / 超限请求体处理、CSV/JSON 导出分批查询与流式输出、CSV 公式注入防护。
6. **静态安全**：后台由 Server 下发 CSP / X-Frame-Options / Referrer-Policy 等安全头；投票端与后台静态托管均附 `_headers` / `vercel.json` 防点击劫持配置。

### 安全边界说明

- 匿名投票的“同一设备一票”本质上是**防误重复与提高刷票成本**，不是强身份认证：有意愿的攻击者可以清除本地设备标识、更换网络环境来获得新的设备标识；如需严格一人一票，请开启“严格 IP 去重”（注意 NAT 误伤）或在问卷说明中明确限制范围，并控制链接传播。
- 自托管图形验证 + PoW 是轻量防机器人方案，不是商业级验证码服务；可通过提高 `POW_DIFFICULTY`、收紧 `RATE_*`、配合反向代理/WAF 进一步提升对抗成本。
- 本项目推荐单进程 Node + SQLite；多实例共享数据库时请自行评估 SQLite 锁竞争与并发语义。
- 管理员后台包含全部答卷与导出能力，请通过 SSH 隧道 / 内网 / 反向代理访问控制保护，不要把 `/admin/` 暴露给不受信任网络。

## 测试

```bash
# 后端冒烟测试（使用临时数据库，117 项检查，测试后自动清理）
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

## 草稿 JSON 格式与重新发布

草稿导出文件格式：

```json
{
  "format": "aletheia-survey",
  "version": 1,
  "exportedAt": "2026-12-19T00:00:00.000Z",
  "survey": {
    "title": "问卷标题",
    "intro": "引导语",
    "outro": "结束语",
    "deadlineAt": null,
    "maxResponses": null,
    "strictIp": false,
    "questions": [
      {
        "type": "single",
        "title": "题目",
        "description": "",
        "required": true,
        "maxSelections": null,
        "placeholder": "",
        "options": ["选项 A", "选项 B", "其他"],
        "otherOptionIndex": 2
      }
    ]
  }
}
```

- `otherOptionIndex` 为可选的从 0 开始的选项索引，表示该选项选中后可填写“其他”内容（null 或不填表示无）；每道选择题最多一个；也兼容选项对象 `{ "label": "其他", "allowInput": true }`
- 仅管理员可导出草稿 JSON、导入 JSON；导入始终创建一份新的草稿，不覆盖现有问卷
- 仅草稿状态可导出；导入时服务端会按问卷校验规则完整校验（题量、选项、长度等）
- 已发布/已结束问卷的编辑在点击“重新发布”前不会影响线上内容；重新发布会清空旧答卷与统计并重新开放该问卷，请先导出备份

## 开源许可

本项目采用 **GNU Affero General Public License v3.0 (AGPL-3.0)**，详见根目录 `LICENSE`。
如修改后通过网络向他人提供服务，请遵守 AGPL-3.0 第 13 条关于向网络用户提供对应源代码的要求。仓库推送由你本人操作，本项目未修改任何 git 全局设置。
