# 「接下来」固定状态表（Next Up registry）

Version 2.26. This registry defines the public state keys, labels, actions and disposal contract. Behavior changes are recorded with a version and bilingual wording.

## 〇、固定的状态 key

这些 key 只是程序用的标识，不是给人或 agent 看的文字：代码里每个 key 都要有注释，写明它是什么消息、正在发生什么、你能做什么、怎么离开。凡是给人或 agent 看的地方（帮助页、悬停提示、诊断信息、工具和 agent 读到的文字），都用白话解释，不直接甩 key。界面文字（zh-CN / en）是 key 的翻译；文字修改通过翻译表进行，不改变 key。

**用词规则：** Send / 发送表示消息正在交出或等待交出。Deliver / 送达表示消息已到接收方。Read / 读入表示接收方已将消息读入上下文，确认后该条目离开「接下来」。

| # | key | 当前文字 zh-CN | 当前文字 en |
|---|---|---|---|
| 1 | `sending` | 正在发送 | Sending |
| 2 | `queued` | 排队中 | Queued |
| 3 | `afterWork`（variant `timed`） | 回合结束后发送，或在 {time} 后的下一次工具调用时插入 ⓘ | Sends after the turn ends or inserts at the next tool call after {time} ⓘ |
| 3′ | `afterWork`（variant `untimed`） | 本回合后发送 | Sends after this turn |
| 4 | `awaitingRead` | 等待读入 | Awaiting read |
| 5 | `passiveNote` | 待读留言 ⓘ | Unread note ⓘ |
| 6 | `held` | 已暂缓发送 | Held |
| 7 | `paused` | 暂停中，未发送 | Paused, not sent |
| 8 | `awaitingOnline` | 上线后发送 | Sends when online |
| 9 | `awaitingReconnect` | 重连后发送 | Sends after reconnect |
| 10 | `review` | 等你审批 | Awaiting your approval |
| 11 | `needsAction` | 需要你处理 | Needs your action |
| 12 | `unconfirmed` | 送达未确认 | Delivery unconfirmed |
| 13 | `failed` | 发送失败 | Send failed |
| 14 | `unknown` | 状态无法识别 | Unknown status |

**提示规则（1.6）：** 每种状态悬停在文字上都显示白话解释（第一节的含义说明）。只有容易误解的状态额外带一个 ⓘ 图标，点开或悬停看完整说明：`passiveNote`（写明什么时候会被读：对方忙时在下一步读到，空闲时等它下次工作）、`afterWork` timed（回合结束时发送，倒计时先结束则在下次工具调用时插入）、`unconfirmed`（重发可能让对方收到两次）、`needsAction`（为什么卡住、你能做什么）。其他状态不加图标，避免满屏图标。

下面第一节表格里的长文字是含义说明（用于悬停提示和帮助页），不是状态栏文字。

## 一、每一行只会是下面 14 种之一

| # | 显示（中文） | English | 什么时候出现 | 按钮 |
|---|---|---|---|---|
| 1 | 正在发送 | Sending | 消息正在往 agent 那边送 | 无 |
| 2 | 排队等待 | Queued | 前面还有别的消息，或在等几条结果合并一起送 | 你的消息：插话 / 立即发送 / 编辑 / 删除；别人的消息：暂缓这条 / 放弃 / 查看委托 |
| 3 | 等待回合结束或倒计时后的工具调用 | Waiting for the turn to end or the next tool call after the countdown | 当前回合结束后发送。如果倒计时先结束，消息会在对方下次调用工具时插入，随后等待读入 | 暂缓这条 / 放弃 / 查看委托；你的消息多一个：打断并发送；别人的消息在倒计时中、主机支持时多一个：立即插入（2.15） |
| 4 | 等待读入 | Awaiting read | 正在等待接收方读入。确认读入后，此条目会移出「接下来」 | 放弃 / 查看委托；你的消息多一个：打断并发送 |
| 5 | 下次工作时读取 | Read during next work | 留言类消息，不会主动叫醒对方 | 现在读取 / 放弃 |
| 6 | 已暂缓 | On hold | 你点了「暂缓这条」 | 允许发送 / 放弃 |
| 7 | 已暂停 | Paused | 这个 agent 被暂停了 | 继续 / 查看详情 |
| 8 | 等待上线后发送 | Send when online | 对方离线 | 启动（能启动时）/ 放弃 / 查看委托 |
| 9 | 等待重新连接 | Waiting to reconnect | 连接断了，会自动恢复 | 查看原因 / 放弃 |
| 10 | 等你审批 | Awaiting your approval | 委托需要你批准才能开始 | 批准 / 拒绝 / 查看委托 |
| 11 | 需要你处理 | Needs your action | 卡住了，不会自己好（积压太久、对方不支持、版本不对等） | 允许发送（能放行时）/ 查看原因 / 放弃 |
| 12 | 送达未确认 | Delivery not confirmed | 不知道对方收到没有 | 重新发送（会提示「可能收到两次」）/ 放弃 / 查看原因 |
| 13 | 发送失败 | Could not send | 确定没送到 | 重新发送 / 放回输入框 / 放弃 / 查看原因 |
| 14 | 状态无法识别，消息已保留 | Status unknown; message kept | 后端发来这张表里没有的状态 | 刷新状态 / 查看详情 |

补充规则：
- 倒计时保持现在的界面样子，是附加在行末尾的项目，不是单独的状态；**不能替换按钮**。
- 某个按钮当下不能用时，显示成灰的并说明原因，不会悄悄消失。
- 已读、已放弃、已被替代的消息直接离开「接下来」，不留空行。

## 二、以后不再出现的字

对方正忙 · 主机正忙 · 等待插入时机 · 合并结果（像按钮，其实只是在等） · 已登记 · 积压过久等你放行（改为第 11 种，并且真有放行按钮）。（「已接收」2.9 起是委托 `starting` 状态的正式字样。）

## 三、不是消息、但也放在面板里的固定控件（同样登记，不能随意加）

- 已安排稍后继续：取消本次继续
- 重置券：用一张（保留原来的确认）
- 批准通知等待送达：只显示，不吞掉「放弃」
- 清理所有未确认：会写明包括时间线里的
- 释放占用：要点两次确认
- 智能体已暂停：继续这个{{agent}}（恢复整个 agent；1.8 加入，保持以前就有的入口；2.0 改名）。回退待审期间改为「打开回退页」，在智能体页的「进展 › 回退」完成或取消回退（2.18）。
- 智能体和发送同时暂停（2.20）：只保留「继续这个{{agent}}」，不再另列头部或消息行的继续动作。提示「先继续这个{{agent}}，再按顺序发送因中断而暂停的消息。」先调用 `agentResume`，成功后才对同一主机、同一会话调用 `queueResume`。前者失败时两层仍暂停；后者失败时明确智能体已继续，保留「继续发送」供重试。项目暂停、回退待审优先；仅暂停一层、单独暂停新委托、旧主机需合并的未送达插话仍按原规则处理。
- 新委托已暂停：放行新委托（2.0 改名，原「继续」）
- 旧主机的暂停队列：继续 / 放回输入框 / 全部放弃（只在没有输入台账的旧主机上出现；「全部放弃」要确认；1.8 加入）

## 三之二、接下来里委托行的等待字样

处理者结束本轮、稍后自动继续的委托（主机提供 `continuationWait`），在「接下来」的委托行里只能显示下面这些字样（代码表 `NEXT_UP_DELEGATION_WAITS`），不会显示成「运行中」。普通等待沿用「等待中 · 约{时间}继续」的形式。2.17 增加服务商用量上限的提示和重试操作；2.23 起按等待条件说明在等什么；2.25 增加等待条件丢失和未知等待类型的写法。

- 等待中 · 约{时间}继续（一小时内写「约 N 分钟后继续」，24 小时内写「约 N 小时后继续」，更晚写「预计 {时间} 继续」（本地时间，别的日子带日期）；准确时间在悬停里）
- 等待中 · 已到时间，还未继续（时间已过、还没开始新回合；浅警告色；主机给了原因时悬停里写「原因：…」。2.9 起不再写「即将继续」）
- 等待中 · 等待子委托完成
- 等待中 · 等待作业完成
- 等待中 · 等待命令结束 / 等待进程退出 / 等待文件出现 / 等待本机服务响应（主机报告的等待条件；有截止时间时后面加「最长到 HH:MM」，准确时间在悬停里）
- 等待中 · 等待条件已丢失，将在 {时间} 中断并唤醒（只读状态，主机到时限时中断这次等待并唤醒处理者一次；没有时限时写「到时限会中断并唤醒」，时限已过时写「即将中断并唤醒」，不显示过去的时间。界面不提供选择这种等待的入口）
- 等待中 · 等待其他条件（这台桌面不认识的等待类型）
- 等待中（没有时间）
- 等待继续（ready）
- 已达到服务商用量上限 · 预计 {时间} 恢复（服务商返回用量上限，主机给出重置时间）
- 已达到服务商用量上限 · 恢复时间未知（主机没有给出有效时间）

服务商限额等待由暂停状态、原因 quota 和布尔字段 canResume 共同标识。只在 canResume 为真且当前连接可以操作本地委托时提供「立即重试」（NEXT_UP_DELEGATION_QUOTA_RETRY）。旧主机缺少该字段时保留原流程。

停滞暂停的委托（2.23、2.24）：行上写「{时长}没有进展，已暂停」（按唤醒次数计时写「连续 {n} 次唤醒没有进展，已暂停」），后面跟通知状态。只有通知已送达才写「已通知 {name} 决定」；不显示身份时写「已通知有决定权的人」；还没发出、排队、被拦下、发送失败等状态照实写。旁边有「继续」：只在主机给出 canResume 时可用。按下后桌面重新读取这一行所依据的审批卡，只有卡片的 id、revision、digest 与画出这一行时一致，且卡片允许当前查看者批准时才提交；卡片已变化时不提交，提示已变化并重新读取。没有决定权或不能继续时按钮保留为不可用，悬停说明原因。停滞暂停的委托只在主机声明 `delegation-continuation-conditions-v1`、树节点带有续跑信息、节点允许继续且审批卡允许当前查看者批准时进入处理方的「接下来」；已列入「接下来」的不再在输入框上方重复。旧主机不读树节点，沿用原来的显示。

「自动继续已到期」不在这里：只在委托卡片、委托列表里显示，归在「等待」一组（不算「需要你」）；「接下来」的委托行把它显示成「等待中」，悬停说明已到上限。待回答的提问、停止、关闭、已结束仍然优先于过期的等待（委托卡片、列表、接下来和处理者的输入框都一样）。等作业的委托如果还带着原来的时限，原有的「最晚 HH:MM」照旧接在后面，备注和准确时间在悬停里（不是新字样）。

## 三之三、留言送达情况的说明字样

支持便条投递诊断的主机报告留言卡在哪、在等什么、被哪条挡住。桌面只在既有的悬停、ⓘ 和详情里加说明行，再加几条操作后的提示（代码表 `lib/noteDeliveryMessages.ts`，键 `noteDelivery.*`）。**不是新状态，没有新标签，没有新按钮。**只在主机报告 `passive-note-diagnostics-v1` / `pre-turn-passive-notes-v1` / `agent-bus-read-notes-v1` 时出现，旧主机不变。

- 在等什么（`waitingFor` 的 16 个值各一句，未知的值写「在等：{code}」）；空闲对方的 `nextTurn` 写「等它下一轮读」，语气平和，不承诺送达时间。
- 现在在哪一段（消息总线 / 对方的收件箱 / 对方的上下文）及开始时间；被哪一条挡住（发送者 · 预览）；转换失败次数；上次尝试的时间（没出错也显示，已知的尝试类型写成文字）；上次出错。
- 这一轮带上 / 未确认带上的留言数（带上不等于已读；未确认的可能其实已带上），以及带留言时的整体错误。
- 「现在读取」：传所点的那几条；不支持、已不能这样读、结果不明时如实说明，不显示成已读。
- 「允许发送」仍只按后端给的按钮出现；所有者暂停 + 旧发送时机的行，悬停说明这次只解除暂停；记下了但重新投递失败时提示无需重复。
- 会话标题行：由委托结果或留言开始的一轮，文字从「正在读委托结果或留言 已占用 N 分钟」改为已有的「工作中」/ "Working"，来源和分钟数放进悬停。

同时答复的两点：

1. 「现在读取」仍只在对方空闲时出现（`notIdle` 规则不变）。
2. 委托开始的一轮（`turn.ask`，「正在做委托」+ 标题）不改。

2.3：交叉审查后的改动和缩短。

- 「未确认带上」保留不确定性：后端在提交响应丢失时也把留言放进 skipped，可能其实已带上。字样「{n} 条留言未确认带上，原因见各行」/ "{n} notes not confirmed carried; see each row"。
- 新增：带留言的整体错误「带留言出错：{errors}」/ "Carrying notes failed: {errors}"（悬停、详情，以及「现在读取」之后的提示）；上次尝试「上次尝试：{time}」「上次尝试（{kind}）：{time}」，类型「交给对方」「查对方的状态」「回合开始前带上」。去掉合并的「上次尝试 {time} 出错：{error}」，出错单独一行。
- 只缩短、意思不变：等待原因里的额度已满、旧发送时机、结果不明、转不成输入、运行时收不了、下次能读消息时、已完成；「现在读取」的三条提示；「允许发送」的两条提示；本轮来源。
- 新的错误分流只在有对应能力的主机上生效（读取类：`agent-bus-read-notes-v1`；放行 / 版本类：`passive-note-diagnostics-v1`），旧主机仍是原来的一条失败提示。

2.5：不能重发的说明。

- 后端在当前被挡住的记录上给 `details.deliveryDiagnostics.retryBlocked: true`，证明这条已是对方对话里的一项，所以没有「重试」。悬停 / 详情 / 待发消息区加一行「对方已收到，不能重发」/ "Already received; can't resend"（键 `noteDelivery.retryBlocked.timeline`）。只认这个标记，不从缺少的按钮推断。**不加状态、标签或按钮**；「重试」照原规则显示为不可用。

## 三之四、「打断并发送」带上同一回合的全部未读插话

打断一回合时，运行时会丢掉这一回合还没读到的所有插话。主机报告 `interrupt-send-many-v1`（cutex 0.2.5）时，既有的「打断并发送」一次带上同一回合里全部未读的所有者插话（被点的是排队中的消息时也带上它），按发送顺序，只打断一次，每条保留自己的身份。**不是新状态，不加标签，不加按钮。**

- 行上的「打断并发送」：要带上不止一条时，悬停提示改为「停下当前这一轮，马上发这 {n} 条插话」/ "Stop the current turn and send these {n} steers now"；只有一条时仍是原提示。
- Ctrl+Shift+Enter：未读插话排在草稿前面一起发。Esc（cli 预设）：有未读插话时打断并发送它们。
- 旧主机（没有这项能力）：行上仍只发被点的一条；Esc 只有一条未读插话时发它，多条时只停止（与以前一样）；分组入口在多条时说明「这台主机一次只能打断并发送一条插话，请在行上选」，不发送。
- 运行时版本还不支持时，后端在打断前拒绝；桌面说明「对方运行时还不能一次发多条插话，没有打断」，不改成逐条发送。
- 快捷键说明收窄为「主机支持时未读插话一起发」。

没发出去的批次：按记录本身的状态和 actions 显示，桌面不自己补按钮、不自动拆开逐条发。

- 对方正忙（`not_idle` / `pending_trigger_turn` / `plan_mode`）：整批留在 held{hostBusy}，由后端按序整批再发。详情说明「这批等对方空下来后一起发」（计划模式：「这批等对方退出计划模式后一起发」）。
- 确定没准入且停住（`history_unavailable` / `recovery_required` / `hook_blocked` 等，waiting{nativeHeld}，`details.interruptBatch.blocked`）：属于状态 11「需要你处理」。**动作映射：后端只对当前这次尝试、确定没发出且 blocked 的所有者消息在 actions 里给既有的「重新发送」（原 ID、手动、绝不自动）；状态 11 的所有者按钮里加入「重新发送」，只在 actions 给了时出现，不给就不显示（不出灰按钮）。**这时它的悬停改为「确定没发出过，用原消息再发一次」。详情说明原因：「读不到对方历史，这批未发出」「对方需先恢复，这批未发出」「被对方的钩子拦下，这批未发出」，其它写「这批未发出：{原因}」。
- 同批有成员已不在（`groupIncomplete`）：剩下的一次性停在 waiting{nativeHeld}，说明「同批有消息已不在，其余未发出，可逐条重发」，按 actions 手动重发。
- 没有「确定未发」标记的拒绝（可能已收下，`retryBlocked`）：保持「不知道对方收到没有」，后端不给重新发送，只能放弃；说明「可能已收下，不能重发，只能放弃」。
- Ctrl+Shift+Enter 遇到整批停住（`owner_batch_not_submitted`）时提示「这批未发出，原因见各行」。
- 这些说明只用后端对**当前这次尝试**、且状态对得上时给的证明（`interruptBatch.attempt` 等于记录的 attempt）。旧尝试留下的批次记录不算：手动重发后结果不明的行仍是原来的「不知道对方收到没有」和「可能收到两次」。
- 未读插话超过上限（行上 100 条，带草稿 99 条）时整次不发、不截断（同一次打断会让剩下的丢掉），提示「未读插话太多（超过 {max} 条），没有打断」。

## 三之五、接下来里委托行的下一步按钮

主机通过 `activityLink` 说出委托当前卡在哪、下一步该看哪里时，「接下来」的委托行最多多一个按钮（代码表 `NEXT_UP_DELEGATION_STEPS`）。只是跳转：打开这条委托的详情并滚到对应位置，不做任何决定；提交仍走原页面的权限、状态和确认。卡点本身不另写，行上已登记的状态字样就是它。旧主机没有这个字段，行保持原样。

- 查看结果 / View result：结果等你验收时，打开详情的结果区，并核对结果版本（有新版本时详情会说明）。
- 查看审批 / View approval：委托在等审批、而这一行没有自己的「批准 / 拒绝」时，打开详情顶部的审批卡；审批已在别处处理时，详情给出「打开「审批」页」。

## 三之六、接下来里委托状态通知的结束原因

委托被停止、关闭（不是正常交回结果），或对方的回合失败时，支持 terminal notices 的 cutex 主机会记下是谁或什么结束了它、为什么。「接下来」里这条委托的状态通知行（kind `delegationStatus`）在标题后多一段只读字样（代码表 `NEXT_UP_DELEGATION_ENDING`），不加状态、不加按钮：

- 「由你」 / "by you"：你自己。「由 {who}」 / "by {who}"：{who} 是对方 agent 的名字，或 cutex 的部分（「cutex 调度」「{name} 的运行时」等）。
- 每行只说它自己那条通知（按 cutex 放在预览开头的稳定 ref 对上那条不变的记录）：先失败、后被停止时，失败那行说运行时，停止那行说停止的人；对不上就不写由谁。
- 「未记录由谁」 / "not recorded by whom"：主机没有记下是谁时照实说，绝不猜成「你」。
- 悬停列出整段经过（时间、状态、由谁、第几次尝试、原因），一次失败接着一次关闭算同一段经过，按时间排。
- 委托方自己停止的不算警示，和别的字一样用浅色。旧主机没有这些字段，行保持原样。

## 四、审计查出、实现时一起修的 bug

1. 「等你审核」的委托在「接下来」里没有批准 / 拒绝按钮。
2. 有倒计时的行会把「放弃」按钮一起藏掉。
3. 「积压过久，等你放行」没有放行按钮。
4. 「重新发送」有时点了会被后端拒绝，或者停在没有出口的状态。
5. 你自己的排队消息在重连时按钮可能全部消失。
6. 桌面端的协议少了后端已有的两个状态，会露出原始代码。

## 五、每一行都必须能被处置

不要求一定送进模型，但每一行必须有合理的处置。规则（可自动测试）：

1. 每一行至少有一个**现在能点**的处置按钮（放弃、清除也算），这个按钮不依赖对方在线、对方继续干活、解除暂停或原文还在；或者
2. 有一个**不会续期的绝对期限**，到期后自动转成有处置按钮的状态（第 11 / 12 / 13 种）。

另外：处置一旦成功，这一行不会因为迟到的回执、重连、重启或重建账本再冒出来；按钮失败（忙、冲突、原文过期）后这一行仍然有处置按钮；同一批里处置一条，其余的仍可处置。

为此对按钮做的补充：
- 第 1 种：超过绝对期限仍未结束，转为第 12 种（送达未确认）。
- 第 7 种：加「放弃」。
- 第 13 种：失败的行不再 15 分钟后自动隐藏，一直留到你处置。
- 第 14 种：加「清除此提示」（本机持久记录，不声称撤回）。
- 所有「放弃」：对方忙时先记下你的决定，空出来立即执行，不再只回一句“稍后再试”。
- 面板控件「重置券」：加「收起」，不用券也能移走。

**主机支持 input-disposal-v1 时：** 所有「放弃」「忽略此通知」「放回输入框」都走只要输入编号的处置（任何状态、任何类型都能用，不再看这一行当时提供哪些操作）；第 1 种和第 14 种也加「放弃」；第 10 种仍以「拒绝」作为处置，不另加按钮。主机已经记下但还没执行完时，这一行的按钮变灰（沿用「正在处理」提示），桌面端会重新读取这一条，直到它执行完、这一行消失（不会自己再发一次处置）；不加新状态。

**行的身份：** 一行对应一次具体投递（occurrence），不是一个委托编号。同一个委托再次被打开、追加修订或重试，是新的一次投递，有自己的身份（关联原 askId），按现有状态正常进入「接下来」；你处置掉的那一次永远不会再出现。

**待读留言什么时候读：** 留言不会仅因进入队列就启动新一轮。主机在支持的消息读取点有界处理留言，阶段和回执只说明已经完成的部分，不承诺送达或已读时间。等待期间可以按主机提供的操作「现在读取」或「放弃」。

## 六、怎么保证以后不再冒出新东西

- 帮助里有一页「接下来里的状态」，列出全部状态、意思和按钮，由同一张代码表生成，不会和界面对不上；「接下来」标题旁有入口。

- 桌面端只保留一张代码表（`lib/inputLedger/nextUpRegistry.ts`），所有显示都只从这里取。
- 测试会对照后端实际发的全部状态：后端多了一个状态而表里没有，测试就失败，合不进去。
- 表一改，快照测试就失败，必须附上版本、日期和行为变更记录才能更新。

## 变更记录 / Change log

| Version | Date | Change |
|---|---|---|
| 1 | 2026-11-14 | Initial closed set of 14 row states and panel controls |
| 1.1 | 2026-11-14 | Countdown keeps its current look (a row-end add-on); it must be stable and never replace the buttons |
| 1.2 | 2026-11-14 | Alarms no longer always wait for the turn end (design mistake); they follow the same busy-wait as other messages (state 3 with countdown, then 4). Approval notices stay immediate. Backend change in the next kit |
| 1.3 | 2026-11-14 | State 3 label says both exits (free / time up); fixed variant without the time-up part only when wait is set to forever. Every state and its explanation is listed in the app Help, generated from the same code table |
| 1.4 | 2026-11-14 | Disposal guarantee (section 五): state 1 deadline to 12, Dismiss on 7, failed rows stay until handled, Clear on 14, durable dismiss intent when busy, Hide on reset credit. From audits EXITS A/B |
| 1.5 | 2026-11-14 | Fixed state keys (section 〇) and Send/Deliver/Read wording rule; short labels are the current translation, still being tuned |
| 1.6 | 2026-11-14 | passiveNote label 待读留言 / Unread note; info icon (ⓘ) on passiveNote, afterWork timed, unconfirmed, needsAction; hover explanation on every state |
| 1.7 | 2026-11-14 | Row identity is per occurrence (askId + occurrence); disposed occurrences never return; new occurrences use existing states. Passive-note read timing verified and documented |
| 1.8 | 2026-11-14 | Panel controls: agent-paused Resume (kept from before); legacy-host paused queue Resume / Move to composer / Dismiss all (legacy only, confirm) |
| 1.9 | 2026-11-14 | Host input-disposal-v1: every Dismiss / Ignore / Move to composer uses the id-only `cutex/input/dispose` (works in any state for any kind; never waits for the row's offered actions); states 1 and 14 also get Dismiss on such a host; state 10 keeps Reject as its disposal. A dispose accepted but not applied yet greys the row's buttons (existing "Working on it" reason) and the desktop re-reads the input until the row leaves (it never re-sends the dispose by itself); no new state. Row identity = the input id (the host's per-occurrence id, `askId::input-N`; occurrence 0 keeps askId); askId stays the delegation link |
| 2.0 | 2026-11-18 | State-surfaces N10 / W12, labels only, no new state or action. A delegation result that a stop does not hold (host stop-answer-admission-v1: the item says `eligible: true`, `held: null`) shows the row note 「停止后结果自动开新一轮」/ "Starts a new turn after the stop", hover 「停止不会扣住委托的结果：它到了就会开始新的一轮。提问和状态更新仍随停止暂停，继续发送时一起放行。」; the stop-held group uses that hover on such a host (older hosts keep 已随停止暂停 and its old hover). Panel controls renamed (W12): agent-paused Resume → 「继续这个{{agent}}」/ "Resume this {{agent}}"; asks-paused 继续 → 「放行新委托」/ "Release new delegations"; stop-hold 继续发送 unchanged |
| 2.1 | 2026-11-18 | Delegation rows in Next Up may show these yielded-wait words (continuationWait metadata; sub-forms of the approved 「等待中 · 约{时间}继续」): 等待中 · 约{时间}继续, 等待中 · 即将继续, 等待中 · 等子委托完成, 等待中 · 等作业完成, 等待中, 等待继续. 续接已达上限 stays on delegation cards / lists only (grouped with waiting); a Next Up row shows it as 等待中. A job await keeps its existing 最晚 HH:MM after the form (note and exact time on hover). Question / stop / close / finished win on every surface, the handler composer included. No new state or button |
| 2.2 | 2026-11-20 | Note-delivery wording (section 三之三; `lib/noteDeliveryMessages.ts`, zh-CN / en / zh-Hant): hover / ⓘ / details lines for waitingFor (16 values + unknown), stage and since, blocked-by row, projection failures, last error, carried / skipped notes; 现在读取 and 允许发送 notices (unsupported / unavailable / outcome unknown, pause-only, release recorded). Session line for a turn started by a result or note: 「正在读委托结果或留言 已占用 N 分钟」 → 「工作中」 / "Working", source and minutes in the tip. Capability-gated (passive-note-diagnostics-v1, pre-turn-passive-notes-v1, agent-bus-read-notes-v1). Answers: 现在读取 stays idle-only (notIdle unchanged); turn.ask unchanged. No new state, label or button |
| 2.3 | 2026-11-20 | Note-delivery wording after cross-review (section 三之三): skipped keeps uncertainty (「{n} 条留言未确认带上，原因见各行」 / "{n} notes not confirmed carried; see each row"); new reportErrors, lastAttempt / lastAttemptKind and three attempt kinds; lastErrorAt removed (error on its own line); version 2.2 lines shortened with the same meaning. New error routing only on hosts with the matching capability. No new state, label or button |
| 2.4 | 2026-11-20 | Section 三之四: on a host with `interrupt-send-many-v1` the existing 打断并发送 (row, Ctrl+Shift+Enter, cli Esc) takes every unread owner 插话 of the running turn along in send order, one interrupt, each under its own id; the row tip says 「停下当前这一轮，马上发这 {n} 条插话」 when n > 1. Older hosts keep the single-input action (cli Esc sends a lone unread 插话; several: stop only). Unsent batches (cutex 0.2.5) follow their records: busy → held{hostBusy}, the host resends the group; definitely unsent and blocked → state 11, where the owner buttons now include the existing Resend, shown only when the host's actions offer it (current attempt, original id, manual); groupIncomplete stops the rest once; unmarked refusals stay unconfirmed with Dismiss only. Short reason lines in hover / details. Over the limit (row 100, with a draft 99) the whole action is refused; batch words only for the current attempt. No new state, label or button |
| 2.5 | 2026-11-20 | Section 三之三 2.5: on a record with `details.deliveryDiagnostics.retryBlocked: true` (explicit retry-blocked metadata) one hover / details line 「对方已收到，不能重发」 / "Already received; can't resend" (`noteDelivery.retryBlocked.timeline`). Only the explicit marker counts. No new state, label or button |
| 2.6 | 2026-11-24 | Labels only, no new state or action: the current turn is interrupted (中断), as the composer's button and Esc say. Stop-held group 「已随停止暂停」→「已随中断暂停」 / "Held by stop" → "Held by interrupt" (hover 「已随中断暂停：…」 / "Held by your interrupt: …"); asks-paused title 「新委托已随停止暂停」→「新委托已随中断暂停」 / "New delegations held by interrupt"; the N10 row note 「中断后结果自动开新一轮」/ "Starts a new turn after the interrupt", hover 「中断不会扣住委托的结果：它到了就会开始新的一轮。提问和状态更新仍随中断暂停，继续发送时一起放行。」 / "An interrupt doesn't hold a delegation's result: when it arrives it starts a new turn. Questions and status updates stay held until you send held items."; paused-queue title 「已暂停 · 中断后不会自动发送」. Rows of 2.0 quote the words of their time |
| 2.7 | 2026-11-25 | Labels only, no new state or action: turn = 回合 (never 轮). N10 row note 「中断后结果自动开新一轮」→「中断后，收到委托结果会开始新回合」 (en unchanged "Starts a new turn after the interrupt"), hover → 「中断不会扣住委托的结果：它到了就会开始新回合。提问和状态更新仍随中断暂停，继续发送时一起放行。」; stop-held hover 「这些不会自己开始一轮」→「这些不会自己开始回合」; 打断并发送 tip 「停下当前这一轮，马上发这条」→「中断当前回合，马上发这条」 / "Stop the current turn…" → "Interrupt the current turn and send this now" (zh-Hant from the catalog key interruptSend.oneTip; the batch tip 「中断当前回合，马上发这 {n} 条插话」); asks-paused (stop) hover → 「当前回合已中断。新委托和随中断暂停的内容会等你继续发送，已在运行的委托继续。…」 and the 继续发送 hover → 「继续发送随中断暂停的全部内容，按队列顺序处理」: they name only what the interrupt holds, since a delegation result is not held on per-item hosts (en stop → interrupt). Rows of 2.0–2.6 quote the words of their time |
| 2.8 | 2026-11-25 | Labels only, no new state or action, following the GLOSSARY section 「动作与状态」: action retryNotice 「重发通知」→「重新发送通知」; tips and meanings use 送达 (not 送到), 读入 for an agent reading (读取 for the app loading a delegation), 未发送 / 未能 (not 没发出 / 没能). N10 hover now reads 「中断不会暂停委托的结果：它到了就会开始新回合。提问和状态更新仍随中断暂停，继续发送时一起放行。」 (扣住 → 暂停). afterWork timed ⓘ (after cross-review; behaviour unchanged: the countdown inserts at the next tool call and the turn goes on): 「当前回合结束后发送。如果倒计时先结束，消息会在对方下次调用工具时插入，当前回合会继续。」 / "Sent once the current turn ends. If the countdown ends first, the message is inserted at the agent’s next tool call and the current turn goes on." passiveNote ⓘ: 开新一回合 → 开始新回合. Other en unchanged. |
| 2.9 | 2026-11-25 | Labels only, no new state or button. Yielded-wait words (section 三之二) say when: within 24 h 「约 N 分钟后继续」 / 「约 N 小时后继续」, later 「预计 {时间} 继续」, exact time on hover; past the time with no new turn 「已到时间，还未继续」 / "time reached, not continued yet" in a muted warning colour, with 「原因：…」 on hover when the host sends `continuationWait.blockedReason` (older hosts: no reason line); this replaces 即将继续. Event waits read 「等待子委托完成」 / 「等待作业完成」. The same change makes a delegation's `starting` status 「已接收」 / "Accepted" (hover 「对方已收到，还没开始」) on every surface, so 已接收 leaves the retired-words list (section 二), and state 10 reads 「等你审批」 / "Awaiting your approval" (UI term 委托审批) |
| 2.10 | 2026-11-25 | One new section 三之五, no new state: a delegation row may show the host's next step as one navigation button, 「查看结果」 / "View result" or 「查看审批」 / "View approval" (the latter only when the row has no 批准 / 拒绝 of its own). It opens the delegation's detail at the result (answer id checked; a newer version is said) or at its approval card (decided elsewhere: 「打开「审批」页」). The blocker words stay off the row, whose registered status word already says the state. Hosts without `activityLink` keep the row as before |
| 2.11 | 2026-11-25 | One new section 三之六, no new state or button: a delegation status notice row shows after its title who or what ended the delegation or failed its attempt, 「由 {who}」 / "by {who}", or 「未记录由谁」 / "not recorded by whom" when the host did not record it (never guessed as the owner); the whole sequence (failure then closure, in time order) on hover. Hosts without terminal notices keep the row as before |
| 2.12 | 2026-11-28 | Read now explains when an automatic delivery batch holds the note and why it cannot be read on its own. Unknown refusal reasons use the existing host-unavailable message. When an action fails, the notice names a detail button if the row has one, or gives the reason directly. |
| 2.13 | 2026-11-28 | Next Up shows separate reasons when a note cannot be read outside its automatic delivery batch. A replaced runtime waits for confirmation of the previous batch. A restarting runtime reports the ongoing binding check. No new actions or row states. |
| 2.14 | 2026-12-07 | Labels only, after a UI copy review. `awaitingRead` reads 「等待读入」 / "Awaiting read": the recipient has not read the message in yet, and some sources' receipts only prove that cutex accepted it. The `afterWork` countdown label and its hover say the message is sent when the turn ends, or inserted at the next tool call if the countdown ends first. The paused-queue button `paused.resume` reads 「继续发送」 / "Resume sending"; the manual insert confirmation `queue.insert.markDelivered` reads 「标记为已送达」 / "Mark as delivered". No new state or action |
| 2.15 | 2026-12-10 | New button `skipWait` 「立即插入」 / "Insert now", hover 「不等倒计时结束：对方下次调用工具时读入，当前回合继续」 / "Skip the countdown: the agent reads it at its next tool call and the current turn goes on". Shown only on `afterWork` timed rows for someone else's message or a delegation request, on a host that declares `input-skip-wait-v1` (`cutex/input/skipWait`); older hosts and rows without a countdown show nothing (no grey button). After the click the row follows the ledger to 「等待读入」. A row that is no longer waiting (`input_not_waiting`) says 「这条已不在等待，无需立即插入」 / "This is no longer waiting; nothing to insert now" and is re-read; other refusals use 「未能完成，这一行还在：{原因}」. No new state |
| 2.16 | 2026-12-13 | On a host with `incoming-review-v1`, while the session has a revert under review, the `agentPaused` row's main button became 「查看待审来信」 / "Review incoming messages" (hover 「请在待审来信中完成或取消回退。」 / "Finish or cancel the revert in Incoming review.") and opened the review panel; 「继续这个{{agent}}」 and 「继续并发送」, which the host would refuse at that point, were hidden. Once the review closes and the agent is still paused, the usual buttons return. Incoming messages alone, or held incoming delivery, do not change the pause row. Older hosts unchanged; no new state. The button words were replaced in 2.18 |
| 2.17 | 2026-12-20 | A delegation's automatic continuation that hits a provider usage limit reads 「已达到服务商用量上限」 / "Provider usage limit reached", followed by 「预计 {time} 恢复」 / "Expected to resume at {time}" or 「恢复时间未知」 / "Reset time unknown". When the host allows an early resume (`canResume`), 「立即重试」 / "Retry now" calls `cutex/ask/resume`. Ordinary turn failures and older hosts keep the previous flow |
| 2.18 | 2026-12-21 | During a revert under review the pause row's main button reads 「打开回退页」 / "Open Revert", hover 「请在回退页完成或取消回退。」 / "Finish or cancel the revert on the Revert page.". It opens the agent page at 进展 › 回退 (Progress › Revert), where incoming messages under review are handled. Display conditions and pause rules are those of 2.16 |
| 2.19 | 2026-12-22 | A pause started by a revert keeps its explanation and 「打开回退页」 above the composer, also when the queue is collapsed. Before the revert is submitted it reads 「因回退已暂停，请在回退页完成或取消回退。」 / "Paused for a revert. Open Revert to finish or cancel it."; after submission 「回退后仍处于暂停状态，请在回退页恢复。」 / "Still paused after the revert. Open Revert to resume.". Borrowed pauses and project pauses keep their existing display |
| 2.20 | 2026-12-22 | When both the agent and message sending are paused, one 「继续这个{{agent}}」 / "Resume this {{agent}}" covers both. The status line reads 「{{agent}}已暂停 · 继续后也会恢复消息发送」 / "{{Agent}} paused · resuming also restarts message delivery"; the hint 「先继续这个{{agent}}，再按顺序发送因中断而暂停的消息。」 / "Resume this {{agent}}, then send the messages held by the interruption in queue order." explains the two steps (`agentResume`, then `queueResume` on the same host and session only after the first succeeds). Specific tool-wait and pausing reasons are kept. No new state |
| 2.21 | 2026-12-27 | State 1 gains the short label 「已接收」 / "Received", shown only after a durable inbound receipt whose message identity matches and whose sequence number is valid, until the ledger or an event takes over. It means the host has saved the message; whether the agent has received it is still unconfirmed. Existing states, actions and exit rules unchanged |
| 2.22 | 2026-12-27 | When the host explicitly refuses a submission because the previous inbound message has not been handed over, and the bounded retries are used up, state 13 reads 「未发送」 / "Not sent" and keeps the original text, Resend and the local Hide action. When the outcome of an earlier delivery with the same id cannot be confirmed, the row stays in state 12 and is never resent automatically |
| 2.23 | 2026-12-28 | Condition waits and stall notices on delegation rows. A delegation waiting for a condition reads, by `waitKind`, 「等待中 · 等待命令结束 / 等待进程退出 / 等待文件出现 / 等待本机服务响应」, with 「最长到 HH:MM」 when there is a deadline. A stalled delegation reads 「{时长}没有进展，已暂停」 / "No progress for {time}; paused", followed by the notice status: 「已通知 {name} 决定」 only once the notice is delivered, without a name when the recipient is hidden, and the actual status otherwise. 「继续」 / "Resume" beside it is enabled only when the host says `canResume`; it re-reads the approval card and submits the card's revision, digest and epoch only when both the tree node and the card allow it. Without authority, or when it cannot continue, the button stays with the reason on hover. Older hosts without these fields keep the previous display |
| 2.24 | 2026-12-28 | A stalled delegation enters the handler's Next Up only when its tree node carries continuation facts, the node allows resuming (`canResume`) and the approval card allows the current viewer to approve; the words are 2.23's stall line with 「继续」. A delegation already listed in Next Up is not repeated above the composer. When the delegation summary lacks these fields the desktop reads the tree node first; hosts that cannot provide the facts keep the previous display. On such hosts 「继续」 in the delegation tree uses the approval card's decision |
| 2.25 | 2026-12-28 | Two more wait forms on delegation rows. A wait whose condition was lost (read-only `interrupted`, for example after a rollback rewrote the condition or for an unrecognised external condition) reads 「等待中 · 等待条件已丢失，将在 HH:MM 中断并唤醒」, or 「到时限会中断并唤醒」 without a deadline; an unknown wait kind reads 「等待中 · 等待其他条件」. The interface never offers `interrupted` as a choice. The stall row's 「继续」 approves only the approval card the row was drawn from (same id, revision and digest); if the card changed it does not submit, says so and re-reads. Tree nodes are read only from hosts that declare `delegation-continuation-conditions-v1`, so older hosts get no extra requests |
| 2.26 | 2026-12-28 | A lost-condition wait whose deadline has already passed (the host wakes it immediately) reads 「等待中 · 等待条件已丢失，即将中断并唤醒」 instead of showing a past time. No new state |
