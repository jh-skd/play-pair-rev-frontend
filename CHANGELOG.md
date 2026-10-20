# 变更记录

## 本地后端代理

Vite 开发服务器固定监听 `127.0.0.1:5173`，并将 `/health`、`/ready`、`/users`、
`/sessions`、`/trips` 代理至 `http://127.0.0.1:8080`。使用 `BACKEND_URL` 可覆盖目标。
前后端同源后，业务请求使用相对路径，不需要 CORS。

完整网站应在后端仓库预先准备数据库、迁移、依赖和供应商密钥后执行 `make dev`；该命令只
联合启动后端与本前端，任一进程退出时同时清理另一端。当前业务界面尚未实现，启动成功
不表示完整业务网站已经验收。

本仓库保存固定后端 commit 的 OpenAPI 快照，并由 `pnpm api:generate` 生成 TypeScript
类型；`pnpm api:check` 校验来源、快照摘要、生成同步和 TypeScript 编译。供应商密钥和能力
只保留在后端，前端不直接调用第三方 API。
