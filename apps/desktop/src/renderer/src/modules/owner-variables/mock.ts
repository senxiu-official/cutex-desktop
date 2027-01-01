// 主人变量 in the mock preview: the host has `ownerVariables`; the whole host is off, project `desktop` is on. Four
// variables: extra_checks (是 / 否; 否 for the host, 是 for desktop until the end of today), report_style (单选; Alden has
// his own 详细), release_window (是 / 否; cleared for desktop, hiding the host's 是) and nightly_build (set for the host,
// expired for desktop). Alden has two reminders not received yet (shown in his timeline by their time).
// Writes check the revision like cutex and answer with the whole store; a set with notify queues a reminder for each agent
// in scope and sends the host's cue. `?noownervariables`: the host lacks the capability (nothing shows); `?ownervariablesoff`:
// on nowhere. `?ownervariablescount=N`: only the first N variables (N ≤ 4), or 16 more (N > 4: up to 20; some set for
// the host or the project, some 未设置, one cleared, one expired) to see a long list.
import {
  OWNER_VARIABLE_NOTICE_EVENT, OWNER_VARIABLES_FEATURE, sameOwnerVariableScope,
  type OwnerVariableNotice, type OwnerVariableRecord, type OwnerVariablesView, type OwnerVariableScope,
} from "@cutex-desktop/cutex-client/ownerVariables";
import type { DesktopApi, JobResult } from "../../../../shared/ipc";
import type { ModuleMock } from "../../dev/mockTypes";

const params = new URLSearchParams(typeof location === "undefined" ? "" : location.search);
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const endOfToday = () => { const d = new Date(); d.setHours(23, 59, 59, 999); return d.toISOString(); };

type Extra = [key: string, name: string, options: string[], at: "global" | "project" | null, value: OwnerVariableRecord["value"], expired?: boolean];
/** The extra variables of `?ownervariablescount` above 4 (options [] = 是 / 否). */
const EXTRA: Extra[] = [
  ["auto_merge", "自动合入", [], "global", true], ["ask_before_push", "推送前询问", [], "project", true],
  ["test_depth", "测试深度", ["快速", "标准", "完整"], "global", "标准"], ["screenshot_theme", "截图主题", ["亮色", "暗色", "两者"], "project", "两者"],
  ["use_gpu", "允许用 GPU", [], null, null], ["quiet_hours", "安静时段不打扰", [], "global", true],
  ["reply_language", "回复语言", ["中文", "English"], "global", "中文"], ["review_level", "复审强度", ["轻", "中", "重"], null, null],
  ["allow_deps", "允许新增依赖", [], "project", null], ["big_refactor", "允许大范围重构", [], null, null],
  ["log_level", "日志详略", ["少", "多"], null, null], ["notify_owner", "完成后通知主人", [], "global", true],
  ["remote_ok", "可用 Remote", [], "project", false], ["doc_update", "同步更新文档", [], null, null],
  ["perf_budget", "性能预算检查", [], "global", true, true], ["mobile_check", "顺带测手机端", [], null, null],
];

function seed(): OwnerVariablesView {
  const view = seedBase();
  const n = Number(params.get("ownervariablescount") ?? NaN);
  if (!Number.isFinite(n)) return view;
  if (n <= view.definitions.length) {
    const keep = new Set(view.definitions.slice(0, Math.max(0, n)).map((d) => d.key));
    return { ...view, definitions: view.definitions.filter((d) => keep.has(d.key)), values: view.values.filter((v) => keep.has(v.key)) };
  }
  const extra = EXTRA.slice(0, n - view.definitions.length);
  const desktop: OwnerVariableScope = { kind: "project", projectId: "desktop" };
  return {
    ...view,
    definitions: [...view.definitions, ...extra.map(([key, name, options]) => ({ key, name, description: `「${name}」的说明（mock）。`, type: options.length ? "enum" as const : "boolean" as const, options }))],
    values: [...view.values, ...extra.flatMap(([key, , , at, value, expired], i): OwnerVariableRecord[] => at
      ? [{ key, scope: at === "global" ? { kind: "global" } : desktop, value, expiresAt: expired ? ago(60) : null, updatedAt: ago(100 + i), revision: 1 }]
      : [])],
  };
}

function seedBase(): OwnerVariablesView {
  const rec = (key: string, scope: OwnerVariableScope, value: OwnerVariableRecord["value"], revision: number, expiresAt: string | null = null): OwnerVariableRecord => ({ key, scope, value, expiresAt, updatedAt: ago(200 - revision * 10), revision });
  const desktop: OwnerVariableScope = { kind: "project", projectId: "desktop" };
  return {
    revision: 11,
    enabled: false,
    // ?ownervariablesoff: on nowhere (no value in effect; the conversation panel offers its switch).
    enabledProjectIds: params.has("ownervariablesoff") ? [] : ["desktop"],
    definitions: [
      { key: "extra_checks", name: "加跑兼容性检查", description: "为「是」时，在常规验收之外加跑耗时的兼容性检查；为「否」时跳过，不再为此追问。", type: "boolean", options: [] },
      { key: "report_style", name: "报告详略", description: "交付报告的写法：简短只列结论和路径，详细附测试命令和截图。", type: "enum", options: ["简短", "详细", "中英双语"] },
      { key: "release_window", name: "允许当天发布", description: "为「是」时，验收通过后可以当天提交发布申请。", type: "boolean", options: [] },
      { key: "nightly_build", name: "夜间构建", description: "为「是」时，可以在夜间排队完整构建。", type: "boolean", options: [] },
    ],
    values: [
      rec("extra_checks", { kind: "global" }, false, 4),
      rec("extra_checks", desktop, true, 9, endOfToday()),
      rec("report_style", { kind: "global" }, "简短", 5),
      rec("report_style", { kind: "agent", sessionId: "alden", projectId: "desktop" }, "详细", 10),
      rec("release_window", { kind: "global" }, true, 6),
      rec("release_window", desktop, null, 8),
      rec("nightly_build", { kind: "global" }, true, 7),
      rec("nightly_build", desktop, false, 3, ago(30)),
    ],
  };
}

const text = (key: string) => `Owner variable \`${key}\` was set. Read it with owner_variable before relying on it.`;
/** Alden's reminders (a received one is cutex's row: the timeline gallery shows it). */
const seedNotices = (): OwnerVariableNotice[] => [
  { id: "owner-variable-7b1e", sessionId: "alden", key: "extra_checks", at: ago(3), text: text("extra_checks") },
  { id: "owner-variable-2c9a", sessionId: "alden", key: "report_style", at: ago(90), text: text("report_style") },
];

/** The mock's agents and their projects (dev/mockBridge hostRows). */
const PROJECT_OF: Readonly<Record<string, string | null>> = { eva: "desktop", alden: "desktop", mika: "desktop", rei: "desktop", sora: "desktop", lead: "desktop", helper: "desktop", wave: "waveline", scratch: null };

export const mock: ModuleMock = {
  features: { new: params.has("noownervariables") ? [] : [OWNER_VARIABLES_FEATURE] },
  api(core) {
    let view = seed();
    const notices = seedNotices();
    /** Deleted variables kept for 撤销, by `key@deletedRevision`. */
    const deleted = new Map<string, { def: OwnerVariablesView["definitions"][number]; values: OwnerVariableRecord[] }>();
    const ok = (): JobResult<OwnerVariablesView> => ({ ok: true, value: structuredClone(view) });
    const conflict = (expected: number): JobResult<never> | null => (expected !== view.revision ? { ok: false, code: "owner_variable_revision_conflict", message: "Owner variables changed. Read the latest revision." } : null);
    const invalid = (message: string): JobResult<never> => ({ ok: false, code: "invalid_owner_variable", message });
    const api: Partial<DesktopApi> = {
      async ownerVariables() {
        return ok();
      },
      async ownerVariablesSettings(patch) {
        const c = conflict(patch.expectedRevision);
        if (c) return c;
        const ids = new Set(view.enabledProjectIds);
        if (patch.projectId === undefined) view = { ...view, enabled: patch.enabled };
        else { if (patch.enabled) ids.add(patch.projectId); else ids.delete(patch.projectId); view = { ...view, enabledProjectIds: [...ids].sort() }; }
        view = { ...view, revision: view.revision + 1 };
        return ok();
      },
      async ownerVariableDefine(def) {
        const c = conflict(def.expectedRevision);
        if (c) return c;
        if (view.definitions.some((d) => d.key === def.key)) return invalid("This variable key already exists.");
        view = { ...view, revision: view.revision + 1, definitions: [...view.definitions, { key: def.key, name: def.name, description: def.description, type: def.type, options: def.type === "enum" ? [...(def.options ?? [])] : [] }] };
        return ok();
      },
      async ownerVariableEdit(key, e) {
        const c = conflict(e.expectedRevision);
        if (c) return c;
        const def = view.definitions.find((d) => d.key === key);
        if (!def) return { ok: false, code: "owner_variable_not_found", message: "Variable or scope was not found." };
        if (e.options) {
          const uses = view.values.filter((v) => v.key === key && typeof v.value === "string" && !e.options!.includes(v.value)).map((v) => ({ option: v.value as string, scope: v.scope }));
          if (uses.length) return { ok: false, code: "owner_variable_option_in_use", message: "Options are still used by saved values.", details: { uses, truncated: false } };
        }
        view = { ...view, revision: view.revision + 1, definitions: view.definitions.map((d) => (d.key === key ? { ...d, ...(e.name !== undefined ? { name: e.name } : {}), ...(e.description !== undefined ? { description: e.description } : {}), ...(e.options ? { options: [...e.options] } : {}) } : d)) };
        return ok();
      },
      async ownerVariableDelete(key, expectedRevision) {
        const c = conflict(expectedRevision);
        if (c) return c;
        const def = view.definitions.find((d) => d.key === key);
        if (!def) return { ok: false, code: "owner_variable_not_found", message: "Variable or scope was not found." };
        const revision = view.revision + 1;
        deleted.set(`${key}@${revision}`, { def, values: view.values.filter((v) => v.key === key) });
        view = { ...view, revision, definitions: view.definitions.filter((d) => d.key !== key), values: view.values.filter((v) => v.key !== key) };
        return ok();
      },
      async ownerVariableRestore(key, r) {
        const c = conflict(r.expectedRevision);
        if (c) return c;
        const gone = deleted.get(`${key}@${r.deletedRevision}`);
        if (!gone || view.definitions.some((d) => d.key === key)) return { ok: false, code: "owner_variable_revision_conflict", message: "Owner variables changed. Read the latest revision." };
        deleted.delete(`${key}@${r.deletedRevision}`);
        view = { ...view, revision: view.revision + 1, definitions: [...view.definitions, gone.def], values: [...view.values, ...gone.values] };
        return ok();
      },
      async ownerVariableWrite(w) {
        const c = conflict(w.expectedRevision);
        if (c) return c;
        const def = view.definitions.find((d) => d.key === w.key);
        if (!def) return { ok: false, code: "owner_variable_not_found", message: "Variable or scope was not found." };
        if (w.action === "set" && (def.type === "boolean" ? typeof w.value !== "boolean" : !def.options.includes(w.value as string))) return invalid("Value does not match the variable type.");
        const rest = view.values.filter((v) => !(v.key === w.key && sameOwnerVariableScope(v.scope, w.scope)));
        const revision = view.revision + 1;
        const record: OwnerVariableRecord | null = w.action === "inherit" ? null : { key: w.key, scope: w.scope, value: w.action === "set" ? w.value : null, expiresAt: w.action === "set" ? w.expiresAt ?? null : null, updatedAt: new Date().toISOString(), revision };
        view = { ...view, revision, values: record ? [...rest, record] : rest };
        if (w.action === "set" && w.notify) {
          const inScope = Object.entries(PROJECT_OF).filter(([session, project]) => {
            const on = view.enabled || (!!project && view.enabledProjectIds.includes(project));
            const s = w.scope;
            return on && (s.kind === "global" || (s.kind === "project" ? s.projectId === project : s.sessionId === session));
          });
          for (const [sessionId] of inScope) {
            const notice = { id: `owner-variable-${Math.random().toString(16).slice(2, 10)}`, sessionId, key: w.key, at: new Date().toISOString(), text: text(w.key) };
            notices.unshift(notice);
            core.emitHost(OWNER_VARIABLE_NOTICE_EVENT, { ...notice });
          }
        }
        return ok();
      },
      async ownerVariableNotices(sessionId) {
        return { ok: true, value: { items: notices.filter((n) => n.sessionId === sessionId), nextBefore: null } };
      },
    };
    return api;
  },
};
