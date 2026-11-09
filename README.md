# Play Pair 前端

## 项目概览

本仓库是独立的 Play Pair Web/桌面前端：pnpm 管理依赖，React + TypeScript 生成页面，Vite 构建唯一的 `dist/`；Tauri 消费同一产物提供桌面壳。Web 使用 BrowserRouter，Tauri 使用 HashRouter。桌面 HTTP、文件保存等能力收敛在 `src/platform/`。

M1 界面消费后端账号、个人出行点子、AI 讨论、结构化待办确认和初步方案发布接口。注册需要一次性注册码；服务端要求安全校验时，前端通过可取消的 Worker 求解 PoW。管理员可通过 `/admin` 管理注册码、AI 设置和查看操作记录，普通账号不提供管理入口。OpenAPI 固定快照位于 `contracts/play-pair-api.yaml`，DTO 由 `src/api/openapi.d.ts` 生成；密钥、数据库、AI provider 和出行规则仍归后端仓库。

登录后的 `/settings` 提供个人资料、登录与安全、服务能力分类；账号信息来自后端会话，退出将注销当前会话。工作区采用浅绿旅行视觉，真实地图通过后端地点搜索和静态底图接口显示用户明确选择的地点，逐站行程预览仍是示意动画。V1 发布后，好友通过 `/invite/:token` 预览并同意加入，共同查看和编辑当前计划；“协商工作区”提供成员讨论、需求、地点候选、明确立场、计划建议与历史比较/回溯。AI 建议须由作者审阅、确认公开，再明确申请应用；未表态不会被视为同意。

前端契约固定到后端 `2dfdf11`，需要迁移 00011。必需待办与可选出发提醒分开；仅确认类型可由用户勾选，发布依据服务端 `can_publish`，同时要求核对当前修订。

聊天发送会立即显示待确认消息，失败时保留原文和后来输入的草稿。对话中的行程摘要可打开完整方案与地图；发布初步方案前需要核对当前修订，成功后显示行程海报。发起人可生成邀请链接或完整邀请码，朋友先预览再明确加入。共同编辑和建议显示新旧差异，实际加入人数来自服务器。

稳定 `vX.Y.Z` tag 会构建多架构 Web 镜像并推送 GHCR，然后通知后端仓库执行生产部署。
生产 secrets、Compose 和部署回滚不在本仓库维护，发布配置见 `CHANGELOG.md`。
界面首次以 English 显示。可以使用语言选择器切换简体中文；语言偏好保存在当前浏览器中。界面文案和日期、金额格式会随语言变化，后端提供的行程内容与 AI 回复保留原文。

当前 Pen 设计文件位于 `design/Play Pair-M1-Workspace.pen`，保留登录、讨论工作区、计划检查三屏，并增加聊天摘要、发布核对与海报、邀请和加入反馈的六个可编辑状态；发布核对状态已同步必需待办与可选提醒。Pen → React 的代码生成闭环及新增帧的画布渲染尚未验证，详见 CHANGELOG。

## 快速开始

需要 Node.js 24 与 pnpm：

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Vite 默认通过 `/api/*` 同源代理至 `http://127.0.0.1:8080`，移除 `/api` 后转发给 Go API。只预览界面时服务端可以暂未启动，但真实业务请求需要有效后端会话。

完整联合开发还需要在 Linux/WSL 内安装 Node.js 24、pnpm、GNU Make、Go 1.27+、Docker Compose v2，以及后端配置的 DeepSeek 密钥；地点搜索和真实地图需要后端配置 `AMAP_API_KEY`，前端不持有供应商密钥。PostgreSQL 由后端的 `make db-up` 通过 Docker 启动，无需单独安装数据库服务器。

完整本地联调使用后端仓库的 `make dev`。前端目录名需为 `play-pair-rev-frontend`，与后端仓库并列：

```text
StuTrade/
  play-pair-rev/
  play-pair-rev-frontend/
```

在 WSL/Linux 终端按后端 README 准备环境并完成数据库迁移，再启动联合服务。以下先假设当前目录是前端仓库根目录；前端依赖须由 pnpm 预先安装：

```sh
pnpm install --frozen-lockfile
cd ../play-pair-rev
cp .env.example .env
# 在 .env 中填好 DATABASE_URL 或 TEST_DATABASE_URL、DEEPSEEK_API_KEY；地点接口另配 AMAP_API_KEY
set -a; . ./.env; set +a
make db-up
export DATABASE_URL="${DATABASE_URL:-$TEST_DATABASE_URL}"
make migrate
make dev
```

`make dev` 会同时启动本地 Go API 与 Vite；它本身不会安装前端依赖、启动数据库或执行迁移。标准同级克隆目录是 `../play-pair-rev-frontend`，可直接运行 `make dev`。当前 Codex 工作区目录名带 `-work` 后缀，从后端目录运行时需改用 `FRONTEND_DIR="$(pwd)/../play-pair-rev-frontend-work" make dev`。脚本读取后端 `.env`，并将 `DATABASE_URL`（若未设置则用 `TEST_DATABASE_URL`）交给 Go API；`BACKEND_URL` 供 Vite 同源代理使用。访问 `http://127.0.0.1:5173`。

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

真实后端浏览器验证使用 `pnpm test:integration`，需要显式设置 `PLAYPAIR_INTEGRATION_FIXTURE` 指向隔离测试 fixture JSON，并在 `127.0.0.1:18080` 启动已迁移的独立测试 API。测试在 `5194` 启动前端，不拦截业务 API，不使用生产账号；供应商验证需另行显式启用，环境与验证边界见 CHANGELOG。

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
