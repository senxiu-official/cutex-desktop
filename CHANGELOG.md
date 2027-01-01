# Changelog

## 0.3.1 "Everflow"

- 0.3.1 is the first public release of the 0.3 series. Version 0.3.0 was prepared but never released, for the desktop or for TethysUNE Core; everything below is new since 0.2.12. TethysUNE Core 0.3.1 fixes upgrades, fresh installs and service commands on Linux hosts with systemd user services.
  本版是 0.3 系列的首个公开版本（0.3.1）。桌面端和 TethysUNE Core 的 0.3.0 都已准备但从未发布；下面列出的都是 0.2.12 之后的新内容。TethysUNE Core 0.3.1 修复了使用 systemd 用户服务的 Linux 主机上的升级、全新安装和服务命令。

- The first run starts with a chat. Sign in with ChatGPT, Claude, an API key or a Chinese model (DeepSeek or Kimi); when the host supports it, a key is checked on the spot. Projects and teams can wait until later.
  首次启动直接开始聊天：用 ChatGPT、Claude、API key 或国产模型（DeepSeek、Kimi）登录，主机支持时 key 当场验证；建项目、配团队可以以后再做。

- Install only what you use. Getting started offers Minimal, Standard and Custom, avatar themes and covers download separately, and a runtime installed from there can be undone. Upgrading keeps your modules, avatar and settings. The old project board is retired; its content is under Projects › All projects.
  按需安装：「开始使用」提供精简、标准、自定三档，头像主题与封面单独下载，从这里安装的运行时可以撤销。升级后保留原有模块、头像和设置。旧看板退役，内容并入「项目 › 全部项目」。

- Everyday use is smoother. Browser actions and incoming cards no longer take focus while you type, the window pauses refreshing in the background and catches up in steps when you return, and sending follows the current turn rather than the sidebar. Freezes are recorded in the local diagnostics log.
  日常使用更顺畅：打字时焦点不再被浏览器操作或新卡片抢走；窗口在后台暂停刷新，切回后分段补上；发送按当前回合判断，不再依据侧栏状态。卡顿会记录在本机诊断日志中。

- The page context menu starts with Back, Forward and Reload, and mouse side buttons work. Agents can answer page dialogs, read long pages in parts, edit fields, and upload or download files for the current task. With send approval on, an agent cannot accept a dialog directly or answer a prompt without explicit text. A named identity can use a fixed exit (HTTP or SOCKS5).
  网页右键菜单顶部固定「后退 / 前进 / 重新加载」，支持鼠标侧键。智能体可以应答网页对话框、分段读取长页面、编辑输入框，并为当前任务上传或下载文件。开启发送确认时，智能体不能直接确认对话框，也不能不写文字就应答输入提示。具名浏览器身份可以使用固定出口（HTTP 或 SOCKS5）。

- The Agent page opens on a Progress overview, with tabs for items to handle, delegations, rules, usage, info and management. Fork with a chosen name, account and model; revert is under Progress. Hover an agent in a conversation to see its model, account and status. Personal assistants use the same page.
  智能体页以「进展」总览打开，另有要处理、委托、规则、用量、信息、管理标签。分叉时可选名字、账号和模型，回退在「进展」里。在对话中悬停智能体可查看它的模型、账号和状态。个人助理也使用同一页面。

- "Profile" is now called "Account". Switch accounts from the composer, where an unusable account says why. Order or hide models per account, and preview before archiving or deleting an account. The tray has Fixed, Auto-hide and Off modes, and tapping Alt shows keyboard shortcuts.
  「Profile」改名为「账号」。可在输入框切换账号，不能用的账号会说明原因；可按账号排序或隐藏模型，归档或删除账号前先预览。托盘分为固定、自动隐藏、关闭三档；轻点 Alt 显示快捷键。

- Every Settings page has its own row in the sidebar, and single on/off options use switches. Two hosts of yours can be connected in one step. On supported hosts, maintenance mode pauses agents, upgrades the backend and shows each step, and Agent programs (formerly Runtimes) explains why a runtime is kept before cleaning up.
  设置左栏每页单独一行，单个开关选项统一使用滑块开关。你自己的两台主机可以一步互通。在支持的主机上，维护模式会暂停智能体、升级后端并显示每一步；「智能体程序」（原「运行时」）清理前会说明保留某个运行时的原因。

- Crash reports are not uploaded, and freeze and performance records stay on this device. Desktop builds are available for Windows x64, Linux x64 and macOS (Apple silicon and Intel). The backend runs on Windows x64 and Linux x64; on macOS, connect to a remote host.
  崩溃报告不会上传，卡顿与性能记录只保存在本机。桌面端提供 Windows x64、Linux x64 和 macOS（Apple 芯片与 Intel）版本。后端支持 Windows x64 和 Linux x64；在 macOS 上请连接远程主机。

## 0.2.12 "Beautiful World"

- In-page navigation no longer disables the browser module. If an agent cannot open a tab, the result distinguishes an unavailable browser, a cancelled action and an unsupported operation.
  修复页内导航导致浏览器模块被误判为关闭的问题。智能体无法打开标签页时，可区分浏览器不可用、操作取消和不支持的操作。
- Open an individual message in a separate window. Replies continue to update as they arrive.
  可将单条消息放入独立浮窗，回复生成时浮窗同步更新。
- The main window automatically reloads after a renderer crash, at most twice per minute. Further crashes show a recovery page. GPU process failures and unresponsive processes are recorded for diagnostics.
  主窗口渲染进程崩溃后会自动重载，每分钟最多两次。再次崩溃时显示恢复页。诊断日志会记录 GPU 进程异常和进程无响应事件。
- On macOS, connect to a remote Windows or Linux host for this release. The updated local backend and Native runtime are available only on Windows x64 and Linux x64.
  本版 macOS 客户端请连接远程 Windows 或 Linux 主机。新版后端和 Native 运行时仅提供 Windows x64 和 Linux x64 构建。


## 0.2.11 "Beautiful World" (2026-12-03)

- Open a project in one Shelf page for its overview, members, delegations, settings, and collaboration. An automatic Shelf entry can follow the current conversation.
  在同一 Shelf 项目页查看概览、成员、委托、设置和协作。Shelf 中的自动项目入口可跟随当前会话。
- Presenter View puts the audience and presenter in separate windows. Choose a display for the audience and use the deck's own presenter page when available.
  演讲者视图使用独立的观众窗口和演讲者窗口。可指定观众屏幕，并在演示文稿提供时使用其专属演讲者页面。
- Customize the desktop with floating bars, per-widget backgrounds and text colors, and cover images up to 4K. Oversized images are reduced to fit where supported.
  桌面支持悬浮栏、逐个小组件设置背景和文字颜色，以及最高 4K 的封面。支持的入口会自动缩小超出限制的图片。
- On compatible hosts, forward image attachments by reference and view forwarded images when access allows. Personal assistants can manage communication permissions and review recent receipts.
  在兼容主机上，可通过引用转发图片附件，并在有访问权限时查看。个人助理可管理联络权限、查看近期回执。
- Delegations can be filtered for anomalies. Service and job tables adapt to narrower panes, and failed recurring tasks link to their details.
  委托支持按异常筛选。服务与作业表格会适配较窄的窗格，定期任务失败通知可打开详情。

## 0.2.10 "Beautiful World" (2026-11-28)

- Edit images attached to a message or opened in the viewer. Crop, rotate, annotate or redact parts of an image. The viewer's controls stay accessible while zoomed in.
  编辑消息附件或查看器中打开的图片，可裁剪、旋转、标注和遮盖。放大图片时仍可使用查看器工具栏。
- Input refinement opens above the composer and keeps the conversation in place. You can choose a template and its model from the refinement button.
  输入优化浮在输入区上方，不会挪动会话内容。可从输入优化按钮选择模板及其模型。
- Choose from 16 app icon styles. Luodian (mother-of-pearl) is the default, including in the installer. Download full portrait themes from Appearance when you need them.
  可在 16 种应用图标间切换，默认使用螺钿，安装包也使用此图标。可在外观中按需下载完整头像主题。
- On supported hosts, Artifacts opens to For you. Switch to All, filter by file type or purpose, or star an item to move it into For you.
  支持此功能的主机上，成果页默认打开「呈阅」。可切换到「全部」，按文件类型和用途筛选，或为条目标星以移入「呈阅」。
- Manage skills by runtime in Runtime configuration. Settings share one host picker, detail pages return to the previous row, and avatar controls are under Appearance. The optional status capsule is managed in Modules and status-row controls are under Conversation → Input.
  在「运行时配置」中按运行时管理技能。设置共用一个主机选择器，子页返回时回到原来的位置，头像控制集中在「外观」。状态胶囊可在「模块」中启用，状态行设置移到「会话 → 输入」。
- Project memory changes have their own timeline entry. Next Up explains why Read now is unavailable and clarifies how long a busy host may keep an item waiting.
  项目记忆的增删改在时间线中单独显示。「接下来」会说明「现在读取」不可用的原因，并明确主机繁忙时最多还要等待多久。
- Sidebar search combines filters in one menu and links to the full history results. Pin frequently used turn actions. Side chat keeps one streaming reply and shows an excerpt and time for the source message.
  侧栏搜索将筛选集中在一个菜单中，并可打开完整的历史结果。常用回合操作可以固定。侧边对话只显示一份流式回复，并显示来源消息的摘要与时间。
- The host picker shows the backend version for each online host. Browser identity sign-out and data clearing apply to the selected host, and services can open in the app again when another host is selected.
  主机选择器显示每台在线主机的后端版本。浏览器身份的退出登录和清理数据按主机生效。查看另一台主机时，服务也可以在应用内打开。
- The New agent page groups profiles by provider. On supported hosts, the desktop uses host-backed unread and attention state and shows personal assistant briefs and reminders.
  新建智能体页面按服务商分组显示配置。在支持的主机上，桌面使用主机同步的未读和待处理状态，并显示个人助理简报与提醒。

## 0.2.9 "Beautiful World" (2026-11-26)

- Fixed: choosing a project or model on the New agent page had no effect.
  修复了在新建智能体页面选择项目或模型不生效的问题。

## 0.2.8 "Beautiful World" (2026-11-26)

- Adds browser identities with separate logins, history and browser settings. Grants name the identity and signed-in sites; agent tabs keep their separate login environment.
  新增浏览器身份，分别保留登录状态、历史记录和浏览设置。授权标签页时会说明身份及已登录网站；智能体标签页继续使用独立的登录环境。
- Adds saved passwords for owner tabs. Windows uses Credential Manager and Windows Hello; Linux requires a supported system keyring, and macOS uses the Keychain. Filling, showing and copying remain controlled by main and owner input.
  新增自用标签页的密码保存。Windows 使用凭据管理器及 Windows Hello，Linux 需要受支持的系统密钥环，macOS 使用钥匙串；填充、显示和复制由主进程及用户操作控制。
- Adds a background-playback switch for each owner tab and a history keyboard shortcut. Tabs without background playback pause when off screen.
  每个自用标签页可单独选择后台播放，并提供历史记录快捷键；未启用后台播放的标签页在离开屏幕后暂停。
- Improves past-task search with time, sender, content-kind and project filters, newest-first results and turn timestamps on hosts that provide the new search capability. Older hosts retain their supported search.
  支持新搜索能力的主机可按时间、发送者、内容类型和项目筛选历史任务，结果按最新排序并显示回合时间；旧主机继续使用原有搜索能力。
- Makes delegation waits, approvals and terminal notices clearer, with links to the relevant result or approval where the host provides them. Updates project controls and activity information on supporting hosts.
  更清楚地显示委托等待、审批及结束原因，并在主机提供相关信息时直达结果或审批位置；支持的主机还提供项目控制和活动信息。
- Improves conversation rendering, scrolling and updates to reduce visible flicker. Module settings now distinguish a module's source, version and active registration more clearly.
  改进会话渲染、滚动和更新，减少可见闪动；模块设置更清楚地显示来源、版本和实际加载状态。
- Provides WhatsApp observation as a separate module, off by default, while retaining service notifications as the general channel for services.
  WhatsApp 观察作为独立模块提供，默认关闭；服务通知继续作为各项服务的通用通知渠道。

- The matching host and runtime releases have their own upgrade steps and signatures. Existing agents retain their selected runtime. Linux Native requires a capable system bubblewrap and host support for sandbox startup; see Known issues.
  配套主机和运行时发布各自提供升级步骤与签名。已有智能体保留所选运行时。Linux 原生运行时需要可用的系统 bubblewrap，以及主机支持沙盒启动；详见已知问题。

## 0.2.7 "Beautiful World" (2026-11-23)

- Shows reasoning effort as an explicit level and labels Claude aliases with their model family and reported version. Unsupported or unreported values have clear explanations; older hosts use the available fallback.
  推理强度显示具体档位，Claude 别名显示模型系列和已报告版本；对不支持、未上报的值给出明确说明，旧版主机使用可用的回退信息。
- Adds a shared Model and context layout across runtimes, with per-field sources and per-model overrides, plus batch model changes with per-agent results.
  各运行时统一使用「模型与上下文」设置，显示各项来源、支持按模型覆盖，并提供带逐个结果的批量换模型。
- Makes Next Up delivery state clearer, including message age, note destinations, blocked retries and uncertain outcomes. Interrupt and send preserves all selected unread owner inputs in order on supported hosts.
  「接下来」显示消息时间、便条去向、重试受阻和结果未确认的原因；支持的主机上，「打断并发送」按顺序携带选中的全部未读用户输入。
- Adds full Memo details with Markdown, copying and revision-checked status changes. Side chats and notes use the shared Markdown renderer.
  备忘详情支持完整 Markdown、复制和带版本校验的状态修改；侧聊和便条使用统一的 Markdown 渲染。
- Improves agent-list group headings and scrolling, including standalone agents on remote hosts.
  改进智能体列表分组标题与滚动，并正确显示远端主机的独立智能体。
- HTML file previews can resolve images, style sheets and scripts from their own folder, with bounded reads and the existing opaque-frame security contract.
  HTML 文件预览可读取同文件夹中的图片、样式和脚本，保留有界读取及原有不透明框架安全规则。
- Keeps service popups in service tabs, preserves request bodies and retains recent service pages. Panels preserve content and retry temporary host errors.
  服务弹窗在服务页签中打开，保留请求正文和最近服务页面；面板保留内容并重试临时主机错误。
- Clarifies delegation waiting, stop and follow-up states; improves approval cards, image rows, tool links, runtime cleanup and update progress.
  明确委托等待、停止和后续处理状态，并改进审批卡片、图片行、工具链接、运行时清理和更新进度。
- Requires the corresponding host capabilities for new actions. Backend 0.2.5 includes Job Service 0.1.3; its saved follow-up disposition is a one-way compatibility boundary for Job Service 0.1.2.
  新操作依赖对应主机能力；后端 0.2.5 提供 Job Service 0.1.3，其已保存的后续处理结束记录对 Job Service 0.1.2 构成单向兼容边界。

## 0.2.6 "Beautiful World" (2026-11-14)

- Makes upcoming input handling consistent across message sources. On capable hosts, removing or dismissing input uses an authoritative delivery receipt and refreshes pending state before retrying.
  统一「接下来」各来源的消息处理；在支持的主机上，移除或不再提示消息使用主机投递回执，并在重试前重新读取待处理状态。
- Opens large HTML files through bounded file windows, preserving readable page content without loading the entire file at once.
  大型 HTML 文件通过分段文件接口打开，避免一次读取整个文件。
- Shows stopped delegations as stopped when their recorded outcome is unknown.
  已停止的委托即使结果类型未知，也会正确显示为已停止。
- Host-dependent actions require the matching capability. Existing agents keep their runtime selections.
  依赖主机的操作需要相应能力支持；已有智能体保留运行时选择。

## 0.2.5 "Beautiful World" (2026-11-13)

- Fixes composer placeholder layout and IME composition handling.
  修复输入框占位文字的布局及输入法组合输入处理。

- Preserves backslashes in Windows file links. Approval cards use localized titles and a clearer two-row header; agent and project chips open their corresponding views.
  Windows 文件链接保留反斜杠；审批卡使用本地化标题和更清晰的两行标题区，智能体与项目标记可点击打开对应页面。

- Improves notice toast placement and tooltips, and replaces raw send-error codes with readable messages.
  改进通知浮条的位置与提示，用易懂的说明替代原始发送错误码。

- Reduces flicker in the upcoming-input area and revalidates image previews when their source changes.
  减少「接下来」区域闪烁，并在图片来源变化时重新验证预览。

- Adds right-click actions to appoint or remove a Deputy Director. Fixes Operator delegation routing, revoked access, restart notices and owner member operations.
  右键菜单可设为或取消副主管；修复 Operator 的委托路由、撤销权限、重启提示及主人成员操作。

- Project memory can be created, edited and deleted on capable hosts, with revision checks and index updates. Project badges use the sidebar's project tile appearance with readable text in each theme.
  支持的主机上可新建、编辑和删除项目记忆，保存时检查版本并更新索引；项目标记采用侧栏项目图块的样式，并适配各主题下的文字对比度。

- Adds dedicated tool views for file changes, web searches and fetched pages.
  文件改动、网页搜索和网页读取结果使用专门的工具视图。

- Compatibility: new host-dependent features require the corresponding host capability. Existing agents retain their selected runtimes. This desktop update is separate from the cutex 0.2.3 backend and Claude claude-r46 component updates.
  兼容性：新主机功能需要相应主机能力；已有智能体保留所选运行时。桌面更新与 cutex 0.2.3 后端及 Claude claude-r46 组件更新分别进行。

## 0.2.4 "Beautiful World" (2026-11-11)

- Fixes a crash when opening the tray from its handle (React error #310).
  修复从把手打开托盘时的崩溃（React 错误 #310）。

- Streaming replies cause fewer tray renders and layout measurements. Divider drags update only the affected pane; hidden service tiles pause refreshes.
  流式回复减少托盘的重复渲染和布局测量；拖动分隔线时只更新对应区域，隐藏窗口中的服务卡暂停刷新。

- Images can be previewed through windowed reads with progress. A persistent image cache has storage controls. Artifacts can be saved to this computer from any host; saved files are never removed automatically.
  图片预览支持分段读取和进度显示，持久图片缓存可在存储设置中管理。任意主机上的成果均可保存到这台电脑，保存的文件不会自动删除。

- Adds seven bundled Latin fonts, font previews in the appearance pickers, and a Chinese font pack available through one-click download and verified installation.
  新增七款随应用提供的西文字体，外观选择器可预览字体；中文字体包支持一键下载并校验安装。

- Browser and service tabs keep playing audio after switching agents, with playing indicators. Agent-held browser tabs keep timers running in the background; background page frame rate is configurable.
  浏览器和服务标签在切换智能体后继续播放声音，并显示播放标记。智能体持有的浏览器标签可在后台持续运行计时器，后台网页帧率可配置。

- Settings use clearer cards, row groups and searchable sub-pages. Sidebar keyboard navigation, desktop widget reflow beside an open Shelf, narrow approval panels, Windows file links and quota countdown layout are improved.
  设置采用更清晰的卡片、行组和可搜索子页；改进侧栏键盘导航、Shelf 打开时的桌面组件排布、窄审批面板、Windows 文件链接和额度倒计时布局。

- Memos brings bookmarks together with agent-submitted items on hosts that support owner pins. Hosts with newer capabilities can also expose background apps and Baidu Netdisk browsing and downloads. Token-based SSH connections can use a member's own SSH account.
  备忘汇集书签；支持 owner pins 的主机还可显示智能体提交的要处理事项。较新主机可提供后台应用、百度网盘浏览与下载；令牌式 SSH 连接可使用成员自己的 SSH 账户。

- Improves queued-message placement, wake countdowns and approval notices when the host supplies the corresponding information. Completes eight additional language catalogs.
  改进排队消息的位置；主机提供相应信息时，显示更准确的唤醒倒计时和审批通知。补齐另外八种语言的翻译。

- Compatibility: cutex 0.2.2 and the existing runtime and module releases remain supported. New host-dependent features appear only when the connected host supports them; this desktop release does not update backend or runtime selections.
  兼容性：继续支持 cutex 0.2.2 及现有运行时和模块发布。新主机功能仅在连接的主机支持时显示；本次桌面更新不更改后端或运行时选择。

## 0.2.3 "Beautiful World" (2026-11-09)

- Git status reads for one repository share a request; filesystem identity checks are cached and git work uses a separate worker pool. Slow repositories no longer occupy the workers used by other management requests.
  同一仓库的 Git 状态读取合并处理；文件系统身份检查使用缓存，Git 工作使用独立线程池。较慢的仓库不会再占用其他管理请求的工作线程。

- Agent pickers support searching and keyboard selection across the agents available to the current host or project.
  智能体选择器支持搜索和键盘选择，可查找当前主机或项目下可用的智能体。

- Codex file actions include undo when the selected runtime supports it.
  所选运行时支持时，Codex 文件操作中可使用撤销。

- Per-agent MCP switches control which MCP servers are enabled for that agent.
  可按智能体控制启用哪些 MCP 服务器。

- Memory instructions can be enabled or disabled per agent, and a quick chat can become a persistent agent. These actions appear only when the connected host supports them.
  可按智能体启用或停用记忆指令，也可将快速聊天转为持久智能体；仅在连接的主机支持时显示这些操作。

- Desk pet art format 2 supports scene animation and a book pile. The module includes an original example; custom art is supplied by the user.
  桌宠画面格式 2 支持场景动画和书堆。模块附带原创示例，自定义画面由用户提供。

- Desk pet keeps a pending-token balance, avoids duplicate credit after reconnecting, and consumes tokens only while visible. Book capacity and reading speed are configurable.
  桌宠保存待消耗 token 余额，重连后不重复入账，仅在可见时消耗；每本书的容量和阅读速度均可设置。

- Updates the Codex protocol to 0.167.0 and supports native runtime 0.167.0-r60. Existing agents retain their selected runtime until explicitly upgraded.
  Codex 协议更新至 0.167.0，支持原生运行时 0.167.0-r60；已有智能体保持所选运行时，直到明确升级。

## 0.2.2 "Beautiful World" (2026-11-06)

- Remote sidebars display agents progressively and show the last known list during startup synchronization. Archived agents load on demand; hosts outside the current view poll less frequently. A failed session read retains entries already loaded.
  远程侧栏逐步显示智能体，启动同步期间显示上次列表。归档智能体按需加载，当前视图外的主机降低轮询频率；单个会话读取失败时保留已加载的条目。

- Streaming Markdown aligns headings, code blocks, tables and list spacing to the device-pixel grid at fractional display scales.
  非整数显示缩放下，流式 Markdown 的标题、代码块、表格和列表间距对齐设备像素网格。

- Profile quota cards can show a fresh reading from a linked host when this host has no usable reading; an expired reset is shown as unknown.
  本机没有可用读数时，Profile 额度卡可显示关联主机的新读数；已过期的重置时间显示为未知。

- The sidebar groups online idle and offline agents separately, keeps active work visible, and lets you choose the name order. Independent agents and quick chats sit alongside project folders. System rows offer a dashed line or grey band; reordering waits until you leave the roster.
  侧栏分别收起在线空闲与离线智能体，保留正在处理的工作，并可选择名字排序方式。独立智能体和快速会话与项目文件夹并列显示。系统行可选虚线或灰底条；列表等鼠标离开后再重排。

- Type p@ or m@ to insert a profile or model reference. Choices include supported reasoning efforts; references remain explicit in sent messages.
  输入 p@ 或 m@ 可插入 Profile 或模型引用，并选择支持的思考强度；发送后的消息保留明确的引用文字。

- Rename agents without changing their identity; earlier names remain available for lookup on supported hosts.
  支持的主机允许智能体改名，身份保持不变，原名仍可用于查找。

- Browser tools share a persistent JavaScript session for inspecting pages and running steps. Browser errors include clearer diagnostics.
  浏览器工具可在持久的 JavaScript 会话中查看网页和执行步骤；浏览器错误提供更清楚的诊断。

- Waiting delegations show what they are waiting for. Message receipts, retry actions, failed-turn notices and runtime upgrade results are clearer.
  等待中的委托显示正在等待的事件；消息回执、重试操作、失败回合提示和运行时升级结果更清楚。

- Optional per-user layout memory follows your layout choices across supported hosts. Services can sleep after a chosen idle period and start again when opened through their service link.
  可选的个人布局记忆可在支持的主机间同步布局选择。服务可在指定的空闲时间后休眠，并在通过服务链接打开时重新启动。

- Compatibility: pair with cutex 0.2.1 for the new host features. The desktop detects older hosts automatically. Existing agents retain their runtime pins until you explicitly upgrade them.
  兼容性：新主机功能需要 cutex 0.2.1；桌面会自动识别旧主机。已有智能体继续使用固定的运行时，直到你明确升级。

## 0.2.1 "Beautiful World" (2026-11-03)

- Message delivery follows the host's message ledger on newer backends (cutex 0.2.1 and later): sending, queued, delivered and uncertain states come straight from the host. Older backends keep working through the previous path.
  在较新的后端（cutex 0.2.1 起）上，消息投递状态直接来自主机的消息台账：发送中、排队、已送达、结果不明都以主机为准。旧后端继续走原来的方式，照常可用。

- Shelf pages open by clearer rules, the Rail scrolls when it holds many pages, and the Rail fits more pages; the add-page button stays after the page list.
  Shelf 页面的打开位置规则更清楚；Rail 页面多时可以滚动，也能放更多页面；添加页面按钮固定在页面列表之后。

- Projects offer more colours, plus a custom colour.
  项目颜色选项更多，也可以自定义颜色。

- A session whose model is not on its profile's model list shows a warning, and new agents are checked before they are created.
  会话使用的模型不在该 Profile 的模型清单里时会显示警告；新建智能体前也会先检查模型。

- Interrupt and send on a pending message interrupts the current turn and sends that message once; pending-message actions are grouped in one menu.
  对待发消息执行打断并发送时，会打断当前回合，并且只发送一次；待发消息操作集中到同一个菜单。

- Fixes: conversation text no longer jitters at 125% and other fractional display scales; the quota and model panels no longer flash or close while the conversation scrolls; background terminals stay consistent between the chip and the Shelf; delegation rows are shown once; large pages use less memory; an agent's checkbox works across its whole selection column; flyouts no longer cover open menus.
  修正：125% 等非整数显示缩放下正文不再抖动；会话滚动时额度和模型面板不再闪烁或自动关闭；后台终端在状态标签和 Shelf 中保持一致；委托记录只显示一次；大页面占用内存更少；点击智能体选择列任意位置都能勾选；浮出面板不再盖住已打开的菜单。

- Old delivered messages no longer pile up at the bottom of a conversation; delegation status notices show their number and title.
  旧的已送达消息不再堆在对话底部；委托状态通知用编号和标题显示。

- Component setup distinguishes saved overrides from discovered paths and shows expandable diagnostics; an optional debug mode keeps bounded local diagnostics.
  组件配置区分已保存的覆盖项和自动发现的路径，并提供可展开的诊断；可选的调试模式会在本机保留有容量限制的诊断信息。

- Compatibility: the public backend is unchanged in this release. The desktop detects what each host supports and falls back automatically; this update does not install or upgrade the backend or change existing agents' pinned runtimes.
  兼容性：本次公开版不更新后端。桌面会自动识别每台主机支持的功能并自动回退；此次更新不会安装或升级后端，也不会改变已有智能体固定的运行时。


## 0.2.0 "Beautiful World" (2026-10-29)

- External-agent and project pickers support search and keyboard navigation; long menus scroll more steadily.
  可见的外部智能体和互通项目支持搜索、键盘选择，长菜单滚动更稳定。

- Fast scrolling through conversation history no longer flashes blank rows.
  快速翻阅会话历史时不再闪出空白行。

- A first insert refused by a transient capability check retries once; explicit native refusals and uncertain outcomes are not resent.
  首次插入若遇到临时能力检查失败，会自动重试一次；明确拒绝或结果不明时不会重发。

- Pending tooltips no longer cause continuous animation polling; side windows use their own animation clock.
  修正待显示提示导致动画不停轮询的问题，侧窗口使用自己的动画时钟。

- New Profile provider cards use brand icons and the names Codex and Claude; Kimi omits the Moonshot suffix.
  新建 Profile 的提供商卡片使用品牌图标，显示 Codex、Claude，Kimi 不再附带 Moonshot。

- Source-file actions open in a hover submenu with keyboard navigation.
  来源文件操作改为悬停展开的子菜单，也支持键盘操作。

- Side chat explains rejected input and runtime errors, and keeps the draft editable.
  侧聊显示具体的输入或运行时错误，失败后草稿仍可编辑，不再只显示 invalid text。

- Avatar theme cards show one portrait per card. Portraits are AI-generated and may be revised in later versions.
  头像主题卡片每张显示一幅立绘。头像为 AI 生成，未精修，后续版本随时可能更换。

**Conversation and workspace**

- Hide the sidebar and peek from its edge; title-bar capsules are clearer over wallpaper, toolbars wrap, and submenus stay inside the window.
  隐藏侧栏后可从边缘临时查看；顶栏按钮在壁纸上更清楚，工具栏会换行，子菜单不再被裁掉。

- Turn diffs open faster in a full-height Shelf page. Delegation details have a Back action, and scrolling up no longer pulls the conversation back down.
  本轮改动打开更快，使用全高工具页；委托详情增加返回入口，向上翻阅历史时不再被拉回底部。

- Pinned project pages follow the current project, and project handover actions hide when there is nothing to handle.
  固定的项目视图直接打开当前项目；没有待办事项时，项目交接操作区自动隐藏。

- Fill mode uses the available workspace, code and CJK fonts can be chosen separately, and quota gauges have individual display switches.
  填满模式可铺满工作区；代码和中文字体可单独选择；每条额度可分别控制显示。

**Portraits and experimental windows**

- The new default avatar pack includes 20 themes and 720 portraits, with different portraits assigned within a project where possible. The images are AI-generated and may be revised in later versions; the package is about 50 MB larger.
  新版默认头像包含二十套主题、七百二十张立绘，同一项目尽量分配不同头像。AI 生成，未精修，后续版本随时可能更换；安装包约增加五十兆。

- Multi-window remains experimental and off by default. Extra windows can increase CPU usage; opening three or more windows shows a one-time notice.
  多窗口仍为默认关闭的实验功能；增加窗口可能提高处理器占用，打开三个及以上窗口时会出现一次提示。

**Host capabilities and services**

- On hosts with the matching capabilities, use delegation routing approvals, remote file copies, project services, eligible service owners, Kimi accounts, DSH relay addresses and runtime variants. Older hosts keep their supported controls.
  搭配新版主机及对应能力，可使用委托路由审批、远程文件副本、项目服务、合适的服务负责人、账号管理、中转地址和运行时变体；这些入口需要后端升级至对应版本，旧主机继续显示它支持的功能。

- DSH and Kimi are labelled experimental. Existing agents keep their pinned runtimes; this desktop package does not upgrade the daemon.
  两种新增提供商均标为实验功能；已有智能体继续使用固定的运行时，桌面安装包不会升级后端。

- Automatic-retry waiting status appears only when the host advertises support.
  等待自动重试状态需要后端升级至下一版本；旧主机暂不显示。

- Service and browser pages remember zoom; image menus offer viewing, copying and saving. Remote file copies support progress, cancellation and per-copy retention.
  服务页和浏览器页会记住缩放比例；图片菜单支持查看、复制和保存；远程副本支持进度、取消和逐份保留。

**Delegations and message recovery**

- On supported hosts, review delegation approvals, pause a group, stop descendants, control continuation rounds and budgets, and close stuck agent messages with a recorded reason. Older hosts keep their supported controls.
  在支持这些能力的主机上，可以复核委托审批、批量暂停、停止后续委托、管理续轮和额度，并带理由关闭卡住的智能体消息。旧主机继续显示它支持的入口。

- Abandoned or stopped delegations leave project cards after the confirmed state arrives; pending decisions refresh when the host reconnects or the window regains focus.
  放弃或停止委托后，项目卡片会按确认后的状态更新；主机重连或窗口重新获得焦点时，会重新核对待处理事项。

- Confirmed owner delivery supersedes stale pending rows. Uncertain writes keep their original request identity across reloads instead of being resent automatically.
  确认送达的主人消息不再被旧的待处理状态盖回；结果不明确的操作在重载后保留原请求身份，不会自动重发。

**Conversation and Shelf layout**

- Short panes keep room for history: the composer is capped, upcoming messages fold to one row, and the composer toolbar wraps instead of clipping.
  矮窗格会为历史记录留出空间：输入框限制高度，接下来的消息收成一行，输入框工具栏空间不足时换行，不再被裁掉。

- Shelf splits collapse only when minimum page heights no longer fit. Dividers beside folded pages remain draggable, Shelf widths stay steady, and the gap beside the sidebar resizes it.
  工具页拆分只在放不下最小高度时收起；收起页旁的分隔条仍可拖动，工具页开合宽度更稳定，侧栏与会话之间的空隙也能调整侧栏宽度。

- Conversation scrolling stays anchored while upcoming rows shrink and panes maximise or restore. Project activity keeps a useful share of its page.
  接下来内容缩短、窗格最大化或还原时，历史滚动位置更稳定；项目动态区域也会保留足够的可用空间。

**Images, appearance and everyday tools**

- Sent and historical images reopen more reliably. Claude image input converted to a file path shows its thumbnail and an explicit path-insertion label; missing images keep a clear placeholder.
  发送后的图片和历史图片重新打开更可靠；Claude 图片转成文件路径插入时，会显示缩略图和路径插入标记，图片失效时保留明确的占位提示。

- Dark code highlighting, danger-button contrast, CJK font fallback, portraits, sender names and status-row sizing are more consistent. Runtime settings group native, Claude and DSH versions more clearly.
  深色代码高亮、危险按钮对比度、中日韩字体回退、头像、发送者名称和状态行高度更一致；运行时设置也更清楚地分组显示原生程序、Claude 和 DSH 版本。

- Open file viewers can refresh after confirmed file changes while protecting drafts and HTML form state. Artifacts offer link and file-path copying; panel guides and rules controls are easier to reach.
  打开的文件可在确认变更后自动刷新，同时保护未保存内容和 HTML 表单状态。成果支持复制链接与文件路径，面板引导和规则设置入口也更容易找到。

- Background reads share bounded host queues and 503 cooldowns while foreground actions remain responsive. SSH hosts can try ordered addresses, with forwarding disabled and host identity checked.
  后台读取共用有上限的主机队列和 503 等待，前台操作仍可及时响应。SSH 主机可按顺序尝试多个地址，禁用转发，并核对主机身份。

- Fix image submission by uploading attachments before submitting the message.
  修复图片发送失败的问题：先上传附件，再提交消息。

**Upgrade and host support**

- Cutex 0.2.0 “Beautiful World” adds workspace groups, Shelf and tray layouts, guided setup, reorganized settings and collaboration controls. Upgrade from 0.1.x without creating new agents or changing their pinned runtimes.
  本次更新把工作区、Shelf 和托盘的新布局，与入门引导、设置整理和协作改进放在一起。从旧版本升级时，无须重新创建智能体，也不会自动更换已有会话固定使用的运行时。
- Event-blob images, agent pause/resume and the Claude Code source choice require matching host and runtime capabilities. Update the desktop and each host separately.
  图片引用、智能体暂停与继续、Claude 来源选择，需要主机和运行时声明相应能力。桌面应用和各台主机需要分别更新。
- Older hosts remain usable. Supported conversations and tools stay available; pause controls and Claude source selection stay unavailable when the host does not advertise them. Existing inline images and older history-media references remain readable. An unavailable image shows a placeholder instead of failing the conversation.
  旧主机仍可连接，原有会话和工具继续按主机支持的功能使用。主机不支持时，不显示智能体暂停入口，也不能选择新的模型程序来源。旧版内嵌图片和历史图片仍可读取，暂时无法读取的图片显示占位提示，不会让整个会话打不开。

**Workspaces and Shelf**

- Each conversation remembers its own Shelf, pages, tabs, widths and folded state. Open conversations side by side, project one into a Shelf, or return to a saved workspace from the tray. Larger windows can allow a third conversation column.
  每个会话会记住自己的工具页、标签、宽度和收起状态。你可以并排打开会话，把另一个会话放进工具页，或从托盘返回原来的工作区。大屏幕可以开启第三列会话。
- Drag pages, tabs and panes to merge, split or move them. Drop previews show the result before you let go, and layout changes offer Undo. The outline or filled preview choice now applies consistently.
  拖动页面、标签和窗格，可以合并、拆分或移动。松开鼠标前会预览放置结果，改动后可以撤销。框线或填色的预览选项现在会一致地应用到放置区域。
- Conversation headers keep the agent’s status and notifications beside its role, with service links in a compact menu. Panels can be folded, maximised or shown full screen; resizing remains available beside a folded Shelf.
  会话标题把状态和通知放在角色旁，服务入口收在紧凑的菜单中。面板可以收起、最大化或全屏显示，工具页收起后仍能调整会话宽度。
- The desktop and tray have separate shortcut lists. Drag to pin, unpin or put an item on the desktop; reorder tray pins and optionally use two rows. Home widgets can be added, moved and resized.
  桌面图标和托盘固定项分开保存。拖动可以固定、取消固定，或把一项放到桌面上；托盘固定项可排序，也可开启两排。主页小组件可以添加、移动和调整大小。

**Agents, projects and collaboration**

- The roster, compact sidebar and quick switcher make agents, services, artifacts and pages easier to find. Project view collects members, activity and results. Agent and project badges have clearer editing and wider labels on supported hosts.
  花名册、窄侧栏和快速切换器，方便查找智能体、服务、成果和页面。项目视图集中显示成员、动态和结果；智能体与项目徽章的编辑入口更清楚，新主机支持更宽的标记。
- Projects can show their director and operators, director change notices, pending handovers and start records awaiting review. These controls follow the host’s capabilities and your permissions. The role names remain customisable.
  项目可以显示主管和副主管、主管变更通知、待交接事项，以及需要复核的启动记录。入口按主机功能和你的权限显示，角色称呼仍可自定义。
- Type @ in the composer to choose an agent or a file. Agent mentions appear as avatar chips, keep the exact agent identity when copied or pasted, and open that agent when clicked, including on another host.
  在输入框输入 @，可以选择智能体或文件。智能体会显示为头像标签，复制、粘贴后仍指向同一个成员；点击可以打开对应会话，也支持另一台主机上的成员。
- Pause an agent to let its current turn finish before it stops starting new turns. Later messages, delegations and reminders wait until you resume it. This is separate from pausing new delegations, which leaves running delegations alone. Requires the matching host capability.
  暂停智能体时，它会先完成当前这一轮，再停止开始新的一轮。后续消息、委托和提醒排队等待，继续后再处理。这与「暂停新委托」不同，后者不会停止正在执行的委托；智能体暂停需要新版主机。
- Character avatar themes can be mixed, while emoji and initials remain available. A one-time cleanup removes accidentally saved default emoji so those agents follow the chosen avatar style again. Director headwear includes crown and mianguan styles, with agent state still visible.
  拟人头像主题可以混用，也保留表情和首字头像。升级时会一次性清除以前误保存的默认表情，让这些智能体重新跟随所选头像风格。主管头饰新增王冠和冕旒，工作状态仍显示在头像上。

**Conversations and images**

- The composer and Next panel work together. Queue, steer and next-turn delivery are labelled more accurately, including Claude messages with images. Messages already read or cancelled leave the pending list without jumping the layout.
  输入框和「接下来」面板一起工作。排队、插入和下一轮发送的说明更准确，也能区分带图片的消息。已经读取或取消的消息会离开待处理列表，布局不会因此来回跳动。
- Large event images use authenticated blob references on supporting hosts instead of being copied repeatedly through the event stream. Lazy loading reserves the image’s space when its dimensions are known. Existing inline images remain supported.
  新版主机把大图片作为经过授权的引用传递，减少事件中反复复制图片造成的内存和存储占用。延后加载时，会尽量按已知尺寸保留图片位置；旧的内嵌图片格式继续支持。
- Enlarge images in the side pane, zoom or pan them, and copy the image itself. Editing queued messages keeps their image attachments. HTML files can be viewed as an offline page or as source.
  图片可以在侧边放大、缩放、移动，并复制图片本身。编辑排队消息时会保留图片附件；本地网页文件可以离线查看页面，也可以切换到源码。
- Turn actions, notes and bookmarks are easier to reach. Tool rows keep a steadier height as work completes. Tab and Shift+Tab in a terminal are left to the shell for completion.
  回合操作、笔记和书签更容易找到。工具执行前后的行高更稳定；终端中的制表键与反向制表键交给命令行处理，用于补全。

**Profiles and runtimes**

- New-agent setup can recommend a Profile after you choose a provider. Supported agents can fork into another Profile of the same provider after a preview of the target and prompt-cache sharing.
  新建智能体时，可以先选择提供方，再获得配置推荐。支持分叉的智能体可以选择同一提供方的另一个配置，确认前会预览目标配置和提示缓存是否共用。
- Recognise the same account on different hosts, link it manually when needed, undo a link, and choose whether linked Profiles share appearance. Quota and usage views explain their account grouping more clearly.
  可以识别不同主机上的同一个账号，必要时手动关联，并撤销关联。关联的配置可以选择是否共用外观；额度和用量页面也会更清楚地说明账号归组方式。
- Claude setup shows runtime readiness. Bundled components include Python and Claude Code; supporting hosts let you choose the bundled CLI or a detected system version. Per-model context and auto-compaction settings include more presets. Existing agents keep their pinned runtime until you explicitly upgrade them.
  引导会显示运行时是否就绪。新版 Claude 运行时随附解释器和模型程序；搭配新版主机，可以选择随附程序或主机上检测到的已安装版本。各模型的上下文和自动压缩设置增加了预设。已有智能体继续使用固定的运行时，直到你明确升级它们。

**Services, approvals and storage**

- Services have cards and a detailed list, owner-managed groups and notes, foreground/background organisation, and reversible archive. Temporary service retention and pinning are clearer on hosts that support them.
  服务页提供卡片和详细列表，支持由你管理分组、备注、前台与后台分类，以及可恢复的归档。主机支持时，也能更清楚地设置临时服务的保留时间和固定状态。
- Host owners can create scoped, expiring auto-approval rules. High-risk permissions need explicit confirmation; browser claims still require you to choose a tab. Pausing or removing a rule does not grant broader permissions.
  主机所有者可以创建有范围和有效期的自动审批规则。高风险权限仍需明确确认，浏览器授权仍要由你选择标签页。暂停或移除规则不会扩大权限。
- Settings → Storage shows host usage and retention. Cleanup previews what can be removed before asking you to confirm, with stronger confirmation for higher-risk actions. A bounded scan says when its results are partial; archived conversations remain restorable.
  在设置 → 存储中，可以查看各主机的占用和保留规则。清理前先预览可处理的数据，再由你确认；风险较高的操作需要更明确的确认。检查范围受限时会说明结果不完整，已归档会话仍可恢复。

**Settings, guidance and reliability**

- Settings are grouped by what you want to change. Rows explain which host or device they affect and when a change takes effect. Keyboard shortcuts for 29 window and pane commands can be rebound, checked for conflicts or reset; their tooltips show the effective keys.
  设置按用途重新分组，并说明改动影响哪台主机或设备、何时生效。窗口和窗格的二十九项快捷操作可以重新绑定、检查冲突和恢复默认，相关提示会显示实际按键。
- The first 0.2.0 launch offers one combined introduction for new and existing users, keeping existing settings. Guides and small contextual tips can be skipped and replayed from Settings → Help. What’s new and the full release history remain available afterwards.
  首次启动本版本时，新老用户都会看到统一的入门引导，已有设置会保留。引导和界面旁的小提示可以跳过，也可以在设置 → 帮助中重看；之后仍能查看新功能和完整更新记录。
- Onboarding, guide and shortcut copy is more consistent across languages. Traditional Chinese has separate Mainland China, Taiwan, Hong Kong and Macao choices. Interface terms and avatar styles remain your choice.
  引导、提示和快捷键文案在各语言中更加一致。繁体中文区分中国大陆、台湾、香港和澳门用词，界面术语和头像风格仍可自行选择。
- Layout saving uses smaller, changed-only writes. More pages and language tables load on demand. Save resources and Smooth first offer a clear performance choice. Short busy-host responses are retried with the host’s requested delay where safe, instead of flashing repeated errors. The app also reports its version when run from a freshly unpacked ZIP or a source install.
  布局保存减少重复写入，更多页面和语言表按需加载。你可以选择节省资源或流畅优先；主机短暂繁忙时，应用会在安全范围内按主机建议等待后重试，减少反复出现的错误提示。直接解压或源码安装也会正确显示版本。
- Chinese and other input methods can finish choosing a candidate before short fields apply their length limits. Enter confirms the candidate without also submitting a form, changing a badge or triggering a shortcut.
  中文等输入法选词时，短输入框会等选词完成后再检查长度。回车用于确认候选词，不会同时提交表单、保存徽章或触发快捷操作。

## 0.1.5 "First Take" (2026-10-20)

Two conversations side by side and the right side's pages turned into tool columns, delegations that
wait for your review approved right in the conversation, the owner's devices (three permission levels, a
notice when a new device connects as the owner, sensitive actions only on the host itself or over SSH),
host owners and connecting to someone else's host as a member, notes from agents on other hosts in Unread
messages (they can wake agents when the receiving host allows it), closing a desktop remotely, recently
finished subagents, Side chat and fork while busy for Claude agents, importing Profiles from CC Switch, a
short introduction on first use, and HTML pages over 4 MB that show after asking. Pairs with cutex 0.1.5
(several items need it; older hosts keep working without them).
两个对话可以并排打开，右侧栏的页改为并排的工具列；等你审核的委托在对话里直接批准或拒绝；主人的设备：每台设备可设为完全控制、对话和查看或只查看，有新设备以主人身份连上会提醒你，配对码等重要操作只能在主机本机或通过 SSH 进行；每台主机写明主人是谁，可以以成员身份连接别人的主机；其他主机的智能体发来的留言显示在「待读留言」里，接收方主机允许时还能唤醒智能体（默认关闭）；可以远程关闭另一台桌面；子智能体新增「最近完成」；Claude 智能体支持侧边对话和忙时分叉；可从 CC Switch 导入 Profile；首次使用有简短引导，每次更新后显示更新摘要；超过 4 MB 的成果页面可以直接显示。配合 cutex 0.1.5 使用（部分功能需要它，旧主机仍可使用）。

**Panes**

- Two conversations side by side: Ctrl/⌘-click or middle-click an agent in the sidebar, or use the
  "Open beside" button on its row, and it opens in a second conversation pane next to the one in front.
  Each pane sends, stops and shows notices for its own agent; the divider between the two can be dragged
  (double-click splits them evenly). "Open in side panel" in an agent menu and the side area's ＋ ▸ Agents
  (the host's online agents by project, the others in a submenu) open a pane beside too, also for an agent
  on another host. The layout is kept on this device.
  两个对话可以并排：在侧栏里 Ctrl/⌘ 单击、中键单击智能体，或点它那一行的「在旁边打开」，它就在当前对话旁边另开一栏；每栏的发送、停止和提示只对自己的智能体；中间的分隔条可以拖动，双击平分。智能体菜单的「在侧边打开」和侧边「＋ ▸ 智能体」也在旁边开一栏，另一台主机的智能体也可以；布局保存在本机。
- The right side's pages are now tool columns: instead of switching between pages, up to two columns stand
  side by side, each with up to three panes (what were its cards: file tree, changes, terminal, browser
  and so on). What a pane shows still follows the conversation in focus. An existing side layout is
  converted once.
  右侧栏的「页」改为工具列：不再在几页之间切换，最多两列并排显示，每列最多三个窗格（原来的卡片，如文件树、改动、终端、浏览器）；窗格内容仍跟着当前对话。原来的右侧布局会自动转换一次。

**Conversation**

- A delegation that waits for your review can be approved or denied where it shows: the recipient's queue
  row, the sender's delegation card and the side detail have Approve / Deny, the same decision as on the
  Approvals page (needs a cutex with owner approvals and a device with full control). A delegation to
  another host that waits for that host's owner says "Waiting for the owner of <host> to review" and no
  longer counts under "Needs you".
  等你审核的委托可以在对话里直接批准或拒绝：接收方的队列行、发起方的委托卡片和侧边详情里都有「批准 / 拒绝」，和审批页是同一个决定（需要完全控制的设备）；发往另一台主机、等对方主人审核的委托显示「等 <主机> 的主人审核」，不再算作「需要你」。
- Subagents: the agent's subagent status has a "Recently finished" group with its last 20 finished
  subagents (name, type, how long it ran, completed / failed / stopped); clicking one opens its thread.
  Claude subagents that ran in the background kept no transcript, so they show neither a duration nor an
  open.
  子智能体状态新增「最近完成」：列出最近 20 个已完成的子智能体（名称、类型、用时、完成 / 失败 / 已停止），点一下打开它的过程记录；在后台运行的 Claude 子智能体没有过程记录。

**Claude agents**

- Claude agents on the claude-r21 runtime get Side chat, like Codex agents, and can be forked while they
  are working; reverting still waits until the turn has ended. With an older Claude runtime Side chat stays
  unavailable and says why.
  Claude 智能体（claude-r21 运行时）支持侧边对话，忙的时候也能分叉；回退仍要等这一轮结束。旧的 Claude 运行时上侧边对话不可用，并说明原因。

**Hosts, users and devices**

- Owner devices (on a cutex that reports them): a device that connects as the owner has full control, so
  Settings → Users announces it on top (× when it is yours, Revoke when it is not) and the Users entry and
  the sidebar Settings entry get a dot. Each signed-in device shows its permission and, under Settings…, its
  projects (they follow its user's grant) and a permission that can only narrow that grant: Full control or
  As the user's grant, Chat and view, View only. A pairing code asks for the permission too; an owner code
  with full control says what it gives (single use, 5 minutes). Pairing codes, turning off approval for new
  devices and enabling or pairing linked hosts work on the host itself or over SSH; elsewhere they are locked
  and say so. Linked hosts can allow notes to wake agents here (off by default, with an hourly cap).
  主人的设备：以主人身份连接的新设备在「用户」页顶部提醒（× = 是我的设备，或吊销），导航有红点；每台已登录设备显示权限，在「设置…」里查看项目（跟随用户授权）并收窄设备权限；配对码可选权限，给主人的完全控制配对码有警示；配对码、关闭新设备审批、启用或配对互联主机只能在本机或通过 SSH 操作；互联主机可允许留言唤醒（默认关）。
- Taking a device's access away is now called Revoke (it invalidates the device's token at once); Remove
  stays for taking a host off this desktop's list.
  收回一台设备的连接权限改叫「吊销」（立即作废它的令牌）；「移除」只用于把主机从本机的主机列表里删掉。
- Settings → Hosts: the list is split into "My devices" (hosts whose owner is you) and "Devices I can
  access" (someone else's, including hosts where SSH gives you owner rights). Each host says how this
  desktop is connected (this machine, SSH: user@host, paired device) and what you are there (owner, owner
  rights, member, waiting to be assigned). Over SSH into someone else's account it says so plainly; an SSH
  host can be switched to connect as a member or as owner; adding one asks how to connect (Auto, Member,
  Owner) and says what was chosen. When this machine has no confirmed owner, "It's me" confirms you. On an
  older cutex that cannot report its owner, "This is my device" puts a host under My devices.
  设置 → 主机：分成「我的设备」和「我能访问的设备」；每台主机写明连接方式和你在那里的身份，可切换以成员 / 主人身份连接，添加时可选连接身份；本机主人未确认时可点「是我」，旧版 cutex 可手动标「这是我的设备」。
- Host ownership: the desktop reads who a host's owner is (the
  owner's name and key fingerprint, on a cutex that reports it) and can tell whether that is you. An SSH
  host can be connected as a member instead of with owner rights: the token is then issued as pending, so
  it never becomes the owner's. When adding an SSH host, the desktop picks by itself: member when the host's
  confirmed owner is someone else, owner otherwise (also on older cutex, or when the check fails). Hosts
  added before keep connecting as owner; re-pairing keeps the chosen way.
  主机归属：桌面端能读到主机的主人是谁、是不是你；SSH 主机可以「以成员身份连接」（领待分配的 token，不会直接归主人）。添加 SSH 主机时自动选择：主机已确认的主人不是你 → 成员，否则 → 主人（旧版 cutex 或检查失败时也是主人）。以前添加的主机照旧以主人身份连接，重新配对沿用原来的身份。
- Settings → Connection is reorganised around one host at a time: You · Hosts · Host · Users · Network
  proxy. Hosts is this desktop's list (my hosts and hosts I can access, add an SSH host, groups, view,
  diagnostics). Host shows the selected host's details (its owner, cutex version and system), your
  permissions there and where they come from (full control on this machine or over an SSH login, or
  granted access with a device token), this desktop's connection to it, and host links (other cutex hosts
  that can delegate to it, plus listen addresses and allowed web origins). Users shows the host's users,
  their signed-in devices, devices waiting to be assigned and the pairing code. Owner and permissions are
  told apart: signing in to someone else's account over SSH gives full control, not ownership. The old
  Users / Remote access / Peers links open the new pages.
  设置 → 连接 改为按单台主机组织：你 · 主机列表 · 主机 · 用户 · 网络代理。主机页写明主机信息（主人、版本、系统）、你的权限及来源、本地桌面应用连接和主机互联；用户页管理用户、已登录设备、待分配设备和配对码；主人和权限分开说明。
- Settings → Host → a linked host: the list of agents the other host exports stays usable with hundreds of
  them: busy ones first, in a scrolling box, and past ten a search box (name, ID, runtime) and a status
  filter with counts. Rows no longer repeat @host on every line.
  主机互联详情里「对方导出的智能体」：几百个时也能用——忙的在前、列表内滚动，超过 10 个时可按名称 / ID / 运行时搜索、按状态筛选（带数量）；每行不再重复 @主机名。
- Close a desktop remotely (on a cutex with `client-remote-close`): each desktop reports itself to the hosts
  it is connected to, and Settings → Users lists the online desktops (version, system, whose, last heartbeat,
  state). Close asks that desktop to quit after a 15-second countdown that whoever sits at it can cancel;
  only the desktop app quits, cutex, agents and services keep running. Settings → General → Allow closing
  this desktop remotely (on by default) turns it off for this desktop.
  远程关闭桌面：桌面在所连主机上报到，「用户」页列出在线的桌面；「关闭」让对方倒计时 15 秒后退出（可取消），只退出桌面应用，cutex、智能体和服务不受影响；「通用」里可关闭「允许远程关闭这个桌面」。

**Getting started**

- Getting started: a short introduction opens once on first use. It sets the language and the look (theme,
  palettes, size), explains that an agent is one session,
  as in Claude Code or Codex, with a few things Cutex adds around it, what a project and its director are,
  offers to add the first Profile when the host has none, and lets you pick how the app names agents
  (in the Chinese UI three wordings, including English "agent"; everywhere a Maid easter egg). After each update
  the new version's summary shows once. Settings → About turns that off and replays either.
  首次使用时弹出简短引导：智能体就是一个会话（和 Claude Code、Codex 里的会话一样，Cutex 在外面加了一些小东西）、项目和主管、没有 Profile 时引导添加、选择称呼（智能体 / 代理 / agent，另有 Maid 彩蛋）；每次更新后显示一次新版本摘要，可在「关于」里关闭或重新查看。

**Profiles**

- Profiles: "Import from CC Switch" lists the Claude Code and Codex providers set up in CC Switch on the
  host, grouped by app, with the current one and any provider already imported marked. Pick the ones you
  want and import them in one go; cutex copies their API keys into new profiles and only reads CC Switch.
  Providers without a key or with an OAuth login cannot be picked, and the reason is shown. Needs a cutex
  with profile-import-cc-switch.
  设置 → Profile 新增「从 CC Switch 导入」：按 Claude Code / Codex 列出主机上 CC Switch 配置的供应商，勾选后一次导入为 Profile；API key 由 cutex 复制，CC Switch 只读不改。

**Artifacts**

- Artifacts: an HTML page over 4 MB (often one with embedded audio or video) is no longer shown only as
  source. The view says how large it is and offers "Show page"; the page is then read from the host in
  4 MB windows and shown as usual, up to 256 MB (larger ones still show the source). The source stays
  visible below the prompt until you choose.
  超过 4 MB 的成果页面（常见于内嵌音频或视频）不再只显示源代码：会提示页面大小，点「显示页面」即分段读取并显示（上限 256 MB）。

**Settings**

- Settings → Conversation: rows regrouped by what they affect. Messages lists the message kinds first
  (reasoning, agent messages, images, turn summary), then the toggles; "Show notes in the timeline"
  joins it instead of a card of its own. "Fold long messages" is one three-way choice (Off, My messages
  only, Older replies too) and the threshold greys out when folding is off. Side chat is two cards,
  Side chat (which main history it sees) and Save as note (the turn the note belongs to, the prompt,
  now folded behind "Edit prompt…"), each saying when agents feel it; the side-chat model field is
  gone. Wording is tidied throughout ("title bar", "turn").
  「对话」设置页重新分组：「消息显示」先列消息类型再列开关并收入批注开关，「折叠长消息」合为三档，侧边对话拆为「侧边对话」和「记为批注」两张卡片，去掉侧边对话模型。
- Settings → Notifications → Event levels: one card grouped by what an event means for you (Waiting
  for you, Your work, Owner notifications, Other activity, Problems), each group opened by a dark band
  with one line on what it holds; every event has a plain title and a one-line description, and a
  four-level switch whose choice is highlighted, instead of a dropdown under module headings. The
  preset sits in the card's title row.
  「事件分级」按事件对你的意义分组（待你处理、你发起的任务、主人通知、其他活动、异常），每个事件有名称和一句说明，用四段选择代替下拉框。
- Settings: Queue order ("Queued messages may pass delegations", the host's rule) moves from Input area
  to Collaboration, next to Message delivery; Input area's "Up next" card keeps a link to it, so Input
  area holds this device's settings only.
  「排队顺序」从「输入区」挪到「协作」，放在「消息投递」旁边；「接下来」面板里留一行链接，「输入区」整页只剩本地设置。
- Settings: switching pages or the host keeps the current page on screen until the new one has
  loaded (at most 0.8 s), then shows it at once instead of card by card. A "Mixed settings" page with
  host cards also names (and lets you switch) the host those cards show, next to its tag.
  切换设置页或主机时，旧页面停留到新页面加载好（最多 0.8 秒）再一次换上；混合设置页旁边显示并可切换主机部分所用的主机。
- Settings: one rule for scope tags. A page is in one place (its tag says where; no card repeats it),
  or it is "Mixed settings" as soon as one card lives elsewhere, and then every card says where it
  lives (the "Mixed: <place>" tag goes). A page tag says "Doesn't affect agents" or nothing; cards say
  how they affect agents. Mixed pages have no part headings (Browser too). Every host tag can switch
  the host for all of Settings, and the card you switched from stays where it was on screen.
  设置页标签只有一条规则：单一位置就标那里；有一张卡片在别处就是「混合设置」，每张卡片都标位置；所有主机标签都能切换主机，切换后那张卡片留在原位。
- Settings: one set of scope tags. Where: Local desktop app, cutex backend · HOST, Codex runtime ·
  HOST (was "Codex settings"); a page with one card stored elsewhere says "Mixed: <place>", a page
  whose cards are each tagged says "Mixed settings". Agents: a page says "Doesn't affect agents" only
  when none of it does; a card that does says "Agents · from next start" (new and restarted agents),
  "Agents · takes effect now" or "Access". The MCP tool tag says whose settings the card holds plus
  the tool's own line. All locales get the tags (the partial ones had English).
  设置页标签统一：位置（本地桌面应用 / cutex 后端 / Codex 运行时、混合三档）、智能体（页头只标「不影响智能体」，卡片标何时生效）、访问权限、MCP工具。
- Settings: a card's tags (where it is stored, whether agents feel it) sit on their own line under
  its description, like the page header; the title line keeps only the title and the "changed only"
  switch. New tag "MCP tool" on cards about a tool agents call (Owner notifications: owner_notify);
  clicking it names the tool.
  卡片的标签移到说明下面单独一行；新增「MCP工具」标签，点开显示工具名（主人通知：owner_notify）。
- Settings: option lists no longer mark one choice "(default)" (owner notifications' audience,
  cross-project access, hidden browser targets, side component homes); a changed row shows its
  modified mark and Restore default instead, like every other row. Owner notifications says it is the
  agents' MCP tool owner_notify and is tagged as affecting newly started agents (who gets the tool).
  选项里不再写「（默认）」，改过的行照常显示改过标记和恢复默认；「主人通知」注明是智能体调用的 MCP 工具 owner_notify，并标「新启动的智能体」。
- Settings: settings that stay on this device are tagged "Local desktop app" (was "This device"),
  next to "cutex backend · HOST" for the host's. A page with both kinds, such as Notifications, has
  no "This device + host" tag in its header any more; its cards carry their own tags. Notifications:
  the page hint says what it sets, and the event table is called Event levels.
  只存在本机的设置改标「本地桌面应用」；混合页面顶部不再显示「本设备 + 主机」；「通知」页的事件表改名「事件分级」。
- Settings → Notifications: like the other pages, no part headings; each card carries its own tag
  (Local on Alert switches, "cutex backend · HOST" with the host picker on the host's cards). Alert
  switches (permission, its switches and the tests) come first, then
  the host's rules: Notification methods (how each level reaches you), owner notifications, and
  Notification levels (which level each event gets) last, all rows shown; each says what it adjusts. Agent messages read as what
  the agent said ("Agent says “Inform”") instead of looking like a level. The empty Outbound column,
  the second "changed only" switch, the Changed tags and the Delivery row that only pointed up are
  gone; an unavailable alert window says so instead of showing a greyed switch. Per-project
  notifications and per-agent mute / force are hidden until they get their own pages, and the default
  bell level for new agents (off / on / important) is gone from the page; what is stored still applies.
  「通知」页去掉「这台设备」「主机的通知规则」两个大标题，每张卡片自己标位置；先放「提醒开关」，再放主机规则：通知方式、主人通知，最后是通知等级；按项目通知、单个智能体和「新智能体的提醒」暂时不在页面上。

**Modules**

- Module contract 1.17: `pane.kind` and `services.panes.open` (docs/desktop-modules.md §24); the side agent
  card of 1.16 is a conversation pane now. 模块契约 1.17：新增窗格种类插槽和打开窗格的服务（`pane.kind`、`services.panes.open`）；1.16 的侧边智能体卡片现在是对话窗格。

**Fixes**

- An agent's messages to you and stopped commands now work when the agent lives on another host than the
  one the window shows (for example a laptop's desktop showing a server's agent): the card with Got it /
  Reply or "Grant once" / "Don't grant" is drawn, View and the "Needs you" row jump to it, and the decision
  goes to the agent's host. Before, the card was missing ("this message is not in the loaded history") and
  its buttons would have asked the wrong host.
  在一台电脑上看另一台主机的智能体时，它的消息卡片和被拦下命令的「批准一次 / 不批准」现在会正常显示，决定也会发到智能体所在的主机；之前卡片不显示（提示「不在已加载的历史里」）。
- Unread messages: on a cutex with admission order, notes another agent left (they do not start a turn)
  show in the recipient's Unread messages again. A note from an agent on another host shows as
  name@host with an "another host" tag; paths and ids in it refer to that host.
  「待读留言」：在支持排队顺序的 cutex 上，其他智能体留下的留言（不会开始新的一轮）重新显示在接收方的「待读留言」里；另一台主机的智能体发来的留言显示为「名称@主机」并标「另一台主机」，留言里的路径和 id 指那台主机。
## 0.1.4 "First Take" (2026-10-19)

Agents that wait for you are easy to answer (a status row above the input, approval cards in the
conversation), Claude agents get Claude Code's own permission modes, skills, settings and subagent
transcripts, agent browser tabs work in the background, plus a Network proxy page, signed module
packs, theme palettes and Settings reorganised to follow the window. Pairs with cutex 0.1.4 (several
items need it; older hosts keep working without them).
等你回复的消息和审批直接出现在对话里；Claude 智能体支持 Claude Code 的权限模式、技能、设置和子智能体过程；智能体的浏览器标签可在后台操作；新增网络代理设置、签名模块包和主题配色；设置页按窗口布局重新整理。配合 cutex 0.1.4 使用（部分功能需要它，旧主机仍可使用）。

**Conversation**

- Messages waiting for you: when the open agent has messages waiting for you (it asked for a reply,
  wants you to see something, or a command is stopped for approval), the status row above the input
  starts with "Awaits your reply" / "Needs you", the message's first line and its age. Clicking it
  scrolls to the message card, loading older history when the card is further back, and focuses its
  Reply; "Reply" on the row opens the card's reply box right there; with several, "+N" lists them. The
  open agent's "Awaits … reply" status in the sidebar jumps to the message as well. Sending an ordinary
  message to the agent still does not answer the request.
  有等你回复的消息时，输入框上方的状态行显示「等你回复」、消息第一行和时间，点一下跳到那张卡片（需要时加载更早的历史），也可以直接点「回复」；侧栏里的「等…回复」状态同样可以跳转。
- Side agent view: an agent opened in the side area shows its messages to you (owner-notify cards)
  with Got it / Reply, like the main area; before, an agent showing "Awaits your reply" had nothing to
  answer there. Scrolling up while older history loads stays on the turn you were reading instead of
  jumping to the thread's first turns.
  侧边打开的智能体也会显示发给你的消息卡片（可「知道了」/「回复」）；向上翻加载更早历史时停在正在看的位置。
- Conversation search: a Search button at the conversation's top-left corner (or Ctrl+F / ⌘F) searches
  the open agent's messages and replies and jumps to the turn of a hit, paging older history in when
  needed. Works for Claude agents and Codex agents on native 0.160+ (cutex `thread-search-occurrences`);
  the button is hidden on older cutex. 对话内搜索：点对话左上角的「搜索」或按 Ctrl+F / ⌘F，跳到命中的回合。
- Interrupted turns: a turn that was stopped or cut off by a runtime restart says "Interrupted" under
  its last row, live and after a reload; before, a reply cut off mid-sentence ended with nothing under
  it. Restarting the runtime while an agent works no longer leaves the turn and its tool call spinning
  forever (the turn reads "Stopped", the tool call "Interrupted"), also with older Claude runtimes that
  never report the cut-off turn: a turn still showing as running is settled when the agent's next turn
  starts, when its runtime goes offline or is replaced, and when its history is read back.
  被打断的回合末尾显示「已中断」；运行中重启运行时后，回合和工具调用不再一直转圈。
- Start runtime no longer looks like nothing happened. While cutex starts the runtime, the agent menu
  shows "Starting runtime…" (not clickable twice), the title bar's ⏻ spins and the conversation says
  it is starting (after 30 s, that it is still starting and where to look). A failed start, also an
  answer that is not online, stays on the conversation as "Starting the runtime failed: …" besides the
  dialog; the conversation's own Start link no longer swallows errors. 启动运行时有进度和失败原因，不再“没反应”。
- Composer model and effort: the effort menu offers only the levels the current model advertises; when
  it has none, or the model list does not name the current model, the menu says so instead of offering
  guessed levels the runtime then rejects. For an offline agent the model, effort and permission chips
  show "—" instead of a loading "…", and the menus say the agent must be running to read or change
  them. A refused change, or a change to an offline agent, shows as a notice ("The setting was not
  applied: …") instead of a "Failed to load from host" box over the conversation.
  推理强度菜单只列当前模型支持的档位；离线智能体的模型和推理强度显示「—」并说明需要先启动运行时；设置未生效时显示提示，不再弹错误框。

**Claude agents and Profiles**

- Claude permission modes: New agent, quick chat and a Claude agent's composer show Claude Code's own
  permission modes (Ask first / Accept edits / Plan / Auto / Full access) instead of the Codex presets.
  A new agent starts in the chosen mode (default Full access as before); in the composer the mode can
  change during a running turn, with a note on which tools the agent's write / command switches allow (a
  mode never enables a disabled tool). The same menu lists the workspace's persistent "always allow"
  rules (add / remove), approval cards offer "Always allow in this project" with the rule shown, and a
  Claude plan card offers Claude's choices: implement with edits auto-accepted, implement with manual
  approvals, keep full access / auto, or keep planning with feedback. A Claude quick chat no longer
  sends Codex-only permission fields, which cutex refused (`unsupported_launch_option`). Needs cutex
  `claude-launch-permission-mode` / `claude-permission-rules`; older hosts keep the previous UI.
  Claude 智能体在新建、快速对话和输入框里都可以选择 Claude Code 的权限模式（运行中也能改），并管理本项目的「始终允许」规则；计划卡片提供 Claude 的执行选项。
- Claude Code's own settings (cutex `claude-code-sources`): Profile → Behaviour gains "Read the
  project's Claude Code settings" (CLAUDE.md and the workspace's `.claude/` rules, subagents, commands,
  skills, hooks, permissions; project hooks do not run while "Allow commands" is off), "Read the
  account's user settings" (the Claude account's folder, not `~/.claude`) and "claude.ai connectors"
  (off by default); all apply at each agent's next start. A Claude agent's permission menu lists the
  settings sources and MCP servers it actually has, and says when a restart is needed.
  Claude Profile 可读取 Claude Code 项目和账号设置，权限菜单显示智能体实际使用的设置来源和 MCP 服务器。
- Claude agents (cutex `claude-session-skills`, `claude-rewind-files`; Claude runtime with `fastMode` /
  `modelObservation`): the skill picker (`/`, Reference skill) lists the skills the agent actually loads
  (project `.agents/skills` / `.claude/skills`, the account's `cutex-skills`, the host's
  `~/.cutex/claude-skills`) and sends them as skill inputs; replies get "Revert to here, with files",
  which also restores files from Claude Code's checkpoints; the Fast toggle works on Opus 4.8 / Opus 5
  models; the model chip shows the model that actually answered (e.g. `opus` → `opus-5-5`).
  Claude 智能体：技能选择器、回退时同时恢复文件、Fast 模式、实际响应模型徽标。
- Import from ~/.claude/skills… (cutex `claude-skills-import`, owner), in a Claude agent's skills flyout
  and in a Claude Profile's Behaviour section (Shared skills): lists the skills of a folder on the
  agent's host (default that host user's `~/.claude/skills`; remote hosts work the same), shows which
  already exist and which cannot be imported (symlinks out of the folder, too large), and copies the
  chosen ones into the host's shared `~/.cutex/claude-skills` (a skill of the same name is skipped
  unless you choose to replace it). 从主机的 Claude 技能目录导入技能到共享目录（同名已存在时跳过，可选覆盖）。
- Claude subagents can be opened: the Spawned card of an Agent / Task call and the Subagents rows open
  the subagent's transcript (its messages, thinking and tool calls) as a read-only right-side card,
  live while it runs and still there after a restart (cutex `claude-subagent-transcripts`; an older
  cutex re-reads every 5 s). Needs a Claude runtime with `subagentTranscripts`; older ones keep
  status-only rows. Claude 智能体的子智能体可以打开查看过程（只读的右侧卡片，运行中实时更新，重启后仍在）。
- Claude Profile models: the model list no longer shows Context and Auto-compact columns of bare "—".
  Claude Code decides auto-compaction itself, so there is no Auto-compact column; the Context column
  appears with a cutex that reports the Claude runtime's nominal context windows (1M / 200K; aliases
  show "varies", since an alias resolves per account). The header names the source ("Claude runtime
  reference list · date") and says that only display names can be changed. The Effort row offers only
  the levels the selected model has (none for e.g. Haiku 4.5, with a note) and labels the unset choice
  "Model default". Claude Profile 的模型列表不再显示整列「—」，推理强度只列所选模型支持的档位。

**Approvals and permissions**

- Owner approvals show up where the agent asked: when an agent's cutex tool call needs your approval (a
  managed or persistent service, an agent on an approval-gated Profile, a workflow plan, …), its
  conversation shows the decision card in the dock above the input, with the same facts, warning, note
  and Deny / Approve as the Approvals page plus a link there, and the tool call gets a line: waiting for
  your approval → you approved / you denied. The alert for a new approval opens the agent instead of the
  Approvals page. With an older cutex whose service approvals never reached the live stream, the desktop
  reads the approval from the tool result and alerts anyway. "Persistent service" and "Static folder" (a
  static service folder outside the agent's workspace) approvals get their own labels, facts and approve
  buttons that name the grant. 智能体的工具调用需要你批准时，对话里直接出现审批卡片，工具调用下标出状态。
- With a cutex that holds the agent's call for your decision (`approval-wait`), the approval card shows
  a countdown ("Waiting for your decision · 1:42 left") and comes first: approve before it runs out and
  the agent's call simply goes on, with no retry and no message. When the hold runs out (or the agent's
  turn ended) the card leaves the conversation; the request stays on Approvals, which shows the same
  countdown. 审批卡片显示倒计时：在倒计时内批准，智能体的这次调用直接继续；超时后请求留在审批页。
- With a cutex that records who decided (`approval-decided-by`), Approve / Deny on the Approvals page
  and in the conversation send where (page or conversation card) and how (mouse, touch or keyboard) the
  decision was made, plus this desktop's version and computer name; every decision made here also
  leaves one line in the local error log, so an unexpected decision can be traced to the desktop and
  button that made it. 审批决定会记录在哪台电脑、哪个界面、用什么方式做出，便于追查意外的拒绝或批准。
- Network access and extra writable folders of a running agent can be changed from the composer's
  permission menu (workspace-write / "Auto" agents): a network switch and the folder list with "Add
  folder…" (picked on the agent's host). The change applies from the agent's next turn and is kept when
  it goes offline / online, relaunches or the host restarts. Picking a folder that contains the host's
  `~/.cutex` (for example your home folder) asks first ("This makes ~/.cutex (including Profiles and
  tokens) writable for this agent", Cancel / Add anyway), here, in New agent → Advanced and in the
  new-thread defaults; such a folder already in the list carries a small warning mark. Needs cutex
  `session-sandbox-extras`; on older hosts, Claude agents and full-access / read-only agents the menu
  shows only the current values. 运行中的智能体可以在权限菜单里开关联网、增删额外可写目录，下一轮生效并一直保留；添加包含主机 ~/.cutex 的目录前会先提示。

**Network proxy**

- Network proxy (cutex `proxy-modes`): a new page, Settings → Network proxy, split into This device and
  Host, sets this desktop's update proxy and the cutex proxy of the host picked in Settings side by
  side; they are two separate settings, never synced. Update proxy (this desktop): Follow system
  (default; Windows / macOS system proxy incl. PAC, Linux desktop settings) / No proxy / Manual URL
  (http, https, socks5; a Basic `user:password@` login is kept with safeStorage and never shown again).
  It applies only to the updater and the programs a source update runs (git / pnpm get the proxy
  without credentials), never to calls from the desktop to cutex. Host proxy (cutex): Follow system
  (shows what the host detected: environment or Windows settings; no PAC, enter it manually) / No proxy
  / Manual with a bypass list; 127.0.0.1 / localhost / ::1 are always direct; a paired device sees it
  read-only. Switching from Manual to another mode and back shows the last address again (with its
  saved login), also after the page was closed in between. Older cutex: the host card says cutex needs
  an upgrade. 新增「网络代理」设置页：本机更新代理与主机代理并排设置，互不同步；从「手动」切走再切回时之前的地址还在。
- Profile proxy (cutex `profile-proxy`): the Profile editor has a Proxy card (Inherit host / No proxy /
  Manual) with what is in effect; it saves on its own and is hidden on older hosts. The Profile overview
  card has a Proxy line with the mode, the address (password hidden) and what is in effect; clicking it
  scrolls to the proxy section. Profile 可单独设置代理；概览卡片新增「代理」一行，显示模式、地址和当前生效情况。
- Requests to cutex (the local host, SSH tunnels) never go through a proxy: the desktop adds
  127.0.0.1 / localhost / ::1 to NO_PROXY at start. An answer that looks like a proxy's (407 / 502 / 504
  without cutex's error shape, or proxy headers) says "a proxy may be in the way", and "management API
  unreachable" names the reason (e.g. ECONNREFUSED). 发往主机的请求不走代理；像是代理返回的错误会提示可能有代理挡在中间。

**In-app browser**

- Tabs an agent opens run in the background, so several agents can click, type and take screenshots in
  their own tabs at the same time while the app is minimized, hidden or showing something else. The
  tab's card shows a live thumbnail and a Bring to front button; bring it to the front to watch or take
  over, and send it back with the background button. Switching waits for the agent's current action to
  finish and reloads the same page. Tabs you opened yourself and shared with an agent still need to be
  visible for the agent to click or type. 智能体自己打开的标签页可在后台操作，多个智能体可同时使用浏览器，卡片上有实时缩略图和「切到前台」按钮。
- An agent's `browser_act` scroll no longer reports "outcome unknown" when the page did scroll: the
  desktop waits briefly for the receipt and for the scroll to settle, and a same-page URL change during
  the scroll no longer loses the result. With a cutex that supports it, the result also says how far
  the page moved and whether it reached the end. 浏览器滚动实际已执行时不再误报「结果未知」，并可返回滚动距离和是否已到底。

**Profiles**

- Profile looks follow the host: with a cutex that stores them (`profile-avatar`), a Profile's picture,
  opening portrait, opening greeting and avatar themes are saved on the host, so every computer that
  connects to it shows the same (before, a picture set on one computer was missing on the others), and
  the Picture and opening card no longer says Local. The first time this desktop sees such a host,
  pictures and openings it kept for that host's Profiles are uploaded where the host has none yet and
  then removed from this computer; with an older cutex everything stays on this computer.
  Profile 头像、开场图、开场白和头像主题保存在主机上，每台连接这台主机的电脑看到的都一样；本机已有的设置会在第一次连接时自动上传。
- Avatar themes are a row of toggles, one per theme with a few of its emoji: tick several and an agent
  without its own avatar gets its default emoji from all of them, the same on every computer (at least
  one stays ticked; All ticks every theme; Restore default goes back to the model family's themes).
  Emoji avatars show more of the Profile colour (55 % instead of 30 %), so it is recognisable in the
  dark theme too. 头像主题改为多选按钮；表情头像的底色更接近 Profile 颜色。

**Sidebar**

- An online idle agent folds into "N idle" only after 30 minutes without conversation activity; one
  that just finished a turn stays a full row and moves into the fold by itself later. The Director,
  pinned agents, agents that want you, the open agent and fresh agents follow the same rules as before.
  The activity time behind this, the ordering by recency and the "5m" labels come from real
  conversation activity only (turns, messages, tool calls, file changes): a runtime start, stop,
  restart or reconnect, and renaming or changing an agent's Profile or settings, no longer make it look
  recently active. 侧栏只把空闲满 30 分钟的在线智能体收进「N 个空闲」；活动时间只算真实对话，运行时重启或重连不再刷新它。

**Settings**

- Settings pages follow the window from left to right: Left sidebar, Conversation, Input area, Status
  and Right side & margins. Conversation keeps the header and how messages show, with long
  conversations and long messages in one card. Input area has sending, the "Up next" panel, what sits
  right above the input (the "Needs you" strip) and the bottom bar below it, each saying where it is on
  screen, plus Queue order: "Queued messages may pass delegations" is the host's setting, so it has its
  own card with a host picker. Status holds where each status item shows (status row or capsule) and
  the capsule card, and other modules can add their own cards there. Conversation sides is now Right
  side & margins and also holds what happens when an agent publishes an artifact and the bookmark
  ribbon; Where components open lists only the ones you changed until Show all.
  设置页按窗口从左到右排列：左侧栏、对话、输入区、状态、右侧栏与留白；主机的排队设置单独成卡「排队顺序」，成果和书签条设置在「右侧栏与留白」。
- Settings → Sidebar & header is now Left sidebar, in four cards: Projects (with Reset order as a
  button), Agent rows, Style and Hover preview. Each row has a short description and the choices
  explain themselves on hover; the hover delay is disabled while hover preview is off. Project
  separation and Project header tint are now one setting, Project color (Icon only, Line under the
  icon, Left rail, Tinted block, Header band); a header band with the tint off becomes Line under the
  icon, which looked the same. 「侧栏与顶栏」改为「左侧栏」，分成四张卡；「项目分隔」和「项目标题着色」合并为「项目颜色」。
- Adjust in main window: the left sidebar's settings open in a small panel right beside the sidebar,
  so each change shows where it happens; Settings → Input area opens its panel right above the input
  (the status row stays visible), and Settings → Right side & margins opens one beside the right column
  (opening the column if it was closed). Open the left sidebar panel from its settings page (or that
  page's search result), or with Adjust left sidebar… in a project or section header's right-click
  menu and on the sidebar's empty area. The panels have the same rows, modified marks, Restore default
  and filter as the settings page, hold this device's settings only, close with ×, Esc or their entry
  again and stay open while you use the window.
  在主界面调整：左侧栏、输入区和右侧栏的设置可以在主界面旁的小面板里改，改了马上看得到。
- Settings page headers: every page says what it is for in one line, then shows scope tags: where the
  settings live ("This computer", "cutex backend · HOST", "Codex settings · X", or "This device + host"
  on a page with two parts) and, on reviewed pages, whether agents feel them ("Doesn't affect agents",
  "Newly started agents", "Running agents · now", "Affects access"). Click a tag for a short
  explanation; with several hosts the host half of "cutex backend · HOST" opens the host list. A
  section or card whose scope differs from its page shows its own tag, and the page's tag says that
  such a card is the exception. The header is the same height on every page, with or without an Adjust
  in main window button. General is split into Language (with Date format and Number format shown as
  planned, not working yet), Terminology (formerly Terms: one row per role for the current language
  only, labelled in two languages) and Window; the close-window hint only appears when there is no tray.
  设置页页头统一为一句说明加范围标签（存在哪里、是否影响智能体，点开有解释），各页高度一致；通用页拆成语言、术语、窗口三块。
- Settings show what you changed: a modified setting gets a small blue diamond on the card's left edge,
  and "Reset to default" appears after its label when you hover or tab into the row. The reset column
  on the right is gone, so every card has the same narrow margin on both sides. A card with changed
  settings offers "Only what you changed (n)" to hide the rest. The rows of Left sidebar show the same
  marks. 改过的设置在卡片左边框上显示小菱形，悬停时出现「恢复默认」；卡片可只看改过的设置。
- Settings previews share one "Live preview" band at the bottom of the card. Terminology shows pieces of
  the real UI (new agent entry, online count, director badge, subagents, parent agent, waiting for the
  owner) instead of a grey sentence; hovering or focusing a row turns its word blue in the preview, and
  the band's "Mark terms" switch marks them all. The font preview on Appearance uses the same band.
  设置页的预览统一成卡片底部的「实时预览」栏；术语预览改成界面片段，可一键标出全部术语。
- Input area hints are shorter: Sending says only what Enter does while an agent works (queue it until
  the turn ends, or steer it in before the next tool call), with a link to Keyboard shortcuts for the
  other keys; the "Up next" panel's Opening hints are one line for either choice, so the rows below no
  longer jump; switches say what they turn on instead of listing what on and off do.
  输入区的说明更短：「发送方式」只写智能体工作时按回车会怎样，「展开方式」的说明缩成一行，开关直接说明打开后的效果。
- Settings fixes: the bookmarks card ("show a ribbon beside bookmarked turns") was registered but never
  shown; now it is. Peers shows its page hint. Hooks that are untrusted or modified show their switch
  off ("Runs once trusted"), since they do not run. The right-pane option reads "Collapse right pane"
  in Chinese, and the rollback hint says the old release is kept on the host, not on this computer.
  设置页修复：书签设置终于能看到，未信任的钩子显示为关闭，并修正几处文案。

**Appearance**

- Theme palettes: Appearance has a palette for the light theme (Plain, Rice Paper, Mist) and one for
  the dark theme (Graphite, Smoke, Dusk, Tea, Sandalwood, Ink), picked from colour swatches. Rice Paper
  is a warm off-white; Smoke, Dusk and Tea are charcoals from a touch to fully warm, Sandalwood leans
  red-brown and Ink is true black. Both rows are always shown, and following the system switches
  between your two picks. The defaults are today's look.
  主题配色：浅色可选素白、宣纸、晨雾，深色可选石墨、烟灰、暮色、茶色、檀木、浓墨；跟随系统时自动切换。
- The window opens in your theme's colour: with a palette such as Rice Paper or Dusk (or a forced light
  or dark theme) it no longer flashes white or grey before the app draws, and the Windows caption
  buttons follow palette changes too. Launcher art is marked Legacy; it will be redone.
  窗口启动时直接用当前主题和配色的底色，不再先闪一下；Windows 标题栏按钮也跟随配色。启动页立绘标为旧版。
- Fonts: the font pickers are fields you can type into; the list opens on focus, filters as you type,
  and a font name that is not listed can be used as typed (replacing the "Custom…" entry). The Fonts
  card reads as three parts, Interface, Conversation and Code, each listing its CJK font first, then the
  non-CJK font (and size), followed by its own live preview; Code gets its own CJK font row, which only
  offers "Same as interface" for now. Appearance is regrouped into Colors, Fonts, Layout (now with
  Zoom) and Icons & avatars, with plainer descriptions.
  字体改成可输入、可筛选的下拉框；字体卡分成界面、对话、代码三段，各有实时预览；外观分区重排为颜色、字体、布局、图标与头像。
- Dragging the Zoom slider no longer rescales the window under your pointer; the zoom applies when you
  let go. Conversation width is one row: Fixed (with its slider) or Full width.
  拖动界面缩放时松手才生效；对话区宽度合成一行（固定宽度或全宽）。

**Language and terminology**

- Default role words follow one case rule: "director" is lower case mid-sentence like "agent" and
  "owner" (sentence starts and labels still capitalise it). The same for the French, Spanish,
  Portuguese, Italian and Russian defaults; German keeps its capitalised nouns. A word you set yourself
  is unchanged. The English default "sub-agent" is now "subagent" (a custom agent word still gets
  "sub-" in front), and the parent agent default is translated in Russian, French, Spanish, Portuguese,
  Italian, German and Japanese instead of showing the English words.
  默认角色词统一大小写；英文去掉子智能体一词中的连字符；7 种语言补上父智能体的译名。
- Chinese UI wording: steering has one name everywhere (the word for "cut in" rather than "insert"),
  and its hints say when the message arrives: before the next tool call, without interrupting;
  interrupt and steer is now interrupt and send. Side chat has a plainer name ("side conversation"),
  and the conversation it branches from is consistently the main conversation, also in annotations.
  The status row and the bottom bar get their own names instead of sharing one.
  中文界面把「插入」统一为「插话」，「打断并插入」改为「打断并发送」；「侧聊」改名「侧边对话」，「主聊天」统一为「主对话」；状态行和底栏各有自己的名字。

**Modules**

- Settings → Modules can download newer versions of first-party modules as signed module packs, without
  a new app release. The app checks the module index when you open the page (or click Check for
  updates) and downloads only when you choose Download / Update; nothing is downloaded automatically. A
  pack is accepted only when its index is signed with the Cutex release key and every file matches its
  signed hash; it is stored per version, checked again at every start, and replaces the built-in copy
  only while it is newer and compatible with this app. If a pack cannot be loaded, the built-in copy is
  used and the reason is shown; an older version is installed only after you confirm the downgrade. In
  this release every module stays built in; Claude Science is the first module also published as a
  pack. 「模块」设置页可以单独下载第一方模块的新版本（发布密钥签名的模块包），只在你点「下载」或「更新」时下载；加载失败时自动退回内置版本。

**Updates**

- Settings → About gets "Changelog" next to Known issues, with this desktop's own release history, shipped
  with the app (works offline), in your language where an entry has both; the installed version opens
  first and versions newer than the last one you looked at are marked New. The GitHub copies of the
  changelog and the known issues are a secondary "View on GitHub" link. About, Updates & diagnostics
  and Host backend updates lead with the current version, where it stands and the one action that
  fits; hashes, sequences, sources and channels moved under "Details". The two Project cards are merged
  into one on About. Host backend updates shows what the installed cutex release brought when this
  desktop saw its notes while it was on offer. 「关于」新增「更新记录」；三个版本页先显示当前版本和状态，技术细节收进「详细信息」。
- Self-update (source installs): an update whose pull was cut short, for example because the disk
  filled up while git was writing the new files, no longer leaves every later update refused with
  "source checkout has uncommitted changes". The next update recognises the half-written pull, discards
  exactly those files, notes it in update.log and pulls again; any other edit in the checkout is still
  refused and left alone. A pull that fails because git could not write files says to check the free
  disk space. 自更新拉取中途失败（如磁盘满）后，下次更新会丢弃半写入的文件并重试，其他本地改动仍会拒绝更新。

**Fixes**

- New agent / quick launch: an error or notice at the top of the composer (e.g. a create error
  `unsupported_profile: …`) no longer runs under the provider portraits or title; the art shrinks above
  it. 新建智能体页的错误提示不再和立绘、标题重叠。
- Usage → Model: model names that differ only in case (`GLM-5.3` / `glm-5.3`, from an older cutex or
  across hosts) add up in one series. 用量按模型：仅大小写不同的模型名合并为一项。

Known issues: [docs/KNOWN-ISSUES.md](https://github.com/senxiu-official/cutex-desktop/blob/release/docs/KNOWN-ISSUES.md) (also in Settings → About). 已知问题见此文档或「设置 → 关于」。

## 0.1.3 "First Take" (2026-10-17)

In-app browser networking and shared-tab controls, "Auto" decided by Codex's automatic reviewer, Windows
sandbox setup in one click, and copying a Profile to another host. Pairs with cutex 0.1.2 (several
items need it; older hosts keep working without them).
内置浏览器可以正常使用（HTTPS、局域网地址、和智能体共用标签、下载与网站权限）；「自动」改由 Codex 自动审批员决定；
Windows 沙箱一键设置；Profile 可复制到其他主机。配合 cutex 0.1.2 使用。

**In-app browser**

- HTTPS pages load again. Electron 44 reports a successful certificate check as `net::OK`, which the
  browser session did not accept, so every https:// page failed with `ERR_FAILED`. An invalid
  certificate is still refused. 内置浏览器的 HTTPS 网页可以正常打开了。
- A LAN or tailnet address you type in the address bar (192.168.x.x, 10.x, 100.64.0.0/10,
  `nas.local`, a tailnet DNS name) now opens directly — also with websites turned off. It is admitted
  for that tab and origin only: other pages, other tabs and agents still can't reach it or any other
  LAN / local address, and link-local / reserved addresses (169.254.x.x) and cutex control ports
  never open. 地址栏输入的局域网 / tailnet 地址直接打开，仅限该标签与该来源。
- Security: pages can no longer reach arbitrary ports on this computer. A local address (localhost /
  127.0.0.1 / [::1]) is reachable only in the tab where you (or the agent's browser tool) opened it,
  and only from that page itself; the hosts' management, message-bus and browser-proxy ports never
  open. 网页不能再访问本机任意端口；本机地址只在你自己打开它的标签里、由该页面自身访问。
- A refused address says which of four things stopped it — websites turned off (with a "Turn on
  websites" button that also retries), the internet proxy not ready ("Retry"), a LAN / tailnet / local
  address a page tried to reach on its own, or a cutex control port. 内嵌浏览器被拦时说明具体原因，只给真正能解决问题的按钮。
- Shared tab: your clicks, scrolling and reading no longer pause the agent. Its typing / clicking
  waits only while you are typing (about 1 s after your last key), and anything it saw before you
  touched the page must be looked at again first. With the window minimised the agent can still read
  the page; actions need the tab visible. An agent click that pulled focus into the page hands it back
  to where you were typing. "Pause agent" is its own button (the grant stays); "Resume" resumes the same
  agent's lease with one click. 共享标签：只有你正在打字时智能体才等待；暂停与撤销分开，继续一键恢复。
- Links and forms that open a new window (`target=_blank`, `window.open`, also POST forms such as
  "pay" or "sign in with…" buttons) open as a new tab in the same login pool after your click, with the
  full address and form data; a page opening windows on its own is blocked with a notice. A click by
  the agent opens the tab too. 新窗口改为同一登录池里的新标签（含 POST 表单）。
- Downloads you start open a save dialog (they were always cancelled before). A download by an agent
  working in a shared tab opens the same dialog, titled with the agent's name, only while the window
  is visible; a page downloading on its own is blocked with a notice. 你点的下载会弹出保存窗口；智能体的下载也要你选位置。
- A page's own site can ask for the camera, microphone, location, notifications and similar; you
  answer in a native dialog (agents and pages can't click it), and "Remember" keeps the choice for that
  exact origin and login pool — Settings → Browser → Site permissions forgets it. Cross-site frames,
  plain-http LAN pages, device access (USB / serial / HID / Bluetooth), screen sharing and fullscreen
  stay off. 网站可请求摄像头、麦克风等，由你按网站授权。
- With cutex 0.1.2 (`browser-refusal-reasons`, `browser-popup-grant`) agents get the precise reason a
  page was refused, each with its own next step, and a tab the agent's own click opened is handed to
  it under the original tab's grant (pause / revoke as usual). Older hosts keep the generic answer and
  leave such tabs to you. 新版 cutex 主机：智能体得到具体拒绝原因；它点开的新标签沿用原授权。
- In-app browser site permissions no longer hang a page. The owner's
  answer is a native dialog, which only rises with the Cutex window: when the window was behind
  another app (or the request came from a script / an agent while you were elsewhere) the dialog
  stayed out of sight, `getUserMedia` / `Notification.requestPermission()` waited forever, and every
  later prompt queued behind it. Now the browser card shows a line while its dialog is open (and how
  it ended when you were not asked), a window that is not in front flashes; an unanswered dialog
  closes after 2 minutes as a block that is not remembered (the next request asks again and is no
  longer stuck behind it); leaving or closing the page closes its dialog; a hidden / minimized window
  denies with that line instead of silently. New
  QA `scripts/qa-browser-permissions-electron.mjs` drives the real permission modules on the owner and
  agent partitions and answers the real native dialog through the OS (camera + notifications: deny,
  allow, "Remember", remembered, forget). 网页权限请求不再卡住：窗口不在前台时会提示，2 分钟未回答按阻止处理（不记住）。
- In-app browser: handing a tab to an agent now says why the grant ended instead of a bare
  "Control was revoked", e.g. the window or card is not visible (minimized, or on Windows fully covered
  by another window) or the host refused it. Agents only have `browser_*` tools when their profile has
  "Browser tools" on, they were started after that, and their runtime's facade advertises the browser tool contract.
  交给智能体失败时会显示具体原因（例如窗口不可见）。

**Permissions and approvals**

- "Auto" now uses Codex's automatic reviewer: escalations (writes outside the workspace, network
  when it is off, commands that ask to leave the sandbox) are decided by the reviewer instead of
  asking you. New agents and quick chats in Auto start with it (cutex `launch-approvals-reviewer`; on
  an older cutex the desktop sets it right after creation). A workspace thread whose approvals still
  go to you shows as Custom — click Auto to switch it. Read only keeps asking you.
  「自动」改用 Codex 自动审批员：越界操作由审批员决定，不再询问你。
- "Auto" means network on wherever you pick it: the new-agent page and a pending quick chat now turn
  network on like switching a running thread already did. The network toggle can still turn it off.
  「自动」在所有入口都开启联网。
- The reviewer's decisions show on the tool row it reviewed: "Approved by the auto-reviewer · low risk"
  or "Declined by the auto-reviewer · high risk — <reason>" (click for the full reason), a declined
  command reads "Not run (declined)" instead of a bare failure, and a review without a tool row (network
  access) gets a line of its own. 工具行显示自动审批员的决定和理由。
- The composer's permission chip tells what is in effect beyond the mode name: hover it, or open the
  menu, for who decides escalations (the reviewer / you / never asks), network on or off, and the
  extra writable directories, plus a named permission profile if one is active.
  权限按钮显示实际生效的审批方式、联网与额外可写目录。
- Approval and question cards say who is asking: "Codex sandbox" (the native sandbox; in Auto the
  reviewer answers these instead), "cutex" (managed services, the browser, Profiles, workflows —
  always yours to decide, whatever the mode), "Model question" (the model's question tool, not a
  permission) and "MCP server". Hover for what it means. 审批卡片标明来源。
- A Claude tool call that a Claude Code safety check stopped no longer reads "Failed": its row says
  "Stopped by a safety check" with the check's reason, and a folded work group counts it as stopped.
  被安全检查拦下的工具调用不再显示为失败。
- Windows hosts: when an agent has no Windows sandbox, its permission menu says "Windows sandbox not
  ready: plain commands ask too" and explains why every command asks in Auto / Read only; one click
  sets up the sandbox that needs no administrator rights (takes effect after the agent goes offline
  and online again). Settings → New agent defaults → Windows sandbox shows and sets it for new agents.
  The elevated sandbox stays a step on that host (`/setup-default-sandbox`). Needs cutex 0.1.2
  (`windows-sandbox-readiness`). Windows 沙箱就绪提示与一键设置。

**Profiles, hosts and agents**

- Copy a Profile to another host (cutex 0.1.2 `profile-transfer` on both hosts): a Profile card's
  menu gains "Copy to another host…". One dialog: target host, new name (never overwrites), and the
  credential row of the Profile's kind — an API key is copied too unless unticked, a ChatGPT login is
  never copied (log in again on the target), a Claude Profile uses the target's Claude account with the
  same name, else its default account. The settings and the key go from host to host inside the
  desktop's main process only, never to the window or the error log.
  Profile 可复制到其他主机（设置 + 可选 API key；ChatGPT 需在目标主机重新登录）。
- Kimi Code membership plan (cutex `kimi-code-plan`): api.kimi.com / api.kimi.ai count as Kimi
  Code's own API (China / international, Kimi logo; `k3` models too), the quota picker lists the new
  `kimi_code_plan` reader and the mapping mode `used_ratio`; a quota window named `month` shows as
  This month. Kimi Code 会员套餐：额度读取，月度窗口显示为「本月」。
- SSH hosts typed as `user@host[:port]` (not only `~/.ssh/config` aliases) ask for a key passphrase,
  password / one-time code or an unknown host key (with its fingerprint) in a dialog instead of
  failing; answers go only to ssh and are never saved. SSH 主机需要口令、密码或确认新主机密钥时会弹窗询问。
- Sidebar pins: a pinned agent is always a full row — never folded into "N idle", the Running rows or
  Offline N, and still listed under a collapsed project — with a 📌 after its name; pinned quick chats
  sort first. Agents are no longer bookmarked (pin them instead; existing agent bookmarks stay under All
  bookmarks). 置顶的智能体始终整行显示并带 📌；智能体改用置顶，不再加书签。
- Sidebar: a collapsed "N idle" no longer opens by itself, also while a host reconnects; an idle
  agent with a finished turn you have not seen stays in the fold as an avatar with a ✓ and the header
  counts it ("› 3 idle · 2 done"). The project menu's "Don't fold online idle" moved under Sidebar
  display ›. 收起的「N 个空闲」不再自己展开。
- Agent menu regrouped: view actions (Pin, Mark as read) · open / copy · change the agent (Rename, Edit
  info, Fork, Pause delegations…) · runtime (Stop / Restart runtime) · Archive / More. 智能体菜单按用途分组。

**Files, artifacts and previews**

- File and artifact previews show **PDF** (pages, zoom, page jump, selectable text) and **DOCX**
  (converted to sanitised HTML); other office formats and files over 10 MiB get a clear "can't
  preview here" card with type and size. 预览 PDF / DOCX；其他办公文档和超过 10 MiB 的文件显示说明卡片。
- Artifact view: one row of tabs — Preview · Source code · Origin · Compare. Source code appears for
  Markdown, HTML and CSV / TSV; Markdown renders with the chat renderer (no raw HTML or scripts).
  成果视图合并为一行标签：预览 · 源代码 · 出处 · 对比。
- HTML, PDF and image artifacts published under a label name preview again (an older cutex stored
  them as `text/plain` / `application/octet-stream`); existing artifacts are fixed without a
  migration. 以名称发布的 HTML / PDF / 图片成果可以正常预览了。
- The Files tree updates by itself after an agent edits files, and the workspace watch re-opens after
  a host reconnect; expanded folders and the selection stay. 智能体改动文件后，文件树自动刷新。
- Terminal colours are readable in both themes (a 16-colour ANSI palette per light / dark theme,
  switching live). 终端配色在浅色、深色主题下都清楚可读。
- Static services (files cutex serves) no longer offer Stop / Restart / Logs, which cutex refused with
  `not_supervised`; they can be opened or deleted. 静态服务不再显示停止 / 重启。

**Settings and updates**

- Host backend updates: a finished update becomes a short "Updated to …" note you can dismiss (the
  steps stay in Update history), and the run card, the note and Update history say what new agents
  get — a new native runtime x → y only when the release brings one, else a new runtime package
  (from cutex's own record with cutex 0.1.2 `upgrade-run-native`). 后端更新完成后变为可关闭的提示，并说明新智能体得到的运行时。
- Settings cards no longer turn into empty bars after a page updates several of them at once (seen on
  Host backend updates right after a cutex update); a card whose content fails to render shows the error
  and a Retry button. The same layout risk is gone from Profile cards, the sidebar footer, the new-agent
  page, the conversation opening and Peers → exported projects. 设置卡片不再变成空白条；出错时显示原因和「重试」。
- Settings → About → Known issues also reads the list published on the project's `release` branch,
  fetched through the same proxy settings as updates and kept for offline use; entries hide on
  versions that fixed them. 已知问题会从 GitHub 的 release 分支获取最新列表。
- Updates & diagnostics: release (binary) installs only offer check intervals of an hour or longer,
  matching the hourly limit of background checks. 发布包安装的检查间隔最短为一小时，与后台检查的每小时上限一致。
- Launcher artwork can be imported at runtime: Settings → Appearance → Launcher artwork "Import from
  folder…" / "Clear" (PNG files with the launcher's exact names, ≤ 10 MiB each); release builds, which
  bundle no artwork, can show it now. 启动页立绘可在设置 → 外观里从文件夹导入。
- Fix: a right-click / "⋯" menu no longer closes by itself while an agent streams.
  智能体输出时右键菜单不再自己关闭。

Known issues: [docs/KNOWN-ISSUES.md](https://github.com/senxiu-official/cutex-desktop/blob/release/docs/KNOWN-ISSUES.md) (also in Settings → About). 已知问题见此文档或「设置 → 关于」。

## 0.1.2 "First Take" (2026-10-16)

Optional backend components can be installed from the app. Pairs with cutex 0.1.1.
可选的后端组件（Job Service、Claude 运行时）可以在应用里安装。配合 cutex 0.1.1 使用。

- Install card for optional cutex components: the **Jobs** page offers the Job Service (Linux
  hosts), and Claude Profiles, Claude accounts and the new-agent page offer the Claude runtime. The
  card shows the install progress and, when the host still needs something from you (Python, the
  Claude Code CLI, a Claude login), the steps to do on that host. Needs cutex 0.1.1+ on a managed
  install; older hosts show "update cutex first". 可选组件的安装卡片。
- The ⚙ Settings dot in the sidebar also lights up when a host has a cutex update available, so
  you notice it without opening Settings → Host backend updates. 主机有 cutex 更新时，侧栏「设置」上出现小圆点。
- While the model request of a running turn is retried, the turn and its sidebar row show
  "Reconnecting n/5 · HTTP 524 · host" (attempt, HTTP status, provider host). 模型请求重试时显示重连进度。
- Help & docs (identity menu) works on installs from the release packages: each package carries
  `docs/QUICKSTART.md` and opens it; an app outside its release folder opens the published copy.
  帮助与文档在发布包安装上也能打开。
- Each package also carries the `skills/cutex-docs` manual for your own coding agent
  (AGENT-INSTALL §13). 每个发布包还附带 `skills/cutex-docs` 手册，供你自己的编码智能体使用。
- Pairing a Windows cutex host over SSH (e.g. from a Mac) finds `cutex.exe` under
  `%LOCALAPPDATA%\cutex\bin`. 通过 SSH 配对 Windows 主机时，能在默认安装位置找到 cutex。
- Claude agents with full access: when Claude Code's safety check blocks a command, the agent is
  told to do it another way or stop and explain, and a "Needs you" card lets you **Approve once** (that
  exact call, once, within 30 minutes) or **Don't approve**. Needs cutex 0.1.1 (`claude-safety-grants`).
  完全访问的 Claude 智能体遇到安全检查时，由你决定是否批准一次。
- Settings → Conversation: the "Up next" panel above the composer can stay expanded instead of folding
  on its own. 「接下来」面板可设为始终展开。
- A delegation result that an older cutex stored twice shows as one row.
  委托结果重复的旧记录合并成一行显示。
- Paired hosts show each person's name and avatar, refreshed when they change (cutex 0.1.1 on both
  hosts). 互联主机显示对方主人的名字和头像。
- NCI remote jobs (Gadi) are usable with cutex 0.1.1 on Linux hosts; see the ANU guide.
  NCI 远程作业可用。
- Switching an agent to "Auto" keeps the extra writable directories it already had (it used to clear
  them, so their approvals came back); the mode's hint no longer claims it asks before network access.
  切换到「自动」不再清空已放行的目录。
- A project name with Chinese (or other non-ASCII) letters gets its own id: two names that differ only
  in those letters (say "ABC" followed by two different Chinese words) no longer clash as `abc`.
  中文项目名不再因 ID 相同而冲突。
- Settings → About lists the known issues and links to the project, changelog and install guide.
  「设置 → 关于」列出已知问题。

Known issues: [docs/KNOWN-ISSUES.md](https://github.com/senxiu-official/cutex-desktop/blob/release/docs/KNOWN-ISSUES.md) (also in Settings → About). 已知问题见此文档或「设置 → 关于」。

## 0.1.1 "First Take" (2026-10-16)

The first release with downloadable, signed desktop packages. 第一个提供签名安装包的桌面端版本。

- One-click updates for installs from the release packages (Linux, Windows, macOS): the app checks
  the latest GitHub release, downloads it, verifies its minisign signature and SHA-256 inside the
  app, then switches and restarts. 发布包安装的桌面端可以在应用里一键更新。
- Updates use the computer's proxy settings, like Chrome (proxies that ask for a user name and
  password are not supported yet). 更新走系统代理设置。
- Profiles: change a profile's default model (and reasoning effort) right on the overview card.
  For Claude profiles this needs a later cutex (0.1.1+); with cutex 0.1.0 only Codex profiles
  offer it. 可以在 Profile 概览卡片上直接修改默认模型和推理强度（Claude Profile 需要 cutex 0.1.1 或更新）。
- Settings → Updates & diagnostics: links to the three repositories. 「更新与诊断」里有三个仓库的链接。
- Install guide: section B installs from the signed release binaries; the Claude Science and NCI
  modules are documented for everyone who can use them, not only ANU.
  安装指南：B 节改为从签名发布包安装；Claude Science 和 NCI 模块的说明面向所有能用的人。

0.1.0 had no desktop packages: install 0.1.1 from the release page or build from source.
桌面端 0.1.0 没有安装包：请从发布页安装 0.1.1，或从源码构建。

## 0.1.0 "First Take" (2026-10-15)

The first public release of Cutex desktop. 第一个公开版本。

It needs a cutex daemon that has Management v2. Older daemons still work: features they lack show a
"needs upgrade" notice instead of failing.
需要带 Management v2 的 cutex 守护进程；旧版仍可使用，缺少的功能会提示“需要升级”而不是报错。

- Persistent agents with live timelines. You can queue, steer, interrupt, fork and revert turns.
  Agents can delegate work to each other and ask you questions.
  常驻智能体与实时时间线：可以排队、插入、打断、分叉和回退回合；智能体之间可以委托工作，也可以向你提问。
- Projects, and several hosts over SSH with automatic pairing. You can view all hosts at once.
  Users and devices let you share a host. 项目，以及通过 SSH 自动配对的多台主机，可以同时查看所有主机；用户与设备让你共享一台主机。
- Profiles for ChatGPT, Claude and OpenAI-compatible APIs, with quota and plan where the provider
  reports them. 支持 ChatGPT、Claude 和 OpenAI 兼容 API 的 Profile，显示服务商提供的额度与套餐。
- Usage and cost across all hosts, merged by Profile. Claude Code, Codex and ZCode usage
  directories can be added. 汇总所有主机的用量与费用，按 Profile 合并；可以添加 Claude Code、Codex 和 ZCode 的用量目录。
- Modules: files, diffs, terminal, artifacts, services, in-app browser, side chat, notes, bookmarks,
  alarms, workflows. Each can be turned off. Plugins are off by default.
  模块：文件、差异、终端、成果、服务、内置浏览器、侧聊、批注、书签、闹钟、工作流，均可关闭；插件默认关闭。
- Self-updating portable installs on Windows, Linux and macOS (macOS as a front end only).
  在 Windows、Linux 和 macOS 上可自我更新的便携安装（macOS 仅作前端）。
- Chinese and English UI, plus AI translations into other languages. 中文和英文界面，另有其他语言的 AI 翻译。
