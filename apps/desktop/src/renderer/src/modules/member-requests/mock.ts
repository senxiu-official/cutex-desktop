// 成员请示 in the mock preview: the host has `project-member-requests`; project `desktop` (Director Eva, term 3) has the trial
// on and a few requests in each state, one with earlier replies, one linked to a delegation, one in a state this version
// does not know (its raw code shows). Other projects: trial off, nothing yet. Switching writes back here and sends the
// host's change cue. `?nomemberrequests`: the host lacks the capability (no part, no switch).
import { MEMBER_REQUEST_CHANGED_EVENT, MEMBER_REQUESTS_FEATURE, OPEN_MEMBER_REQUEST_STATES, type MemberRequest, type MemberRequestPage, type MemberRequestSettings } from "@cutex-desktop/cutex-client/memberRequests";
import type { DesktopApi, JobResult } from "../../../../shared/ipc";
import type { MockLongLists, ModuleMock } from "../../dev/mockTypes";

const params = new URLSearchParams(typeof location === "undefined" ? "" : location.search);
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

function seed(long: MockLongLists | undefined): MemberRequest[] {
  const base: Pick<MemberRequest, "projectId" | "delegationId" | "replies" | "response" | "supplements"> = { projectId: "desktop", delegationId: null, replies: [], response: null, supplements: [] };
  const items = canned(base);
  // `?longLists=N` (MockCore.longLists): N requests in desktop (every state; open ones are about half), over two months.
  const requesters = ["alden", "mika", "helper", "lead", "rei", "widgets"];
  const kinds = ["decision", "staffing", "assistance"] as const;
  const states = ["pending", "answered", "needsDetails", "declined", "coordinating", "withdrawn", "pending", "answered"] as const;
  const topics = ["发版前的签名复核", "Linux 测试那一半", "i18n 目录补键", "composer 的图片上限", "Remote 的并发上限", "部署清单", "回滚日志", "STATUS 核对", "截图验收", "性能基线重跑", "依赖升级", "文档改写"];
  const extra = long?.extra(items.length) ?? 0;
  for (let i = 0; i < extra; i++) {
    const minutes = Math.round(long!.agoMs(i) / 60_000);
    const state = states[i % states.length]!;
    const response = state === "pending" || state === "withdrawn" ? null : { text: state === "declined" ? "这次不行，下周再看。" : state === "needsDetails" ? "说清楚范围和预计时间。" : "可以，按你说的办。", directorSessionId: "eva", directorEpoch: 3, revision: 2, at: ago(Math.max(1, minutes - 30)) };
    items.push({ ...base, requestId: `prq-ll${String(i).padStart(4, "0")}`, requesterSessionId: requesters[i % requesters.length]!, kind: kinds[i % kinds.length]!, state, revision: response ? 2 : 1, createdAt: ago(minutes + 45), updatedAt: ago(minutes), response,
      text: `${topics[(i * 5) % topics.length]}（第 ${i + 1} 条）：需要你定一下怎么做。` });
  }
  return items;
}

function canned(base: Pick<MemberRequest, "projectId" | "delegationId" | "replies" | "response" | "supplements">): MemberRequest[] {
  return [
    { ...base, requestId: "prq-7c1e04a9", requesterSessionId: "alden", kind: "decision", state: "pending", revision: 1, createdAt: ago(12), updatedAt: ago(12),
      text: "Native 升级要不要跟 r336 一起发？现在两边测试都绿，但 Windows 符号还没归档。请定一下：一起发，还是 r337 再带。" },
    // Asked for details, then the member added two notes: back to pending.
    { ...base, requestId: "prq-3d8e5a21", requesterSessionId: "mika", kind: "staffing", state: "pending", revision: 4, createdAt: ago(300), updatedAt: ago(20),
      text: "发版前想再找一位成员帮忙复核签名链路。",
      supplements: ["要复核的是 Windows 与 macOS 两条，预计各 1 小时。", "不需要 Remote 配额，只用 EVA。"],
      response: { text: "说一下要复核哪几条链路、预计多久。", directorSessionId: "eva", directorEpoch: 3, revision: 2, at: ago(200) } },
    { ...base, requestId: "prq-2b9d61f0", requesterSessionId: "helper", kind: "staffing", state: "needsDetails", revision: 2, createdAt: ago(95), updatedAt: ago(40),
      text: "管理 API 的 user_input 测试需要再加一个人帮忙跑 Linux 那半。",
      response: { text: "先说清楚要跑哪几组、预计多久，以及是否需要 Remote 的配额。", directorSessionId: "eva", directorEpoch: 3, revision: 2, at: ago(40) } },
    { ...base, requestId: "prq-90aa3e17", requesterSessionId: "lead", kind: "assistance", state: "coordinating", revision: 2, createdAt: ago(180), updatedAt: ago(150), delegationId: "delegation-4f2a9c1d7e3b4a6c8d0e1f2a3b4c5d6e",
      text: "交接需要前任主管亲自补一份部署清单并核对 STATUS。",
      response: { text: "我来协调：已请 Mika 今天下班前补清单，核对由我做。", directorSessionId: "eva", directorEpoch: 3, revision: 2, at: ago(150) } },
    { ...base, requestId: "prq-5e3f8812", requesterSessionId: "alden", kind: "decision", state: "answered", revision: 3, createdAt: ago(60 * 26), updatedAt: ago(60 * 20),
      text: "composer 的粘贴图片上限改成 20 MB 可以吗？",
      replies: [{ text: "需要先确认 Waveline 那边的上限。", directorSessionId: "eva", directorEpoch: 3, revision: 2, at: ago(60 * 24) }],
      response: { text: "可以，按 20 MB 改；Waveline 已确认同样的上限。", directorSessionId: "eva", directorEpoch: 3, revision: 3, at: ago(60 * 20) } },
    { ...base, requestId: "prq-c41d7b02", requesterSessionId: "helper", kind: "staffing", state: "declined", revision: 2, createdAt: ago(60 * 30), updatedAt: ago(60 * 29),
      text: "想把 Remote 上的测试并发调到 8。",
      response: { text: "不行：Remote 和 IFM 项目共用，按约定上限是 4。", directorSessionId: "eva", directorEpoch: 2, revision: 2, at: ago(60 * 29) } },
    { ...base, requestId: "prq-1f6a0c55", requesterSessionId: "lead", kind: "assistance", state: "withdrawn", revision: 2, createdAt: ago(60 * 50), updatedAt: ago(60 * 49),
      text: "需要有人帮忙看一下 r335 的回滚日志。（已自行解决）" },
    { ...base, requestId: "prq-ee02b7c9", requesterSessionId: "alden", kind: "review", state: "escalated", revision: 1, createdAt: ago(60 * 70), updatedAt: ago(60 * 70),
      text: "（较新主机的请示：类别和状态这个版本不认识，按原始代码显示。）" },
  ];
}

export const mock: ModuleMock = {
  features: { new: params.has("nomemberrequests") ? [] : [MEMBER_REQUESTS_FEATURE] },
  api(core) {
    const items = seed(core.longLists);
    const settings = new Map<string, MemberRequestSettings>([["desktop", { enabled: true, revision: 1 }]]);
    const settingsOf = (projectId: string) => settings.get(projectId) ?? { enabled: false, revision: 0 };
    const ok = <T,>(value: T): JobResult<T> => ({ ok: true, value: structuredClone(value) });
    const api: Partial<DesktopApi> = {
      async memberRequests(projectId, query = {}) {
        const all = query.state === "all";
        const mine = items.filter((i) => i.projectId === projectId && (all || OPEN_MEMBER_REQUEST_STATES.includes(i.state))).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        // Pages of 4 here (the host's are 50), so 下一页 can read more; `?longLists`: pages of 50 as the host gives.
        const size = (core.longLists?.rows ?? null) === null ? 4 : 50;
        const start = query.cursor ? Number(query.cursor) || 0 : 0;
        const page: MemberRequestPage = {
          projectId, settings: settingsOf(projectId),
          director: projectId === "desktop" ? { sessionId: "eva", epoch: 3 } : null,
          items: mine.slice(start, start + size), nextCursor: start + size < mine.length ? String(start + size) : null,
        };
        return ok(page);
      },
      async setMemberRequestsEnabled(projectId, patch) {
        const cur = settingsOf(projectId);
        if (patch.expectedRevision !== cur.revision) return { ok: false, code: "revision_conflict", message: "the switch changed on another device" };
        const next = { enabled: patch.enabled, revision: cur.revision + 1 };
        settings.set(projectId, next);
        core.emitHost(MEMBER_REQUEST_CHANGED_EVENT, { projectId });
        return ok(next);
      },
    };
    return api;
  },
};
