# 变更记录

## 待合并：应用式登录页

- 登录页去掉左侧插画、营销标语和左右分栏，改为居中的应用启动页：应用图标、名称、一句说明，登录/注册账号分段切换，带图标的分组输入框和整宽按钮。语言选择放在右上角，会话说明放在底部。
- 背景为全屏的天空、太阳、云、三层山丘和带地点标记的虚线路线（纯 CSS/SVG，无图片），登录卡片为半透明磨砂玻璃；应用图标改为暖色渐变。云和太阳有缓慢动画，开启减少动态效果时关闭。
- 分段切换使用 tablist，支持左右方向键；桌面版（Tauri）显示应用会话说明，网页版保留浏览器会话说明。
- 登录页样式移入 `src/features/auth/AuthScreen.css`，删除旧登录样式和不再使用的文案。

## 待合并：设置页布局

- `/settings` 改为常见的设置页结构：左侧是返回链接、“设置”标题和按“账户 / 管理”分组的单行导航，当前项高亮；右侧居中内容区为标题、说明和“标签—值”行列表。
- 去掉导航项的副标题、箭头和底部身份块，以及内容区的英文眉题和编号；个人资料不再重复显示邮箱。退出登录并入“当前会话”卡片。
- 账户信息仍为只读（后端没有修改资料的接口），页面上直接说明。窄屏下导航变为横向滚动的标签，行改为上下排列。

## 待合并：线上 M1 视觉整合

- 在远端 M1 工作区上更新登录插画、首页卡片、讨论与计划工作区的浅绿视觉，不覆盖登录、注册、PoW、出行与发布流程。
- 新增 `/settings` 账户设置：个人资料、登录与安全、服务能力。资料来自当前后端会话，退出调用现有会话注销逻辑；管理员入口继续跳转原有 `/admin`。
- 工作区在远端前端业务基础上增量迁入 UI：左侧列表可完全收起，展开完成后文字淡入；桌面聊天消息独立滚动，不再拉长页面。
- 首页发起出行区域恢复设计稿的直接输入与灵感快捷项；填写的点子带入既有确认弹窗，确认前不创建出行。
- 首页发起入口和侧栏新建入口现统一为“创建群聊”文案；暂由现有 `POST /trips` 创建会话容器，随后进入真实 AI 规划聊天。后端暂不提供群成员、邀请或成员消息接口，界面不虚构这些多人能力。
- 聊天主面板强调当前会话主题与 AI 规划语境；用户消息仍通过现有 `/trips/{id}/messages` 契约发送，计划、假设确认、发布与导出入口保持可用。
- 同步入口、侧栏与消息输入框的新文案及浏览器测试定位；创建说明明确为与 AI 讨论，不暗示已开放多人聊天。2026 年 10 月 25 日本地 API 契约、ESLint、29 项单测、TypeScript 与生产构建通过，37 项 Playwright 浏览器回归通过（Windows Edge，模拟接口；不等同于真实后端或部署验收）。
- 右侧新增地图示意、地点总览、行程预览三页，直接读取当前草稿或已发布计划。保留目的地、日期、预算及完整计划入口，原有假设确认、发布、导出流程不变。向 AI 提议地点会填入输入框，仍由用户通过原发送流程提交。
- 逐站预览在居中窗口中依序标出地点，点击下一步播放交通移动，最终回到全程总览；时间与天色按计划时区显示。示意位置不是地理坐标，动画时长不是实际路程耗时，不从活动时长推算交通用时。
- 不迁入模拟群聊、投票结果或写死的地点数据；草稿地点不标记为已确认的成员共识。
- 新增设置页浏览器回归；浏览器测试服务改为直接启动项目自带 Vite，允许使用已安装的 Edge 通道验证 Windows 环境。
- 新增规划工具、逐站动画、长消息滚动及侧栏收缩回归。Windows 可先单独启动 `node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5191 --strictPort`，再设置 `UI_TEST_REUSE_SERVER=1` 和 `UI_TEST_BROWSER_CHANNEL=msedge` 运行浏览器测试，避免测试管理器退出时等待服务进程树；CI 仍强制启动隔离服务。

## 待合并：Web 镜像发布

稳定 `vX.Y.Z` tag 现在会先执行契约、Lint 和单元测试，再构建
`ghcr.io/OWNER/play-pair-web` 的 `linux/amd64,linux/arm64` 镜像。镜像同时获得版本 tag、
commit SHA tag、provenance 和 SBOM；已有版本 tag 不允许覆盖。发布完成后通过
`frontend-image-released` repository dispatch 把完整 digest 交给后端生产部署工作流。

镜像内的非特权 nginx 托管 Vite 产物，提供 SPA 回退、安全响应头、健康探针和 `/api/`
同源反向代理。生产 secrets、数据库、服务器 runner 和部署回滚仍归后端仓库。

使用前需在 GitHub 仓库配置：

- secret `PLAY_PAIR_BACKEND_DEPLOY_TOKEN`：只允许触发后端 repository dispatch；
- optional variable `BACKEND_REPOSITORY`：默认 `Jason-skd/play-pair-rev`；
- optional variable `IMAGE_PLATFORMS`：默认 `linux/amd64,linux/arm64`。

私有 GHCR 中 `play-pair-web` package 需授予后端仓库读取权限。tag 的镜像构建或通知失败时，
不得移动已发布 tag；修复流程后使用新 tag 重新发布。

## 待合并：默认 English 界面

- English is the first-use default. A persistent language selector switches between English and Simplified Chinese in the sign-in, trip, planning and administrator views.
- Rebased onto the trip workspace UI (#6): its chat entry, trip tools, journey preview and settings views are translated as well.
- Interface metadata, error messages, native save dialogs, exported plan labels, and date/time/currency formatting follow the selected language. Existing trip content and AI responses from the backend are shown as supplied.
- The Pen design application was unavailable during implementation, so the `.pen` source has not yet been synced to the English interface.

## 待合并：上线准入与 AI 管理（前端 Issue #2）

### 使用与行为

- 契约同步自后端已合并提交 `ce3919e384c3706acf9e4ef8501e1a04d46a7341` 的 `api/openapi.yaml`，更新固定 commit、SHA-256 与正式生成的 TypeScript DTO。未修改后端或建立第二套接口模型。
- 管理员入口 `/admin` 沿用现有侧栏、浅色绿色视觉与 Web/Tauri 路由。角色以当前会话的后端 User 为准，普通成员不挂载管理组件、不发管理请求；后端仍是权限权威。首个管理员需由运维通过后端 CLI 初始化，前端不提供管理员注册。
- 管理控制台支持创建注册码、一次性明文展示与复制、隐藏明文、状态列表、撤销符合条件的注册码，以及只读操作记录。列表只保留契约列表字段；明文不存入浏览器存储，离开页面后无法恢复。已使用、已撤销、已过期的码不可撤销；错误不清空原列表。
- AI 设置支持全局开关、统一账号/全站日额度、模型/搜索调用上限、PoW 模式及动态难度。额度 0 表示不可用；模型/搜索上限分别为 4/3，最终以后端验证为准。暂停 AI 需确认，暂停不阻断登录、计划查看和假设确认等非 AI 路径。
- 注册增加一次性注册码；注册成功但自动登录失败时切换登录，避免重复消费注册码。注册或讨论收到明确 `pow_required`/`pow_invalid` 后获取挑战，以 SHA-256 求解结构化证明。校验时显示状态并允许取消；离开出行或会话时取消旧校验。挑战过期或证明被拒绝时最多重新获取一次，网络故障、供应商失败或已保存输入不会自动重放。
- `pow_required`、`pow_invalid`、`quota_exceeded`、`ai_disabled` 分别处理；失败保留可重试的表单/讨论内容，不暴露供应商或凭据。

### 验证与边界

2026 年 10 月 22 日本地契约校验、Lint、29 条单测、33 条 Chromium 浏览器回归及生产构建通过。新增浏览器覆盖管理员权限、明文一次展示、撤销冲突、配置往返/上限/暂停确认、注册和讨论的真实 Worker 证明、四类错误、取消（含挑战请求尚未返回）、过期重取、注册成功后登录重试，以及切换账号后旧列表成功/401 响应的隔离；管理页与注册页在 1440/390/320px 无横向溢出。接口均为测试模拟，不等同于真实后端验收。

PoW 使用无新增依赖的 Worker JS SHA-256，协议为 UTF-8 `nonce + solution`（无分隔符），支持服务端难度而不写死 18 位。Windows 无头 Chromium 单设备样本中，12/18/20 位挑战分别约 60ms/4.38s/5.20s；后台求解期间主线程定时器继续运行，64 位校验在约 50ms 可取消。10,000 次哈希样本为 Worker JS 69ms、WebCrypto 58ms；两者桌面表现接近，选 Worker JS 避免对 WebCrypto 的能力依赖。难度、随机挑战和设备影响耗时，不将这些样本当作固定等待时间；真实移动设备性能仍待实测。

Web 与 Tauri 继续共享前端和契约；生产构建独立输出 Worker，Tauri CSP 增加同源 Worker 许可。本轮未执行真实后端联调、Tauri 原生安装运行或真实手机测试。Pen 应用连接失败，新管理页面及注册改动尚未同步至 `.pen`，不宣称设计生成闭环已完成。

## 待合并：M1 前端工作区（基线 e47be23293671641a1d7ad01f44bf55f6a51a056）

### M1 前端工作区

实现注册/登录、个人 Trip 列表、出行点子、AI 讨论、planning 草稿、后端返回的问题/假设、假设确认、V1 发布和只读查看。API 请求与 DTO 依照固定后端 commit `6056e41c6f2aab12c71437cbf019d39709adfc16` 的 OpenAPI 快照；DTO 来源为 `src/api/openapi.d.ts`，不手写一份平行接口模型。

所有业务请求都使用 Bearer token。token 存于当前浏览器会话的 `sessionStorage`，不保存密码。讨论成功后采用后端返回的 `revision`；`409` 后重读 trip 和 planning；讨论返回 `503` 且 `input_saved: true` 时刷新状态并告知原输入已保存，不自动重发。

规划页显示服务端问题、行程、预算、硬性日期/预算/目的地边界、尚未确定项、假设、事实与来源。V1 只能在后端接受后发布；发布后客户端只提供读取和导出，不继续修改。

M1 页面保留原始点子与讨论记录，后续调整通过对话提出，避免调用会重置规划状态的点子更新接口。活动时间按计划时区展示起止时间；讨论发送失败时保留输入，只有确认成功或后端明确标记已保存时才清空。

界面保留讨论与计划两层结构，提高辅助文字的字号与对比度，并扩大主要按钮点击区域。硬性边界、已记录的需要、已核实信息与参考来源收在“更多计划详情”中；发布阻塞事项、待确认假设和待核实信息仍直接展示。窄屏登录页切换为单列。

新建弹窗支持焦点循环、关闭后焦点返回和 Escape 关闭；输入法组合状态下的 Escape 不关闭弹窗，创建请求进行中也不可误关闭。工作区标签支持方向键、Home/End 和明确的标签/面板关联。中文输入法选词的 Enter 不会发送；发送期间继续编辑的草稿会保留。讨论、假设确认、发布和刷新请求按出行及会话上下文隔离，切换页面或会话后忽略旧响应，避免旧出行覆盖当前页面。

### 联合开发与环境路由

后端 `make dev` 通过 `FRONTEND_DIR` 默认定位同级 `play-pair-rev-frontend`，读取后端 `.env`，启动 Go API 与 Vite；数据库和迁移由开发者预先启动/执行。后端进程设 `BACKEND_URL`，Vite 将 `/api/*` 同源代理过去并去掉 `/api` 前缀。Web 部署也需同源反向代理到后端根路由，因为后端不处理 CORS/OPTIONS。

Tauri 与 Web 共用 `dist/`。Web 使用 BrowserRouter 和相对 `/api`；Tauri 使用 HashRouter 和原生 HTTP 插件，默认本地地址为 `http://127.0.0.1:8080`。Tauri 目前只允许本机 API；配置远端 HTTPS 前，需将准确 origin 加入网络 capability 与 CSP。

### 设计与素材

`design/Play Pair-M1-Workspace.pen` 已建立并保存在本仓库，包含登录、M1 讨论工作区与计划检查三屏。登录界面从 React 页面导入为可编辑图层；讨论与计划页依据已有 React M1 实现重建。尚未验证 Pen → 标准 React/TypeScript 代码生成的完整流程，不能将手工同步等同于已完成设计源头要求。2026 年 10 月 21 日的易读性、折叠详情和键盘交互修复已在 React 完成；本轮 Pen MCP 无法连接应用，设计文件尚未同步这些变更。CC0 朋友野餐照片仅作氛围图，来源和使用边界见 `THIRD-PARTY.md`。

### 验收边界

2026 年 10 月 21 日本地检查：OpenAPI 契约校验、ESLint、TypeScript/Vite 构建、3 条 Vitest 测试及 13 条 Chromium 浏览器回归全部通过。1440、390、320px 的计划页无横向溢出，展开详情后的发布按钮可进入视口。浏览器回归使用模拟接口及组合输入事件，不代表真实 Windows 输入法、后端或 Tauri 原生环境验收。

新增 `pnpm test:ui` 浏览器回归和独立测试配置，所有接口使用隔离的模拟响应，覆盖中文输入法、发送草稿保留、跨出行延迟响应、创建弹窗、标签/折叠键盘操作以及桌面与窄屏布局。报告和截图保存在 `output/playwright/`，不进入交付源码。前端检查工作流加入 Chromium 安装与浏览器回归步骤；远端检查和桌面矩阵构建结果以 PR 的实际运行记录为准。

本地已执行 OpenAPI 校验、TypeScript/Vite 构建、ESLint 和 API 客户端单测。真实 Go/PostgreSQL、DeepSeek/Tavily 联调需后端依赖、数据库、迁移和密钥；当前机器缺 Go、Docker、Make 与 Rust/MSVC 工具链，故 `make dev` 与 Tauri 原生打包尚未本机运行。
