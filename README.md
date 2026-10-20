# PlayPair 前端

## 项目概览

PlayPair 是面向多人休闲出行的 AI 规划助手。本仓库负责 Web 原生前端，使用 pnpm 管理依赖、React 构建界面，并以 pen.ai 完成 UI 设计；原生桌面端计划后续通过 Tauri 提供。后端由独立仓库维护，不在本仓库实现；前端通过后端契约使用第三方 API 能力，不直接与第三方 API 通信。

当前代码保留 Vite、React 与 TypeScript 的初始脚手架，业务界面尚未开始实现。产品目标、里程碑与验收要求以 [ROADMAP.md](ROADMAP.md) 为准，架构与工程边界以 [AGENTS.md](AGENTS.md) 为准。

前端由独立的后端仓库 `play-pair-rev` 提供 API、PostgreSQL 与迁移，并通过 DeepSeek/Tavily
访问第三方能力；本仓库不保存供应商密钥，也不直接调用第三方 API。

## 快速开始

需要 Node.js 与 pnpm。安装锁定依赖并启动开发服务器：

```sh
pnpm install --frozen-lockfile
pnpm dev
```

仅编辑界面时可单独运行前端；Vite 会输出 `http://127.0.0.1:5173`。构建配置、运行限制与版本变化见 [CHANGELOG.md](CHANGELOG.md)。

### 本地验证完整网站

前端不能独立验收真实业务网站。先在**后端仓库**准备 `.env` 并填入有效的
`DEEPSEEK_API_KEY`、`TAVILY_API_KEY`，然后从后端仓库执行：

```sh
git clone git@github.com:Jason-skd/play-pair-rev.git ../play-pair-rev
cd ../play-pair-rev
make dev
```

`make dev` 默认使用同级的 `play-pair-rev-frontend`，读取后端 `.env` 后只启动 Go 后端和
本仓库的 Vite。它不安装依赖、不启动 PostgreSQL、不执行迁移或健康检查；数据库、迁移和
前端依赖需要提前准备。访问 `http://127.0.0.1:5173`；Vite 将
`/health`、`/ready`、`/users`、`/sessions`、`/trips` 代理至 `http://127.0.0.1:8080`。
后端地址可用 `BACKEND_URL` 覆盖。任一服务退出时，另一服务会被终止并回收。

业务请求应使用相对路径，不要硬编码后端主机或端口。前后端同源后不需要 CORS。

### API 契约

后端仓库的 `api/openapi.yaml` 是机器可读的权威契约，覆盖健康探针、账号、会话、点子与
规划操作及其 DTO。本仓库在 `contracts/play-pair-api.yaml` 保存固定后端 commit 的只读快照，
并在 `contracts/backend-commit.txt` 记录来源版本。`pnpm api:generate` 只生成 TypeScript
类型；`pnpm api:check` 校验快照摘要、生成同步并执行 TypeScript 编译。不要手工编辑快照或
生成类型，也不要在组件中手写与契约平行的 DTO。

后端 OpenAPI 不包含 OpenAI 或其他模型供应商凭据，也不暴露供应商 API。DeepSeek、Tavily、
OpenAI 等密钥只存在于后端进程环境；前端不会获得这些密钥。

## 开发验证

```sh
pnpm api:check
pnpm lint
pnpm build
```

`pnpm api:check` 验证固定契约与生成类型；`pnpm lint` 检查源码，`pnpm build` 执行完整
TypeScript 与 Vite 构建。当前尚未完成业务 API 集成，因此不宣称存在可验收的完整业务前端。

## 文档索引

- [AGENTS.md](AGENTS.md)：仓库 AI 协作、工程约束与前端边界，是治理的权威来源。
- [CHANGELOG.md](CHANGELOG.md)：版本变化、使用方法、配置和重要限制。
- [ROADMAP.md](ROADMAP.md)：PlayPair 产品目标、里程碑与验收要求。
- [PlayPair 1.0 项目框架说明](docs/PlayPair_1.0_模块化框架说明.docx)：PlayPair 1.0 的产品框架原始资料。

依赖版本以 `package.json` 与 `pnpm-lock.yaml` 为准，产品规划以 `ROADMAP.md` 为准，工程边界以 `AGENTS.md` 为准。
