# Play Pair 前端

## 项目概览

本仓库是独立的 Play Pair Web/桌面前端：pnpm 管理依赖，React + TypeScript 生成页面，Vite 构建唯一的 `dist/`；Tauri 消费同一产物提供桌面壳。Web 使用 BrowserRouter，Tauri 使用 HashRouter。桌面 HTTP、文件保存等能力收敛在 `src/platform/`。

M1 界面消费后端账号、个人出行点子、AI 讨论、草稿/假设确认和 V1 发布接口。注册需要一次性注册码；服务端要求安全校验时，前端通过可取消的 Worker 求解 PoW。管理员可通过 `/admin` 管理注册码、AI 设置和查看操作记录，普通账号不提供管理入口。OpenAPI 固定快照位于 `contracts/play-pair-api.yaml`，DTO 由 `src/api/openapi.d.ts` 生成；密钥、数据库、AI provider 和出行规则仍归后端仓库。

登录后的 `/settings` 提供个人资料、登录与安全、服务能力分类；账号信息来自后端会话，退出将注销当前会话。工作区采用浅绿旅行视觉，地图示意与行程预览读取当前计划。V1 发布后，好友通过 `/invite/:token` 预览并同意加入，共同查看和编辑当前计划；“协商工作区”提供成员讨论、需求、地点候选、明确立场、计划建议与历史比较/回溯。AI 建议须由作者审阅、确认公开，再明确申请应用；未表态不会被视为同意。

生产 Web 镜像不再推送至 GHCR 或触发 GitHub 工作流通知，而是由同级目录 `play-pair-rev-frontend` 通过后端仓库的 `make prod-up` / `make prod-update` 从源码本地构建。
生产 secrets、Compose 和部署回滚不在本仓库维护，发布与部署变更见 `CHANGELOG.md`。
界面首次以 English 显示。可以使用语言选择器切换简体中文；语言偏好保存在当前浏览器中。界面文案和日期、金额格式会随语言变化，后端提供的行程内容与 AI 回复保留原文。

当前 Pen 设计文件位于 `design/Play Pair-M1-Workspace.pen`，包含登录、讨论工作区、计划检查三屏，以及新增的 AI 引导卡片与日历组件。登录页由本地 React 页面导入为可编辑图层，讨论与计划页依据已有 M1 实现重建。Pen → React 的代码生成闭环尚未验证；线上新视觉与设置分类尚未同步至 Pen，设计文件仍待同步，详见 CHANGELOG。

## 快速开始

需要 Node.js 24 与 pnpm：

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Vite 默认通过 `/api/*` 同源代理至 `http://127.0.0.1:8080`，移除 `/api` 后转发给 Go API。只预览界面时服务端可以暂未启动，但真实业务请求需要有效后端会话。

完整联合开发还需要在 Linux/WSL 内安装 Node.js 24、pnpm、GNU Make、Go 1.27+、Docker Compose v2，以及后端配置的 DeepSeek 密钥；地点接口需要高德配置。PostgreSQL 由后端的 `make db-up` 通过 Docker 启动，无需单独安装数据库服务器。

完整本地联调使用后端仓库的 `make dev`。前端目录名需为 `play-pair-rev-frontend`，与后端仓库并列：

```text
StuTrade/
  play-pair-rev/
  play-pair-rev-frontend/
```

在 WSL/Linux 终端按后端仓库 `docs/本地运行手册.md` 准备环境（Windows + WSL、Docker Desktop、
`.env`、数据库和常见故障均有逐步说明）。前端依赖须由 pnpm 预先安装，然后在后端目录用统一入口启动联合服务：

```sh
pnpm install --frozen-lockfile
cd ../play-pair-rev
cp .env.example .env      # 首次；在 .env 填 DEEPSEEK_API_KEY，地点接口另配 AMAP_API_KEY
make local                # 起数据库 + 迁移 + 同时启动 Go API 与 Vite
```

`make local` 复用 `make db-up`、`make migrate` 与 `scripts/dev-local.sh`，会先检查 Docker
和 `.env`；`Ctrl + C` 一起停止。只在数据库与迁移已就绪时，也可直接 `make dev`。
`make dev` 会同时启动本地 Go API 与 Vite；它本身不会安装前端依赖、启动数据库或执行迁移。
标准同级克隆目录是 `../play-pair-rev-frontend`，可直接运行 `make dev`。脚本读取后端 `.env`，
并将 `DATABASE_URL`（若未设置则用 `TEST_DATABASE_URL`）交给 Go API；`BACKEND_URL`
供 Vite 同源代理使用。访问 `http://127.0.0.1:5173`。

## 开发验证

```sh
pnpm api:check
pnpm lint
pnpm test
pnpm build
```

`api:check` 校验后端 commit/SHA256 固定的 OpenAPI 快照、生成类型同步与 TypeScript 编译。契约更新先从获批的后端 commit 同步 `contracts/`，再运行 `pnpm api:generate`；不能手工编辑快照或生成文件。

浏览器交互回归使用 Playwright；首次使用需安装 Chromium：

```sh
pnpm exec playwright install chromium
pnpm test:ui
```

测试在独立的 `127.0.0.1:5191` 启动 Vite，拦截全部业务接口并使用模拟数据，不需要后端、数据库或真实账号。覆盖中文输入、异步响应与出行切换、弹窗焦点、标签键盘操作、详情折叠和窄屏溢出。截图、失败 trace 和 HTML 报告位于 `output/playwright/`；这些结果不替代真实后端联调。

真实后端浏览器验证使用 `pnpm test:integration`，需要显式设置 `PLAYPAIR_INTEGRATION_FIXTURE` 指向隔离测试 fixture JSON，并在 `127.0.0.1:18080` 启动已迁移的独立测试 API。测试在 `5193` 启动前端，不拦截业务 API，不使用生产账号，不发 AI 或高德请求；环境与验证边界见 CHANGELOG。

桌面开发需要 Rust 工具链：

```sh
pnpm tauri:dev
pnpm tauri:build
```

Tauri 的 `frontendDist` 指向 `../dist`，构建前执行 `pnpm build`。桌面环境通过 `@tauri-apps/plugin-http` 访问后端，绕过 WebView 的 CORS 预检；默认本地地址是 `http://127.0.0.1:8080`。生产 HTTPS 地址用 `VITE_TAURI_API_BASE_URL` 配置，并将准确 origin 加入 `src-tauri/capabilities/default.json` 和 CSP；当前 capability 仅开放本机 API。Web 与 Tauri 共用 `dist/`，不维护第二份 UI。

## 文档索引

- [AGENTS.md](AGENTS.md)：仓库架构、职责和实施约束。
- [CHANGELOG.md](CHANGELOG.md)：实现状态、使用方式与边界。
- [ROADMAP.md](ROADMAP.md)：Play Pair 产品目标与里程碑。
- [design/Play Pair-M1-Workspace.pen](<design/Play Pair-M1-Workspace.pen>)：Pen 设计文件，与 React 前端同库维护。
- [contracts/README.md](contracts/README.md)：前端 API 快照的来源与更新流程。
- [Play Pair 1.0 项目框架说明](<docs/Play Pair_1.0_模块化框架说明.docx>)：产品框架原始资料。
