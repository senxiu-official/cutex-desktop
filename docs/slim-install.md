# 精简安装 · 批 0 冻结目录

2026-12-22。此表回答**新设备要装什么**，不是现在包里有什么，也不是「设置 → 模块」的开关预设。当前行为见[模块目录](module-catalog.zh-CN.md)，签名包机制见[模块契约 §23](desktop-modules.md)。批 0 不改发布物、安装器、默认开关、公开 SDK 或升级行为。

## 安装规则

- 两档都有核心 12 项。「合入」7 项是能力留在核心或兼容阅读，不是另装 7 个包。「退役」1 项已从应用移除，只作记录。其余 58 项是安装候选，不等于已有 58 个可下载包。
- **精简零预选；标准只预选表中 13 项**。另有选装 44 项和诊断 1 项。切换预设只改新装草稿。包大小按实际依赖闭包、设备已拥有的内容和索引报价计算，不把宿主或共享资产重复计费。
- **归档、存储始终可找回；新装自动迁盘、定时归档到 HDD 默认关**。不把数据命运交给界面包。**升级保留已有图片、模块选择、主题和设置，绝不重套预设**。原来内置的已启用模块转包时，先确认同版兼容包可用，否则保留内置回退；不能用这次无包演练替代升级迁移。
- 每行的归属回答「拿掉桌面这个入口，什么还在？」A 是设备侧执行或交互（包括依赖主机的设备工作流）；B 是主机或运行时能力的操作面；C 是展示或快捷入口；D 是外壳、基础设施或兼容。归属和安装档独立：例如 B 不代表卸载时停主机，A 也不代表允许渲染进程直接访问文件或终端。
- 「依赖」仅列硬模块依赖，须同装，取消父项时先说明受影响子项。主机能力、服务组件和项目开关另判；装了界面不能伪造主机支持、打开项目开关或改变授权。按连接的主机判断可用性，不能以本机的结果替远端作决定。

## 桌面目录

| ID | 名称 | 安装 | 归属 | 依赖 | 能力边界或合入目标 |
|---|---|---|---|---|---|
| `projects` | 项目 | 核心 | D | — | 项目页、概览、成员、记忆、设置；承接旧看板 |
| `approvals` | 审批 | 核心 | D | — | 主机决定待批事项与结果，始终保留处理入口 |
| `runtimes` | 已安装的运行时 | 核心 | D | — | 运行时选择和管理，不等于预装所有运行时 |
| `backend-upgrade` | 后端更新 | 核心 | D | — | 主机更新及恢复 |
| `updater` | 桌面应用更新 | 核心 | D | — | 设备更新及恢复 |
| `shell` | 应用外壳 | 核心 | D | — | 启动、设置、模块管理、安装与修复 |
| `conversation` | 会话 | 核心 | D | — | 消息阅读与输入，含已投递的提醒 |
| `connection` | 连接 | 核心 | D | — | 主机连接与兼容性 |
| `agent-config` | 智能体配置 | 核心 | D | — | 基本配置，运行时专用编辑器另选 |
| `start` | 开始使用 | 核心 | D | — | 新装引导与恢复入口 |
| `archive` | 归档 | 核心 | B | — | 查找、还原归档；HDD 定时策略另设 |
| `storage` | 存储 | 核心 | B | — | 容量、位置与恢复；自动迁盘另设 |
| `task-service` | 任务服务 | 合入 | D | — | 会话仅留旧记录阅读，不复活旧服务 |
| `runtime-packages` | 智能体运行时升级 | 合入 | D | — | 并入运行时管理 |
| `notifications` | 通知 | 合入 | D | — | 外壳执行设备通知；不等于主人通知列表 |
| `mention-grants` | 提及共享 | 合入 | D | — | 随会话和审批处理，主机维护读取授权 |
| `about` | 关于与已知问题 | 合入 | D | — | 外壳设置与版本信息 |
| `onboarding` | 入门引导与更新摘要 | 合入 | D | — | 开始使用与更新入口 |
| `host-maintenance` | 维护升级 | 合入 | D | — | 后端更新，保留维护状态 |
| `project-board` | 项目看板 | 退役 | C | — | 已移除（2026-12-26）：独立窗口和模块都已删除，ID 保留为退役；用过的设备升级后提示一次「项目 → 全部项目」 |
| `delegations` | 委托 | 标准 | B | — | 主机委托、路由、结果与复审继续 |
| `subagents` | 子智能体 | 标准 | B | — | 原运行时管理子线程 |
| `goal` | 目标 | 标准 | B | — | 原运行时管理目标与预算 |
| `plan` | 计划 | 标准 | B | — | 运行时计划更新 |
| `background-terminals` | 后台终端 | 标准 | B | — | 已运行命令不因隐藏列表被停止 |
| `alarms` | 闹钟 | 标准 | B | — | 显示、查看和取消；主机到期投递与唤醒不停 |
| `workspace` | 工作区 | 标准 | B | — | 主机文件能力，界面不直读本地文件 |
| `diff` | 差异 | 标准 | B | — | 主机或运行时改动记录 |
| `terminal` | 终端 | 标准 | A | — | 交互面板，PTY 仍由主机提供 |
| `artifacts` | 成果 | 标准 | B | — | 主机保留发布物、版本与读取权限 |
| `agent-bus` | 智能体总线 | 标准 | B | — | 主机消息投递不停 |
| `owner-notify` | 主人通知 | 标准 | B | — | 主机保留通知与待答，不移除系统通知基础设施 |
| `usage` | 用量 | 标准 | B | — | 主机与运行时计量不停 |
| `quick-chats` | 快速启动 | 选装 | C | — | 会话创建快捷入口 |
| `session-search` | 消息搜索 | 选装 | B | — | 主机消息检索 |
| `thread-search` | 搜索 | 选装 | B | — | 线程内容检索 |
| `notes` | 批注 | 选装 | B | — | 主机保留批注 |
| `bookmarks` | 书签 | 选装 | C | — | 消息定位与标记 |
| `message-popout` | 消息浮窗 | 选装 | C | — | 消息副视图，原消息仍在 |
| `quota-alerts` | 额度提醒 | 选装 | B | — | 额度告警模式与转发由主机管理 |
| `working-indicator` | 工作中提示 | 选装 | C | — | 工作态提示 |
| `chat-bubbles` | 聊天气泡 | 选装 | C | — | 消息外观，保留用户素材 |
| `intro` | 开场 | 选装 | C | — | 首屏展示，不负责下载头像主题 |
| `status-capsule` | 状态胶囊 | 选装 | C | — | 聚合展示，基本状态行由外壳提供 |
| `desk-pet` | 桌宠 | 选装 | C | — | 现有独立包与素材，设备窗口由宿主提供 |
| `jobs` | 作业 | 选装 | B | — | 另需目标主机 job-service；卸界面不删作业 |
| `nci` | NCI 远程作业 | 选装 | B | `jobs` | 远程作业操作面 |
| `baidu-pan` | 百度网盘 | 选装 | A | — | 网盘交互另需主机能力 |
| `workflows` | 工作流 | 选装 | B | — | 主机执行、预算与运行历史 |
| `remote-copies` | 下载 | 选装 | C | — | 传输展示，保留本地文件 |
| `side-chat` | 侧边对话 | 选装 | A | — | 设备侧对话工作流 |
| `service-notify` | 服务通知 | 选装 | B | — | 服务事件来源留在主机 |
| `services` | 服务 | 选装 | B | — | 注册、进程、代理和寿命均由主机管理 |
| `agenda` | 项目议程 | 选装 | B | — | 另看主机能力与项目开关 |
| `member-requests` | 成员请示 | 选装 | B | — | 另看主机能力与项目路由 |
| `safety-grants` | 安全检查放行 | 选装 | B | — | 主机授权不随入口增删 |
| `profile-scope` | 可用账号 | 选装 | B | — | 主机保存可用范围 |
| `owner-variables` | 主人变量 | 选装 | B | — | 主机保存变量和作用域 |
| `feature-profiles` | 功能账号 | 选装 | B | — | 主机管理功能选用账号 |
| `input-refinement` | 输入优化 | 选装 | A | — | 设备输入工作流，账号另配 |
| `claude-accounts` | Claude 订阅与 API | 选装 | B | — | 账号留在主机 |
| `kimi-accounts` | Kimi 订阅 | 选装 | B | — | 账号留在主机 |
| `codex-config` | 运行时配置 | 选装 | B | — | 主机保存专用配置 |
| `peers` | 跨主机协作 | 选装 | B | — | 主机维护协作关系 |
| `remote-access` | 接入 | 选装 | B | — | 主机管理接入，基本连接始终提供 |
| `proxy` | 网络代理 | 选装 | B | — | 入口不改变现有代理设置 |
| `users` | 用户 | 选装 | B | — | 主机管理用户 |
| `profile-import` | 从 CC Switch 导入 | 选装 | B | — | 主机导入能力，不删除已有账号 |
| `quick-switch` | 快速切换 | 选装 | C | — | 当前锁定，拆出前须保留外壳基本导航 |
| `project-view` | 项目页快捷入口 | 选装 | C | — | Shelf、托盘与旧窗格兼容；不是项目页本体 |
| `personal-assistants` | 个人助理 | 选装 | B | — | 主机管理助理和授权 |
| `work-modes` | 构筑 | 选装 | B | — | 主机保存配置，不重置现有选择 |
| `browser` | 浏览器 | 选装 | A | — | 浏览交互；Electron 基座和主进程边界不拆 |
| `whatsapp` | WhatsApp | 选装 | A | `browser` | 浏览器内交互 |
| `home` | 桌面 | 选装 | C | — | 桌面布局与组件容器 |
| `running-agents` | 正在运行的智能体 | 选装 | B | `home` | 显示主机工作态 |
| `world-clock` | 世界时钟 | 选装 | C | `home` | 桌面时钟 |
| `perf-log` | 性能记录 | 诊断 | D | — | 当前锁定，诊断工具与基础故障记录分开 |

不计入 78 项：`project-addon-example` 是示例；第三方模块由用户另装；已退役的旧插件和冻结沙箱不是交付选项。新模块、依赖或预选变化须同步更新此表及 [目录测试](../apps/desktop/test/moduleCatalog.test.ts)。

## 主机、运行时与资源

| 对象 | 安装与保留边界 |
|---|---|
| cutex、cutex-mcp | 主机基础；项目、审批、账号、存储、消息、文件、终端、成果及委托等能力不随界面卸载。仅连接远端的设备不重复计入远端组件。 |
| Native、Claude、Gemini、Kimi、DSH | 按选择和主机支持取原运行时，**不拆独立 CLI，不裁 Native**。界面包不携带运行时副本。 |
| job-service | 可选主机组件，和旧 task-service 无关；不随作业面板移除。 |
| 议程、成员请示、构筑、变量、额度转发 | 主机能力和现有项目设置各自判定，界面显示不代替主机决策。 |
| 头像与开场立绘 | **两档新装均不下载主题、位图和封面**。保留离线回退、稳定 ID 与手动导入；升级先保存旧图再清理旧版。 |
| 其他 | 桌宠及素材按需；气泡、自定义图片等用户数据不删。图标、字体、翻译、Chromium 区域、PDF、DOCX、公式和示例数据不在本批裁减；手机和平板另发。 |

## 旧看板退役清单

**2026-12-26 已完成**（分支 `feat/slim-retire-board`）。做法与下面原清单的对照：

- 核对：「项目 → 全部项目」（`projects`，核心）已有每个项目的在线/成员、需要你、最近活动、筛选与跳转，项目概览有委托结果和成员；看板独有的「健康度、首个问题」读的是 `GET /v2/board`（G1），项目页没有用它，这次不搬。后端接口不动，桌面不再调用；`project-board-summary-v1` 何时下线由后端定。
- 删除：`main/board.ts`、`boardDemo.ts`、`boardSchedule.ts`、`preload/board.ts`、`renderer/board.html`、`renderer/src/board/`、两个打包入口、托盘「项目看板」、`shared/board*.ts`、`AvatarView`（只有看板用）、`lib/boardLink.ts`、`lib/boardModule.ts`、`modules/project-board`、IPC 的 `openBoard` / `setBoardModule` / 启动偏好 / `boardOpen` 事件、`daemon.projectBoard()`。看板没有 Shelf 页或深链类型，不需要转向。
- 升级：`project-board` 进 `RETIRED_MODULE_IDS`（主进程删已装包、不提供；渲染层清开关和固定项），并留在 `RESERVED_MODULE_IDS`，本地模块不能占用。`board-window.json` 原样保留，不读内容（只看是否存在），回退旧版时排序、置顶、隐藏和窗口位置都在；项目页没有对应的排序/置顶/隐藏，所以不迁。用过旧窗口的设备（模块开关存为开，或 `board-window.json` 存在）升级后在窗口提示条里说一次「已并入 项目 → 全部项目」并附「打开全部项目」（`lib/boardRetired.ts`），新装和没用过的设备不提示。
- 回归：`test/boardRetired.test.ts`、`retiredModules`、`moduleCatalog`（退役行保留为记录、不再要求有模块定义）、`modulePacksBuild`、语言与文案守卫。

以下是原清单，留作记录。

1. 对照 `shared/board*.ts`、`main/boardSchedule.ts` 与项目页，逐项核对跨项目概览、状态、待处理、筛选和跳转。`main/daemon.ts` 的 `GET /v2/board`、`project-board-summary-v1` 与旧主机回退先做复用评估；不按窗口名删除后端协议。
2. 停止 `main/index.ts` 的初始化、打开与开机恢复、语言和主机变更、销毁、开发演示；同步 `main/shell.ts` 菜单、`main/board.ts`、`main/boardDemo.ts`、独立 preload、`renderer/board.html`、`renderer/src/board/` 和 `electron.vite.config.ts` 两个打包入口。验证安装包不再含旧窗口和预加载产物。
3. 一起收口 `shared/board.ts` 独立通道和 `shared/ipc.ts`、`preload/index.ts`、`dev/mockBridge.ts` 的 `openBoard`、`setBoardModule`、启动偏好和 `boardOpen` 事件。`App.tsx`、`lib/boardLink.ts`、`lib/boardModule.ts` 不再触发旧窗；深链和保存布局转项目页。
4. 旧 `board-window.json`、模块开关与 `cutex-desktop.modules.flip.project-board-launch` 不再触发自启，不静默删除。保留可迁的排序、置顶和隐藏偏好，窗口位置等仅留回退。清理模块注册、分组、元数据、设置、文案和生成目录时，继续在 `shared/modulePacks.ts` 保留旧 ID，防止旧包重新占位。
5. 回归：旧版开机开启和关闭、跨屏与无旧偏好、断连及旧主机、项目切换与直达会话、托盘菜单、快捷入口关闭、演示与 mock、升级后重启和回退。覆盖 `test/board*`、壳、模块开关、IPC、目录与语言守卫。

## 闹钟演练收据

桌面源 `7b2fdf80`，Windows，Node 24.21.0、pnpm 10.34.6。普通构建仍内置闹钟。演练在新临时目录复制受版本控制的构建输入，移出注册表和中英字典，添加 `packOnly`、样式和第一方具名导出，使用现有构建器打包。预览索引、宿主依赖清单、JS 和 CSS 来自这次实际构建；安装与校验进度由 mock 模拟。不是签名发布，也不是任意第三方包的授权。

| 口径（字节） | 内置 | 缺包，含宿主适配 | 减少 |
|---|---:|---:|---:|
| `out/renderer` 全部 JS + CSS | 44,820,521 | 44,790,958 | 29,563 |
| 同一集合逐文件 gzip 9 | 10,578,423 | 10,571,160 | 7,263 |

`alarms-1.0.0.tar.gz` 为 **35,441 B**，展开 JS 97,237、CSS 23,489、清单 1,626，共 122,352 B。不是安装包 ZIP 或增量更新报价。其余语言块和共享样式仍在宿主；包又带自己的翻译及样式，两个方向的数字不对称。按 gzip 代理口径，标准档再下该包反而多 28,178 B。**这验证了缺包可用，不证明拆每一个小包都有体积收益。**

1. 构建断言：`cutex/alarms/changed` 监听标记存在于内置版和独立包 JS，不存在于缺包版。缺包副本通过桌面类型检查。浏览器实际启动 mock、进入会话和模块设置，闹钟为「可选 · 未下载」；下载后出现 v1.0.0、闹钟开关和状态行登记；移除并等撤销期结束后恢复「未下载」，闹钟开关数为零。未下载时简介仍原样显示 `{{agent}}`，安装后才替换；正式转包前应给索引文案做术语渲染或使用不含占位符的简介。
2. 主机单独验证：`41218fca` 的 `agent_bus::alarms::` 在私有标记目录跑 26 项，移除显示后重跑仍 26 项过。`scheduler_sends_local_http_without_runtime_sender_and_persists_receipt` 用真实调度逻辑、临时回环端口和 Agent Bus 应答替身，推进到到期后，校验 `alarm_system` / `after_turn`、入队回执落盘、下一次 tick 不重发。未到期、取消、重试路径另有覆盖。**证明无桌面即可到期投递，不是对同一只线上闹钟或真实模型唤醒的端到端实测**。桌面 mock 本身没有调度器。
3. 正式转换还要缩减第一方宿主依赖、走签名渠道、处理已启用设备的离线回退、验证各语言和安装来源。不要把演练副本提交或发布；不修改正式 host 表、插槽、声明、公开 API 报告和生成目录。

### 复现（PowerShell）

在干净独立工作树根目录，先将 `TEMP`、`TMP`、`TMPDIR` 指向仓库外的私有空目录。离线依赖缓存须已就绪。`prepare` 只处理已跟踪输入，锚点不符时停止；`measure` 使用受信的本次副本内的构建器，不能传入未知目录。

```powershell
pnpm install --offline --frozen-lockfile --ignore-scripts
pnpm --dir apps/desktop build
$trial = node apps/desktop/scripts/slim-install/prepare.mjs
Push-Location $trial
pnpm install --offline --frozen-lockfile --ignore-scripts
Pop-Location
node apps/desktop/scripts/slim-install/measure.mjs $trial --pack-only
Push-Location $trial
pnpm --dir apps/desktop typecheck
pnpm --dir apps/desktop build
Pop-Location
node apps/desktop/scripts/slim-install/measure.mjs $trial
Push-Location $trial
pnpm --dir apps/desktop exec vite --config vite.preview.config.ts --host 127.0.0.1 --port 52942 --strictPort
Pop-Location
```

端口被占用时改用另一个空闲回环端口。先生成样包再构建副本，因为构建也会解析 mock 索引。宿主试验须另从对应 cutex 源在符合私有 ACL 和标记要求的测试环境运行 `cargo test --offline --locked --lib -- --test-threads=1 agent_bus::alarms::`，不用真实主目录、主机或消息。

## 批 1：头像不下与旧图保留

**无需主人再决定即可开工。** 已定不默认下载、不重置设置、不丢旧图；建议采用本地色块和首字回退，按主题手动取包，不预取封面。只有要改变外观默认（例如改为另带一批位图）才需另定，不以此阻塞迁移。

- 本次普通构建 `kit-20261029` 起步集共 248 个 WebP（124 张原图与 124 张预览，10,437,376 B），而 `portrait-legacy.json` 为全库 1,440 个文件（61,134,744 B）。[构建器](../apps/desktop/scripts/portraitCollectionsBuild.ts)只复制起步集但写全库证明；[旧图导入](../apps/desktop/src/main/portraitCollections.ts)按证明逐项读取并校验整库。只有起步集的旧版本无法通过全库导入，不能直接删掉起步资源再靠现有逻辑恢复。
- 在已有全库和下载主题之外，给历次已发起步集生成可信的子集清单，按实际版本核对文件并原子写入版本目录外的资源库，不把子集标成完整已安装主题。默认保留整个已随包子集，不只留当前可见会话；跨主机、离线和旧对话仍可引用。按内容去重，不覆盖完整主题、自定义或导入图片。
- 把旧版清理放在迁移校验和收据落盘之后。缺图、校验失败、磁盘不足或中断保留旧目录并允许重试，不覆盖头像 ID、主题选择和角色设置，不回放模块预设。测试全库旧版、仅起步集、混合下载、离线和无旧版；覆盖升级重启、回退、主管与个人助理、开场立绘和自定义头像。新装零位图、零自动取图请求；已有图片优先，手动恢复后按原 ID 自动显示。
