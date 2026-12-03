// Preview of the shared icon vocabulary (@cutex-desktop/ui-icons): every meaning at every size tier, with the text
// baseline check. Mock preview only: /icon-table.html?theme=light|dark
import { createRoot } from "react-dom/client";
import { EVENT_ICONS, FAMILIES, FAMILY_ALTERNATIVES, ICON_GROUPS, ICON_SIZE, Icon, type IconName, type IconSize } from "@cutex-desktop/ui-icons";
import type { LucideIcon } from "lucide-react";
import { AgentIcon, StandaloneAgentsIcon } from "../components/AgentIcons";
import "../styles.css";

const params = new URLSearchParams(location.search);
document.documentElement.dataset.theme = params.get("theme") === "dark" ? "dark" : "light";

const GROUP_TITLE: Record<keyof typeof ICON_GROUPS, string> = { actions: "操作", disclosure: "展开 / 方向", states: "状态", collections: "单项 / 集合", areas: "其他对象与区域" };
const FAMILY_TITLE: Record<keyof typeof FAMILIES, [string, string]> = {
  artifact: ["成果", "成果库"], service: ["服务", "所有服务"], project: ["项目", "全部项目"], delegation: ["委托", "委托列表"],
  member: ["成员", "成员列表"], note: ["备忘", "备忘列表"], memory: ["记忆", "记忆库"],
};
const HOW: Record<string, string> = { lucide: "lucide 复数", stack: "叠层", frame: "加框" };

function Pair({ one, all, label, pick }: { one: LucideIcon; all: LucideIcon; label: string; pick?: boolean }) {
  return (
    <div className={`flex items-center gap-2 rounded-md px-2 py-1.5 ${pick ? "bg-accent/10 ring-1 ring-accent/40" : ""}`}>
      <Icon icon={one} size="md" /><span className="text-subtle">→</span><Icon icon={all} size="md" />
      <span className="mx-1 h-4 w-px bg-border" />
      <Icon icon={one} size="xl" /><Icon icon={all} size="xl" />
      <span className="ml-1 text-caption text-muted">{label}</span>
    </div>
  );
}

function Families() {
  return (
    <section className="mb-6 rounded-lg border border-border p-3" data-icon-families="">
      <h2 className="mb-2 text-meta font-semibold">单项 ↔ 集合（同一家族；高亮 = 推荐，其余为备选）</h2>
      <div className="grid gap-x-6 gap-y-1" style={{ gridTemplateColumns: "7rem auto auto auto" }}>
        {(Object.keys(FAMILIES) as (keyof typeof FAMILIES)[]).map((k) => (
          <div key={k} className="contents">
            <div className="self-center text-ui">{FAMILY_TITLE[k][0]} ↔ {FAMILY_TITLE[k][1]}</div>
            <Pair one={FAMILIES[k].one} all={FAMILIES[k].all} label={HOW[FAMILIES[k].how]!} pick />
            {FAMILY_ALTERNATIVES[k].map((a) => <Pair key={a.label} one={a.one} all={a.all} label={a.label} />)}
            {FAMILY_ALTERNATIVES[k].length < 2 && <div />}
          </div>
        ))}
        <div className="self-center text-ui">{"智能体 ↔ 智能体列表"}</div>
        <Pair one={AgentIcon as unknown as LucideIcon} all={StandaloneAgentsIcon as unknown as LucideIcon} label="应用自绘（第 5 批核对）" />
        <div /><div />
      </div>
    </section>
  );
}
const TIERS = Object.keys(ICON_SIZE) as IconSize[];

function Row({ name }: { name: IconName }) {
  return (
    <div className="flex items-center gap-3 border-b border-border py-0.5 text-ui">
      <code className="w-28 shrink-0 truncate text-meta text-muted">{name}</code>
      {TIERS.map((s) => <span key={s} className="flex w-8 justify-center"><Icon name={name} size={s} /></span>)}
    </div>
  );
}

function Preview() {
  return (
    <div className="mx-auto max-w-[1360px] p-6" data-icon-table="">
      <h1 className="text-lg font-semibold">图标表 · @cutex-desktop/ui-icons</h1>
      <p className="mb-4 text-meta text-muted">尺寸档 {TIERS.map((s) => `${s} ${ICON_SIZE[s]}`).join(" · ")} · 线宽统一 2（随尺寸缩放）</p>
      <div className="mb-5 rounded-lg border border-border p-3 text-ui">
        <div className="mb-1 text-meta text-muted">与文字基线对齐（inline）</div>
        <p>委托 <Icon name="delegation" inline /> 给 Rei · 成果 <Icon name="artifacts" inline /> 3 · 记忆 <Icon name="memory" inline /> 需处理 · <Icon name="checked" inline /> 已完成 · <Icon name="warning" inline className="text-warn" /> 2 条待批</p>
      </div>
      <Families />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", columnGap: 32, alignItems: "start" }}>
        {(Object.keys(ICON_GROUPS) as (keyof typeof ICON_GROUPS)[]).map((g) => (
          <section key={g} className="mb-5" style={g === "actions" ? { gridRow: "span 2" } : undefined}>
            <h2 className="mb-1 flex items-center gap-3 text-meta font-semibold">
              <span className="w-28">{GROUP_TITLE[g]}</span>
              {TIERS.map((s) => <span key={s} className="w-8 text-center text-caption text-subtle">{ICON_SIZE[s]}</span>)}
            </h2>
            {(Object.keys(ICON_GROUPS[g]) as IconName[]).map((n) => <Row key={n} name={n} />)}
          </section>
        ))}
        <section className="mb-5">
          <h2 className="mb-1 text-meta font-semibold">事件（历史 / 接下来 / 通知）</h2>
          {Object.entries(EVENT_ICONS).map(([k, I]) => (
            <div key={k} className="flex items-center gap-3 border-b border-border py-0.5"><code className="w-28 text-meta text-muted">{k}</code><Icon icon={I} size="md" /></div>
          ))}
        </section>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Preview />);
