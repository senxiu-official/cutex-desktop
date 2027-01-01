// Variants topic 「设计语言样例」 (docs/ui, pilot 2026-12-13): the rules of docs/ui/button.md, item-with-actions.md and
// status-line.md, quick-bar-trigger.md drawn with the real components, light and dark (`?topic=uilang&theme=light`). Static: no store, no
// real data — pair it with a screenshot of the real module before a merge.
import { CORE_NAME } from "../../../shared/brand";
import { useState, type ReactNode } from "react";
import { Inbox, Pause, Trash2 } from "lucide-react";
import { Avatar } from "../components/Avatar";
import { ArmedButton } from "../components/ArmedButton";
import { BubbleHead } from "../components/BubbleHead";
import { Button, IconBtn, btn, btnFace, btnShape, type ButtonDanger, type ButtonVariant } from "../components/Button";
import { InfoMark } from "../components/InfoMark";
import { ReasonButton } from "../components/ReasonButton";
import { CountBadge, Tag } from "../components/Tag";
import { OverlayKey } from "../components/OverlayKey";
import { GutterChipTrigger } from "../components/gutter/GutterChipTrigger";
import { Icon } from "@cutex-desktop/ui-icons";
import { DialogShell } from "../components/DialogShell";
import { DIALOG_TITLE, dialogPanel } from "../lib/dialogShell";
import { ChoiceCard, ChoiceGroup } from "../components/ChoiceCard";
import { PageEmpty } from "../components/Page";
import { ReadIssueLine } from "../components/ReadIssueLine";
import { Banner, ErrorNote, Loading, Segmented, Select } from "../components/settings/Form";

function Block({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="mt-6" data-ui-sample={title}>
      <h2 className="text-title">{title}</h2>
      {note && <p className="mt-0.5 text-meta text-subtle">{note}</p>}
      <div className="mt-3 rounded-card border border-border bg-background p-4">{children}</div>
    </section>
  );
}

const VARIANTS: ButtonVariant[] = ["primary", "secondary", "ghost"];
const DANGERS: { danger: ButtonDanger; label: string }[] = [{ danger: false, label: "普通" }, { danger: true, label: "danger" }, { danger: "hover", label: "danger=\"hover\"" }];

function Buttons() {
  const [log, setLog] = useState("");
  return (
    <>
      <table className="text-meta" data-ui-buttons="">
        <thead><tr><th className="pr-4 text-left font-medium text-subtle" />{DANGERS.map((d) => <th key={d.label} className="px-2 pb-2 text-left font-medium text-subtle">{d.label}</th>)}</tr></thead>
        <tbody>
          {VARIANTS.map((variant) => (
            <tr key={variant}>
              <td className="pr-4 text-subtle">{variant}</td>
              {DANGERS.map(({ danger, label }) => (
                <td key={label} className="px-2 py-1">
                  <span className="flex items-center gap-1.5">
                    <Button variant={variant} danger={danger} data-face={`${variant}-${String(danger)}`}>{danger === true ? "删除" : "保存"}</Button>
                    <Button variant={variant} danger={danger} size="sm">{danger === true ? "放弃" : "放行…"}</Button>
                    <IconBtn variant={variant} danger={danger} size="sm" label="删除"><Trash2 size={14} /></IconBtn>
                  </span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-4 flex flex-wrap items-center gap-3 text-meta text-subtle">
        <span className="flex items-center gap-1.5"><Button disabled>忙碌中</Button> 短暂忙碌：原生 disabled</span>
        <span className="flex items-center gap-1.5">
          <ReasonButton data-ui-blocked="" reason="先勾选要删除的智能体" onBlocked={() => setLog("onBlocked：把焦点移到全选框")} onClick={() => setLog("不该执行")} className={btn({ danger: true })}>删除</ReasonButton>
          被阻塞：可聚焦，悬停 / 聚焦读原因
        </span>
        <span className="flex items-center gap-1.5">
          <ArmedButton shape={btnShape()} idle={btnFace({ danger: true })} hint="再点一次删除" onConfirm={() => setLog("已删除（示例）")}>删除</ArmedButton>
          就地确认（013）
        </span>
      </div>
      {log && <p className="mt-2 text-meta text-muted" role="status">{log}</p>}
    </>
  );
}

function Letter({ name, kind, time, children, actions }: { name: string; kind: string; time: string; children: ReactNode; actions: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 py-3" data-ui-item="">
      <div className="flex w-fit max-w-full flex-col gap-1.5">
        <BubbleHead avatar={<Avatar name={name} seed={name} size={16} />} name={<span className="truncate">{name}</span>} labels={[<Tag>{kind}</Tag>, <span className="tabular-nums">{time}</span>]} />
        <div className="w-fit max-w-full self-start rounded-2xl border border-border bg-peer px-4 py-2 text-ui whitespace-pre-wrap">{children}</div>
        <div className="flex flex-wrap justify-end gap-1.5">{actions}</div>
      </div>
    </div>
  );
}

function Items({ narrow = false }: { narrow?: boolean }) {
  const [editing, setEditing] = useState(false);
  return (
    <div className={`${narrow ? "w-72" : "w-[26rem]"} rounded-inner bg-surface px-3`}>
      <Letter name="B" kind="委托结果" time="22:07" actions={editing ? <>
        <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>取消</Button>
        <Button size="sm" variant="primary">放行</Button>
      </> : <>
        <Button size="sm" variant="ghost" danger>放弃</Button>
        <Button size="sm" onClick={() => setEditing(true)}>放行…</Button>
      </>}>
        {"校对接口\n已核对接口。旧版返回值缺少状态字段，建议补充默认值。"}
      </Letter>
      {editing && <label className="-mt-1 block pb-3 text-meta text-muted">附言（可选）<textarea autoFocus rows={2} className="mt-1 block w-full resize-y rounded-ctl border border-border bg-background px-2 py-1.5 text-ui text-foreground" /></label>}
      <Letter name="C" kind="留言" time="22:08" actions={<>
        <Button size="sm" variant="ghost" danger>放弃</Button>
        <ReasonButton reason="原文已不在主机上，无法放行" className={btn({ size: "sm" })}>放行…</ReasonButton>
      </>}>
        测试清单已整理，尚未运行测试。
      </Letter>
      <Letter name="未提供发件人" kind="通知" time="22:09" actions={<span className="flex items-center gap-1"><Tag>已进上下文</Tag><InfoMark text="这条已经进入上下文，没有可做的操作" /></span>}>
        第 58 轮的系统通知已进入上下文。
      </Letter>
      <Letter name="D" kind="委托结果" time="22:10" actions={<Tag>其他状态（retired_foo）</Tag>}>
        后端发来未知状态时，友好说明旁写出原始代码。
      </Letter>
    </div>
  );
}

function StatusLines() {
  // docs/ui status-line §6: the pause row is the registered control (Next Up 2.16); the incoming entry is its own line,
  // hidden while the pause row already offers 查看待审来信.
  return (
    <div className="flex flex-col gap-3">
      <div className="w-[30rem] rounded-inner bg-surface px-2 py-1" data-ui-status="paused">
        <div className="flex h-6 min-w-0 items-center gap-1.5 text-caption/[inherit] text-warn-text">
          <Pause size={12} aria-hidden className="shrink-0" />
          <span className="min-w-0 flex-1 truncate">智能体已暂停 · 消息和委托排队等待</span>
          <Button size="sm">查看待审来信</Button>
        </div>
      </div>
      <div className="w-[30rem] rounded-inner bg-surface px-2 py-1" data-ui-status="pending">
        <div className="flex h-6 min-w-0 items-center gap-1.5 text-caption/[inherit] text-warn-text">
          <Inbox size={12} aria-hidden className="shrink-0" />
          <span className="shrink-0">待审来信</span>
          <CountBadge count={3} />
          <span className="min-w-0 truncate">· 收件暂缓 · B</span>
        </div>
      </div>
      <div className="w-[30rem] rounded-inner bg-surface px-2 py-1" data-ui-status="info">
        <div className="flex h-6 min-w-0 items-center gap-1.5 text-caption/[inherit] text-muted">
          <Inbox size={12} aria-hidden className="shrink-0" />
          <span className="shrink-0">待审来信</span>
          <span className="min-w-0 truncate">· 收件暂缓 · 全部发件人</span>
        </div>
      </div>
      <div className="w-60 rounded-inner bg-surface px-2 py-1" data-ui-status="narrow">
        <div className="flex h-6 min-w-0 items-center gap-1.5 text-caption/[inherit] text-warn-text">
          <Pause size={12} aria-hidden className="shrink-0" />
          <span className="min-w-0 flex-1 truncate">智能体已暂停 · 消息和委托排队等待</span>
          <Button size="sm">继续</Button>
        </div>
      </div>
    </div>
  );
}

function QuickBarTriggers() {
  const [open, setOpen] = useState<string | null>("notes");
  const toggle = (id: string) => () => setOpen((o) => (o === id ? null : id));
  return (
    <div className="flex items-center gap-1">
      <GutterChipTrigger open={open === "vars"} toggle={toggle("vars")} label="变量" icon={<Icon name="options" size="sm" />} count={3} active tip={"主人变量 · 对本智能体生效 3 项\nstyle = 详细"} />
      <GutterChipTrigger open={open === "notes"} toggle={toggle("notes")} label="备忘" icon={<Icon name="notes" size="sm" />} count={2} />
      <GutterChipTrigger open={open === "bookmarks"} toggle={toggle("bookmarks")} label="书签" icon={<Icon name="bookmark" size="sm" />} />
    </div>
  );
}

function ConfirmBody({ onDone }: { onDone?: () => void }) {
  return (
    <>
      <h2 className={DIALOG_TITLE}>删除 3 个产物？</h2>
      <p className="mt-2 text-ui text-muted">删除后无法恢复。正在引用它们的消息会显示「已删除」。</p>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" autoFocus={!!onDone} onClick={onDone}>取消</Button>
        <Button variant="primary" danger onClick={onDone}>删除</Button>
      </div>
    </>
  );
}

function Dialogs() {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-wrap items-start gap-4">
      <div className={dialogPanel({ width: "sm", className: "p-4" })}><ConfirmBody /></div>
      <Button onClick={() => setOpen(true)}>打开对话框</Button>
      {/* The caller handles Esc (docs/ui/dialog.md): the shell only cancels on a press on the scrim. */}
      {open && (
        <DialogShell onDismiss={() => setOpen(false)} onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); setOpen(false); } }} aria-label="删除 3 个产物？">
          <ConfirmBody onDone={() => setOpen(false)} />
        </DialogShell>
      )}
    </div>
  );
}

/** docs/ui/choice-controls.md: a dropdown, a segmented control, choice cards (one blocked, the chosen one with its detail). */
function Choices() {
  const [card, setCard] = useState("local");
  const [kind, setKind] = useState("all");
  const [layout, setLayout] = useState("time");
  return (
    <div className="flex max-w-xl flex-col gap-4">
      <div className="flex flex-wrap items-center gap-1.5">
        <Select size="sm" width="w-auto" label="类型" value={kind} onChange={setKind} options={[{ value: "all", label: "全部类型" }, { value: "delegations", label: "委托" }, { value: "results", label: "结果" }]} />
        <Tag data-tip="这台主机的搜索还不能按时间筛选">任意时间</Tag>
        <span className="ml-auto" />
        <Segmented label="排列" value={layout} onChange={setLayout} options={[{ value: "time", label: "按时间" }, { value: "agent", label: "按智能体" }]} />
      </div>
      <ChoiceGroup label="连接到" className="grid grid-cols-3 gap-1.5">
        <ChoiceCard checked={card === "local"} onClick={() => setCard("local")} label="这台电脑" hint={`${CORE_NAME} 在本机运行`} />
        <ChoiceCard checked={card === "ssh"} onClick={() => setCard("ssh")} label="SSH 远程" hint="填主机地址和用户名" />
        <ChoiceCard checked={false} reason="先在设置里导入令牌文件" label="令牌" hint="用导出的令牌连接" />
      </ChoiceGroup>
      <ChoiceGroup label="你想用什么" className="flex flex-col gap-1.5">
        <ChoiceCard checked={card !== "b"} onClick={() => setCard("local")} label="ChatGPT 账号" hint="用订阅登录" trailing={<Tag tone="ok">可以用</Tag>} detail={<p className="text-meta text-muted">选中后这里写下一步。</p>} />
        <ChoiceCard checked={card === "b"} onClick={() => setCard("b")} label="API 密钥" hint="按用量付费" trailing={<Tag tone="attention">需安装 · 42 MB</Tag>} />
      </ChoiceGroup>
    </div>
  );
}

/** docs/ui/states.md: loading rows, a page with nothing, a read to retry, a failed action, page notes. */
function States() {
  return (
    <div className="grid max-w-3xl grid-cols-2 gap-4">
      <div className="rounded-inner border border-border p-2"><Loading rows={2} /></div>
      <div className="rounded-inner border border-border"><PageEmpty hint="主机上有复制记录后会显示在这里" action={<Button size="sm" variant="ghost">清除筛选</Button>}>还没有远程副本</PageEmpty></div>
      <div className="flex flex-col gap-2">
        <ReadIssueLine issue={{ code: "agenda_forbidden", detail: "议程读不出（agenda_forbidden）", retrying: false }} retryingText="" failedText="议程读不出（agenda_forbidden）" onReload={() => {}} />
        <ErrorNote>创建失败：目录已存在</ErrorNote>
      </div>
      <div className="flex flex-col gap-2">
        <Banner tone="warn">这个项目还没有项目目录，成员无法开始工作。</Banner>
        <Banner tone="info" actions={<button type="button" className="text-accent hover:underline">查看</button>}>主管轮换进行中</Banner>
      </div>
    </div>
  );
}

export function UiLanguageTopic() {
  return (
    <div data-ui-language="">
      <p className="mt-4 text-meta text-subtle">规则见 docs/ui/。全部用应用里的真组件；静态示例，不连主机。「试行」规则以页面为准，复审可改。</p>
      <Block title="按钮" note="三种外观 × 普通 / 危险 / 悬停变红；每个状态只有一个文字色（test/buttonFace）。">
        <Buttons />
      </Block>
      <Block title="带操作的条目" note="类型 Tag 在头部；动作贴正文下方右缘；条目间只用间距；已处理换成结果 Tag；暂时不能做的保留灰按钮和原因。">
        <div className="flex flex-wrap items-start gap-6"><Items /><Items narrow /></div>
      </Block>
      <Block title="状态行" note="一件事一行一个入口；只有要主人动手时用注意色；窄时先截断原因，动作和数量不截断。">
        <StatusLines />
      </Block>
      <Block title="快捷栏触发按钮" note="试行：14 px 图标、中性计数（0 不显示）、data-tip；打开时中性选中底色，有生效项时前景色。">
        <QuickBarTriggers />
      </Block>
      <Block title="对话框" note="外框统一：离顶 10vh，宽度档 sm/md/lg/xl，圆角 20、e3；点遮罩即取消，关闭后焦点回到打开它的按钮（docs/ui/dialog.md，试行）。">
        <Dialogs />
      </Block>
      <Block title="选择" note="几项短选择用下拉（工具栏里 size=sm）；2–4 个并列视图用分段；每项要一行说明的用单选卡片，选中的下一步放在卡片框里（docs/ui/choice-controls.md，试行）。">
        <Choices />
      </Block>
      <Block title="加载、空、错误" note="加载用骨架行；整页为空居中一句话、可加一个小按钮，不放图标；读不出写原因和代码并给「重新加载」；页面提示用 Banner（docs/ui/states.md，试行）。">
        <States />
      </Block>
      <Block title="按键信息层" note="数字切换当前 Shelf 的页面，字母跳转。未读和待审用注意色。">
        <div className="flex items-center gap-2 text-meta">
          <OverlayKey value="A" />Eva
          <OverlayKey value="2" />委托
          <span className="text-muted">1 个标签</span>
          <span className="text-warn-text">待审 2</span>
        </div>
      </Block>
    </div>
  );
}
