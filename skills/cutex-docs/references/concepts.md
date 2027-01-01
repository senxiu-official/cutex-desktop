# 基本概念

界面里的这些词可以在「设置 › 通用 › 术语」（Settings › General › Terminology）里改，下面用默认词。桌面应用自己也有一份同样的解释：「设置 › 帮助」（Settings › Help）的「开始使用」（Get started）部分里，展开「这些词是什么意思」（What these words mean），每个词旁边的「在哪」（Show me）会指出界面位置。

## 后端、桌面和主机

- **TethysUNE Core（后端）运行在主机上**，保存智能体的会话、运行时、队列、账号和协作状态；**桌面应用是它的客户端**。关闭桌面不会停止智能体，它们在主机上继续工作。
- **一个桌面可以连接多台主机**：本机，以及其他运行 TethysUNE Core 的 Windows 或 Linux 主机（例如通过 SSH 连接）。窗口顶栏的主机选择（「所有主机」/「本机」）决定窗口显示哪些主机。macOS 版只有桌面应用，没有本地后端，需要连接远端主机（见 [known-issues.md](known-issues.md)）。
- **功能取决于那台主机的 TethysUNE Core。** 同一个桌面连着新旧不同的主机时，新功能只在支持它的主机上出现；旧主机上相关入口隐藏或说明原因。回答「为什么我这里没有」时，先确认用户说的是哪台主机。

## 智能体和会话

- **一个智能体 = 一个 TethysUNE Core 会话 = 一个线程。** 想换个话题从头开始，就新建一个智能体，而不是清空现有的。消息的「从这里分叉」（Fork from here）会创建一个新智能体；自己消息上的「回退并编辑」（Revert and edit）留在同一个智能体里。
- **回合**（turn）：智能体处理一次输入的过程，从一条消息（你的、委托结果或唤醒）开始，到结束或被中断为止。
- **在线 / 离线**：它的运行时是否在运行。**运行中 / 空闲**：正在处理回合，或在线等待。**需要你**：在等你批准、回答、审阅或处理留言。
- **快速对话**（Quick chats）：不属于任何项目的一次性对话，从「快速启动」（Quick launch）开始。

## 词汇表（桌面内置解释的原文）

| 词 | 中文解释 | English |
|---|---|---|
| 项目 · Project | 一个目录和在里面一起工作的一组智能体，由主管负责。 | A folder and the agents working in it together, run by a Director. |
| 主管 · Director | 负责一个项目的智能体：接下你交代的事，分给成员，再汇总结果。 | The agent that runs a project: it takes what you ask for, assigns it to members and reports back. |
| 委托 · Delegation | 一位智能体交给另一位的工作，结果会回到交出去的那位。 | Work one agent hands to another; the result comes back to the one that handed it over. |
| 接下来 · Up next | 输入框上方等着交给这位智能体的内容：排队的消息、留言、委托回复和闹钟。 | Above the input box: what is waiting to go to this agent — queued messages, notes, delegation replies and alarms. |
| Shelf | 对话旁边的工具区，放文件、网页、智能体页等卡片。 | The tool area beside a conversation, for files, web pages, the agent page and other cards. |
| 要处理 · To handle | 智能体留给你决定或处理的事，在智能体页里逐条完成或标为不用了。 | Things an agent left for you to decide or do; finish or dismiss each one on the agent page. |
| 账号 · Account | 智能体调用模型的方式：订阅登录或 API 密钥，各有自己的额度。 | How an agent reaches a model: a subscription sign-in or an API key, each with its own quota. |
| 智能体程序（运行时）· Agent program (runtime) | 实际执行工作的程序，如 Codex、Claude Code、Kimi。每位智能体使用其中一种，各主机分别安装和升级。 | The program that does the actual work, such as Codex, Claude Code or Kimi. Each agent uses one of them; they are installed and upgraded on each host. |
| 个人助理 · Assistant | 替你在多个项目之间安排工作；发给各项目主管的请求可以先由你确认。 | Arranges work across several projects for you; its requests to each project's Director can wait for your confirmation. |
| 服务 · Service | 智能体启动并登记的网页或程序，可以在 Shelf 里打开。 | A web page or program an agent started and registered; open it in the Shelf. |
| 浏览器身份 · Browser identity | 内置浏览器里一组独立的登录状态；在一个身份里登录的网站不会带到另一个身份。 | A separate set of sign-ins in the built-in browser; sites you sign in to under one identity don't carry over to another. |

补充：

- **账号**以前叫「Profile」。旧资料或旧截图里的 Profile 就是现在的账号。
- **智能体程序**以前的设置页名是「运行时」，设置搜索仍能用旧名找到。
- **留言**是不需要结果的消息；**闹钟**是智能体给自己定的提醒；**审批**是等你同意或拒绝的请求。

## 暂停、中断、停止

这三个词意思不同，回答时不要混用：

- **中断**（Interrupt）：结束当前回合。输入框上的「中断」按钮。
- **暂停智能体**（Pause agent）：不再开始新回合，但不打断正在进行的回合，在下一个工具调用前或回合结束后生效。离线时暂停也有效，上线后保持暂停，直到「继续」。**暂停接收委托**（Pause incoming delegations）只挡住新的委托，对话照常。
- **停止**：结束运行时、作业、服务、委托或子智能体。

## 来源

桌面源码（相对桌面仓库）：`apps/desktop/src/renderer/src/modules/start/i18n.ts`、`i18n.en.ts`（「这些词是什么意思」原文），`docs/GLOSSARY.md`（术语、暂停与中断的定义），`apps/desktop/src/renderer/src/lib/menus.tsx`（分叉、回退并编辑、暂停菜单）。
