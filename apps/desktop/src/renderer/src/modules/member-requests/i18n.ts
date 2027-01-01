// Module `member-requests` (成员请示): the requests part of 项目 › 委托 and the trial switch in 项目 › 设置. The Director's
// reply in a member's conversation is the host's own row (components/SystemNoticeRows, i18n/zh-CN memberRequestReply.*).
export const zhCN = {
  "member-requests.title": "成员请示",
  "member-requests.description": "项目成员（包括{{operator}}）向{{director}}请示决定、人员安排或协助，而不是给{{director}}发委托。{{director}}可以答复、拒绝、要求补充或接受协调。按项目开启，开关保存在项目所在主机。",
  "member-requests.tab": "成员请示",
  "member-requests.filter.pending": "待处理",
  "member-requests.filter.all": "全部",
  "member-requests.loading": "正在读取…",
  "member-requests.error": "无法读取成员请示：{message}",
  "member-requests.empty.pending": "没有待处理的请示",
  "member-requests.empty.all": "还没有请示",
  "member-requests.more": "加载更多",
  "member-requests.director": "现任{{director}}：{name}（任期 {epoch}）",
  "member-requests.noDirector": "本项目暂无{{director}}；成员无法提交新的请示",
  "member-requests.trialOff": "本项目未开启请示试行。已登记的请示仍可处理完毕。",
  "member-requests.from": "{name} 请示",
  "member-requests.delegation": "关联委托",
  "member-requests.reply": "{{director}} {name} · 任期 {epoch}",
  "member-requests.earlier": "此前的答复（{n}）",
  "member-requests.supplement": "{name} 的补充（第 {n} 条）",
  "member-requests.revision": "第 {n} 版",
  "member-requests.kind.decision": "决定",
  "member-requests.kind.staffing": "人员安排",
  "member-requests.kind.assistance": "协助",
  "member-requests.state.pending": "待答复",
  "member-requests.state.needsDetails": "待补充",
  "member-requests.state.coordinating": "协调中",
  "member-requests.state.answered": "已答复",
  "member-requests.state.declined": "已拒绝",
  "member-requests.state.withdrawn": "已撤回",
  "member-requests.switch.title": "成员请示（试行）",
  "member-requests.switch.label": "成员改用请示联系{{director}}",
  "member-requests.switch.info": "开启后，本项目成员（包括{{operator}}）不能再给{{director}}发委托，改用请示：{{director}}可以答复、拒绝、要求补充或接受协调，请示不进入委托队列。关闭后恢复原来的委托规则，已登记的请示保留并可处理完毕。开关保存在项目所在主机，只有{{owner}}能修改。",
  "member-requests.switch.on": "已开启",
  "member-requests.switch.off": "已关闭",
  "member-requests.switch.unknown": "状态未知（{code}）",
  "member-requests.actionFailed": "未能修改：{message}",
};

declare module "../i18nCatalog" {
  interface ModuleMessages extends Messages {}
}
type Messages = typeof zhCN;
