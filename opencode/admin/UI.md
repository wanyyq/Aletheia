# Role

你是一位精通文档美学与现代前端工程化的资深全栈工程师。
请基于 **React 19 + Vite + Shadcn UI (Base: React Aria) + Tailwind CSS v4** 搭建项目。
⚠️ 核心目标：该项目必须能通过 `vite build` 生成纯静态 HTML/CSS/JS（无 Node.js 运行时依赖），可直接部署至任意静态托管（如 Cloudflare Pages）。

# Project Initialization (⚠️ 强制首步执行)

必须使用以下命令初始化项目（这是官服Create工具按照我的配色、UI风格生成的预设模板命令，该预设已集成 React Aria 与轻量配置）：

```bash
pnpm dlx shadcn@latest init --preset bbVJxYW --base aria --template vite
```

初始化完成后，再按下方规范补充静态资源与组件定制。

# Static Assets (字体已就绪，位于 public/resources/)

**字体资源**，

- `google_sans_flex.woff2` → 英文数字字体，通过 `@font-face` 加载（路径：`./resources/google_sans_flex.woff2`）

# Design System: Fumadocs Aesthetic (v16.9.3 Reverse-Engineered)

严格复刻 Fumadocs UI 的视觉基因。所有样式通过 Tailwind CSS v4 `@theme` 指令定义。

## 1. 几何与圆角令牌

在 `app.css` 的 `@theme` 中定义，组件仅通过 token 引用：

- `--radius-sm: 0.25rem` → Badge, Tag, Inline Code
- `--radius-md: 0.5rem` → Button, Input, Tab
- `--radius-lg: 0.75rem` → Card, Dialog, Code Block
- `--radius-xl: 1rem` → Modal, Large Container

## 2. 色彩工程

- 基础色：Zinc/Slate 中性色阶，禁用纯黑（`#000`）/纯白（`#fff`）作边框或正文
- 强调色：HSL 定义，Saturation ≤ 60%，Lightness 随 dark/light 模式动态调整
- 边框色：带透明度，如 `hsl(var(--border) / 0.5)`，视觉“退后”
- 色彩空间：优先 `oklch()` 或 `hsl()`，确保感知均匀
- 背景纹理：可选 1-3% SVG 噪点（base64 内联）消除塑料感

## 3. 深度与边界

- 禁用生硬 `box-shadow`，改用：
  - `inset shadow` 模拟凹陷
  - `gradient border` 模拟玻璃质感
  - `1px` 高光线条置于组件顶部/左侧
- 过渡动画：统一使用 CSS `transition-all duration-200 ease-out`（无需 GSAP）

## 4. 图标规范 (⚠️ npm 按需加载，严防体积膨胀)

- **安装方式**：`pnpm add lucide-react`（必须使用 npm 包，禁止 CDN script 引入(并且按量取用)）

- **导入方式（强制 Tree Shaking）**：
  
  ```tsx
  // ✅ 正确：按需具名导入
  import { Home, User, Settings } from 'lucide-react';
  
  // ❌ 严禁：全量导入（会导致 1MB+ 体积）
  import * as Lucide from 'lucide-react';
  ```

- **Vite 优化配置（关键）**：在 `vite.config.ts` 中强制排除预构建，确保 Rollup 精准摇树：
  
  ```ts
  export default defineConfig({
    optimizeDeps: {
      exclude: ['lucide-react'], // 防止预构建将整个库揉成一团
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: (id) => {
            if (id.includes('lucide-react')) return 'lucide-icons';
          },
        },
      },
    },
  });
  ```

- **尺寸与颜色**：尺寸由 `className="w-5 h-5"` 控制，颜色通过 `className="text-current"` 或具体文本色继承。

- **动态内容**：无需 `createIcons()`，React 组件直接渲染。

## 5. 排版节奏

- 字体：`'Google Sans Flex', system-ui, sans-serif`（通过 `@font-face` 加载 `/resources/google_sans_flex.woff2`）
- 比例：Major Third（1.25）模块化比例
- 间距：全部通过 Tailwind `spacing` token 控制

# Tech Stack & Build Constraints

- 框架：React 19 + Vite（非 Next.js）
- 样式：Tailwind CSS v4 + `@tailwindcss/vite` 插件
- 组件：Shadcn UI（通过 CLI 初始化，基于 `React Aria`，源码位于 `src/components/ui`）
- 图标：`lucide-react`（npm 按需导入，按上述 Vite 配置优化）
- 字体：`google_sans_flex.woff2`（`./public/resources/` 静态资源，`@font-face` 加载）
- 动画：**仅 CSS Transition / Tailwind `transition` 类**（无 GSAP）
- 构建目标：纯静态 SPA
  - `vite.config.ts` 必须设置 `build.target: 'esnext'` 且 `base: './'`
  - 禁用 SSR/SSG，禁用任何服务端 API 调用
  - 路由使用 `react-router-dom` 的 `HashRouter`（兼容 `file://` 协议）
  - 所有资源路径必须为相对路径(我有时不把此页面放在根目录,请使用"./xxx")

# Deliverables

1. 完整项目结构（含 `package.json`, `vite.config.ts`, `tsconfig.json`）
2. `index.html` 中的基础结构（仅需引入主入口，无需额外 script 标签）
3. `app.css` 中的 `@theme` 令牌定义（含 light/dark 变量及 `@font-face`）
4. 图标使用示例（展示 `import { Icon } from 'lucide-react'` 的用法）
5. 页面布局代码（响应式三栏/单栏结构）
6. `vite build` 验证步骤与产物说明
7. 对齐 Fumadocs 美学

# Anti-Patterns (严禁出现)

- ❌ 在 `index.html` 中使用 `<script>` 加载 `lucide.min.js` 或任何 CDN 图标资源(按量使用)
- ❌ `import * as Lucide from 'lucide-react'` 全量导入
- ❌ 安装或引用 GSAP（`gsap.min.js` 及相关动画逻辑）
- ❌ 使用 Shadcn 默认主题色/圆角（必须覆盖为上方 Token）
- ❌ 引入 Next.js / Node.js 服务端特性
- ❌ 字体/图标使用外部 CDN 链接（必须本地 `/resources/`，如需新资源请告知我下载）
- ❌ 高饱和品牌色大面积使用
- ❌ 纯黑/纯白边框
- ❌ 未使用 `@theme` token 的硬编码值
- ❌ 使用 `box-shadow` 代替内阴影/渐变边框
- ❌ 忽略字体加载失败回退方案
- ❌ 修改初始化命令、预设 ID、模板类型或底层组件库（必须保留 `--base aria`）
