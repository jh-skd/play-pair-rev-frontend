# PlayPair 前端

## 项目概览

PlayPair 是面向多人休闲出行的 AI 规划助手。本仓库负责 Web 原生前端，使用 pnpm 管理依赖、React 构建界面，并以 pen.ai 完成 UI 设计；原生桌面端计划后续通过 Tauri 提供。后端由独立仓库维护，不在本仓库实现；前端通过后端契约使用第三方 API 能力，不直接与第三方 API 通信。

当前代码保留 Vite、React 与 TypeScript 的初始脚手架，业务界面尚未开始实现。产品目标、里程碑与验收要求以 [ROADMAP.md](ROADMAP.md) 为准，架构与工程边界以 [AGENTS.md](AGENTS.md) 为准。

## 快速开始

需要 Node.js 与 pnpm。安装锁定依赖并启动开发服务器：

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Vite 会输出本地访问地址。构建配置、运行限制与版本变化见 [CHANGELOG.md](CHANGELOG.md)。

## 开发验证

```sh
pnpm lint
pnpm build
```

`pnpm lint` 检查 TypeScript 与 React 源码，`pnpm build` 执行 TypeScript 项目构建并生成前端产物到 `dist/`。当前没有自动化测试与后端服务依赖；涉及后端联调时，接口契约与运行方式应以后端仓库为准。

## 文档索引

- [AGENTS.md](AGENTS.md)：仓库 AI 协作、工程约束与前端边界，是治理的权威来源。
- [CHANGELOG.md](CHANGELOG.md)：版本变化、使用方法、配置和重要限制。
- [ROADMAP.md](ROADMAP.md)：PlayPair 产品目标、里程碑与验收要求。
- [PlayPair 1.0 项目框架说明](docs/PlayPair_1.0_模块化框架说明.docx)：PlayPair 1.0 的产品框架原始资料。

依赖版本以 `package.json` 与 `pnpm-lock.yaml` 为准，产品规划以 `ROADMAP.md` 为准，工程边界以 `AGENTS.md` 为准。
