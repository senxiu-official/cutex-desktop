// 构筑 in the mock preview: a fake host with `workModesV1` that keeps revisions, loadouts, isolation items, traffic
// and cards per project, and answers the eleven fixed methods with the contract's shapes (G §5 scenarios). Members come
// from the core's project records. Decisions here are canned fixtures for the preview only — the app never decides.
//
// `?noworkmodes`: the host lacks the capability (no entry, no request). `?wm=<scenario>` sets project `desktop`
// (default: `drafts`); `waveline` always starts empty. Scenarios:
//   empty      first time: revision 0, nothing saved
//   saved      one loadout saved, not enabled
//   drafts     v3 of 「发版」 in use while v5 is saved; 「专注 UI」 saved; one saved version from a newer host (unreadable)
//   conflict   like drafts; the next write meets another device's change (revision_conflict)
//   isolating  a member being isolated: pending (unproved runtime), sealed, needsDecision, inContext rows
//   sealed     turned off with sealed items still kept
//   partial    like isolating; resolving restores some and fails others (conflict / blocked)
//   gap        traffic lost continuity (gap) and an event whose facts are gone (then: null)
//   traffic    like drafts with 75 events (two pages of 流量); every incremental read (`after`) finds one new event;
//              the counts leave out resultQueued (shown as —, unknown); two events name very long sessions (one on
//              another host); one has a result and a stage this version does not know (add `&wmfail=…` for failures)
//   cards      an open card, and one that expired (card_changed when acted on)
//   foreign    a verified, disabled head from another host: read-only; history, versions, preview and writes refused
//   blocked    the host lost a trusted state (phase blocked)
//   graph      like drafts; a newer 「发版」 in use with alden isolated (lines to it refused) and two isolation rows that
//              wait for a decision (图's 有待处置 / 被构筑拒绝 symbols; add `&agentpause` for paused members)
// Preview fixtures on any scenario: a member delegating to the Director keeps director_request_required; a target in
// focus is held; an isolated sender or target is refused; a rule with categories and no category is recheck (uncertain);
// a remote target is unproved; a reassignment to helper asked of a draft or another version has no answer (candidate null).
import {
  readDetail, TRAFFIC_DISPOSITIONS, WORK_MODES_CHANGED_EVENT, WORK_MODES_FEATURE, type Card, type Command, type Explanation, type Head, type IsolationRow, type Policy,
  type PreviewItem, type Receipt, type Ref, type Sample, type Saved, type TrafficRow,
} from "../../../../shared/workModes";
import type { DesktopApi, JobResult } from "../../../../shared/ipc";
import type { ModuleMock } from "../../dev/mockTypes";

const params = new URLSearchParams(typeof location === "undefined" ? "" : location.search);
const SCENARIO = params.get("wm") ?? "drafts";
// `&wmproject=<id>`: the project the scenario is on (default `desktop`; e.g. `desk-app` with `?rosterscale`, 44 members).
const SCENARIO_PROJECT = params.get("wmproject") ?? "desktop";
/** `?wmfail=after|counts|all`: 流量's incremental reads, its counts' snapshot page (limit 1) or every read fail with a
 *  code this version does not know (self-test of repeated failures). */
const TRAFFIC_FAIL = params.get("wmfail");
const HOST = "mock";
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const refusal = <T,>(code: string, message: string, details?: unknown): JobResult<T> => (details === undefined ? { ok: false, code, message } : { ok: false, code, message, details });
const ok = <T,>(value: T): JobResult<T> => ({ ok: true, value: structuredClone(value) });

interface Entry { receipt: Receipt; command: Command; raw?: unknown }
interface Project {
  revision: number;
  active: number | null;
  roster: number;
  directorEpoch: number | null;
  phase: string;
  binding: string;
  reason: string | null;
  sealed: number | null;
  pending: number | null;
  entries: Entry[];
  isolation: IsolationRow[];
  traffic: TrafficRow[];
  cards: Card[];
  failNextWrite: boolean;
  seq: number;
}

const ref = (session: string): Ref => ({ host: HOST, session });
const policy = (id: string, name: string, extra: Partial<Policy> = {}): Policy => ({ schema: 1, id, name, nodes: [], rules: [], ...extra });

function release(v: number): Policy {
  return policy("release", "发版", {
    nodes: [{ subject: { session: "mika" }, state: "focus" }, ...(v >= 5 ? [{ subject: { session: "helper" }, state: "externalIsolation" as const }] : [])],
    rules: [
      { id: "quiet-notes", name: "静默留言", enabled: true, direction: "receive", source: "any", target: "any", priority: 0, order: 0, when: { channels: ["wakeTell"] }, then: { wake: "quiet" } },
      { id: "node.mika.receive", name: "Mika 收到时默认", enabled: true, direction: "receive", source: "any", target: { session: { host: HOST, id: "mika" } }, priority: 0, order: 0, when: {}, then: { wake: "quiet", join: "offer" } },
      { id: "hold-ui", name: "发版期间给 UI 的委托暂存", enabled: true, direction: "receive", source: "any", target: { session: { host: HOST, id: "mika" } }, priority: 20, order: 0, when: { channels: ["delegate", "followUp", "reopen"] }, then: { delivery: "hold" } },
      ...(v >= 5 ? [{ id: "pool-once", name: "满载时改派一次", enabled: true, direction: "receive" as const, source: "any" as const, target: { group: { id: "packers", revision: 1 } }, priority: 10, order: 0, when: { addresses: ["automatic" as const], minQueue: 2, categories: ["build"] }, then: { destination: { pool: { id: "packers", revision: 1 } }, escalation: { plan: { id: "wait-5m", revision: 1 } } } }] : []),
      { id: "tests-to-director", name: "测试结果直达主管", enabled: false, direction: "send", source: { session: { host: HOST, id: "helper" } }, target: { role: "director" }, priority: 0, order: 1, when: { channels: ["result", "progress"] }, then: { wake: "normal" } },
    ],
  });
}
const focusUi = () => policy("focus-ui", "专注 UI", { nodes: [{ subject: { session: "alden" }, state: "focus" }], rules: [] });

function project(projectId: string): Project {
  const p: Project = { revision: 0, active: null, roster: 12, directorEpoch: 3, phase: "disabled", binding: "current", reason: null, sealed: 0, pending: 0, entries: [], isolation: [], traffic: [], cards: [], failNextWrite: false, seq: 1 };
  const scenario = projectId === SCENARIO_PROJECT ? SCENARIO : "empty";
  const add = (minutes: number, change: Command["change"], raw?: unknown) => {
    p.revision += 1;
    if (change === "disable") p.active = null; else if ("activate" in change) p.active = change.activate.version;
    p.entries.push({ receipt: { scope: { host: HOST, project: projectId }, revision: p.revision, active: p.active, actor: "owner", at: ago(minutes), actionId: `seed-${p.revision}` }, command: { expectedRevision: p.revision - 1, expectedRoster: 12, expectedDirectorEpoch: 3, actionId: `seed-${p.revision}`, change }, raw });
  };
  if (scenario === "empty") return p;
  add(60 * 30, { save: release(1) });
  if (scenario === "saved") return p;
  add(60 * 26, { save: release(3) });
  add(60 * 25, { activate: { version: 2 } });
  add(60 * 20, { save: focusUi() });
  add(60 * 3, { save: release(5) });
  // A version saved by a newer host: a field this version does not know (shown, never re-saved trimmed).
  add(60 * 2, { save: policy("night", "夜间") }, { schema: 1, id: "night", name: "夜间", nodes: [], rules: [], quietHours: { from: "23:00", to: "07:00" } });
  p.phase = "active";
  p.pending = null;
  const row = (id: string, from: string, to: string, channel: string, state: string, reason: string, actions: IsolationRow["actions"], minutes: number, expiresAt: string | null = null): IsolationRow =>
    ({ id, revision: 1, at: ago(minutes), source: ref(from), target: ref(to), channel, logicalId: `ask-${id}`, state, reason, actions, expiresAt });
  if (scenario === "isolating" || scenario === "partial" || scenario === "sealed") {
    p.isolation = [
      row("iso-1", "helper", "mika", "result", "needsDecision", "returned_before_isolation", ["keep", "restore", "abandon"], 30, new Date(Date.now() + 22 * 3600_000).toISOString()),
      row("iso-2", "eva", "mika", "delegate", "sealed", "isolation_inbound", ["keep", "restore"], 25),
      row("iso-3", "mika", "alden", "wakeTell", "sealed", "isolation_outbound", ["keep", "restore"], 24),
      row("iso-4", "mika", "eva", "progress", "inContext", "read_before_isolation", [], 23),
      row("iso-5", "lead", "mika", "alarmFire", "pending", "runtime_unproved", [], 20),
      row("iso-6", "alden", "mika", "attachment", "quarantined", "newer_state_from_host", ["keep"], 18),
    ];
    p.sealed = 2;
  }
  if (scenario === "graph") {
    const next = release(5);
    add(60, { save: { ...next, nodes: [...next.nodes, { subject: { session: "alden" }, state: "isolation" }] } });
    add(50, { activate: { version: p.revision } });
    p.isolation = [
      row("iso-1", "helper", "mika", "result", "needsDecision", "returned_before_isolation", ["keep", "restore", "abandon"], 30),
      row("iso-2", "eva", "alden", "delegate", "sealed", "isolation_inbound", ["keep", "restore"], 25),
    ];
    p.phase = "isolated"; p.pending = 0; p.sealed = 1;
  }
  if (scenario === "isolating" || scenario === "partial") { p.phase = "isolating"; p.pending = 1; }
  if (scenario === "sealed") { add(30, "disable"); p.phase = "disabled"; p.pending = 0; }
  if (scenario === "blocked") { p.phase = "blocked"; p.reason = "policy_store_unreadable"; p.pending = null; p.sealed = null; }
  if (scenario === "foreign") { p.phase = "disabled"; p.binding = "foreignDisabled"; p.active = null; }
  const ev = (n: number, from: string, to: string, channel: string, disposition: string, reason: string | null, minutes: number): TrafficRow =>
    ({ eventId: `ev-${n}`, seq: String(1000 + n), at: ago(minutes), logicalId: `ask-t${n}`, generation: 1, channel, stage: "deliver", source: ref(from), target: ref(to), disposition, reason, attempt: 1 });
  p.traffic = [
    ev(9, "alden", "mika", "delegate", "held", "recipient_focus", 2), ev(8, "helper", "eva", "requestSubmit", "accepted", null, 4),
    ev(7, "alden", "eva", "delegate", "rejected", "director_request_required", 5), ev(6, "eva", "lead", "delegate", "started", null, 9),
    ev(5, "alden", "helper", "wakeTell", "accepted", "wake_quiet", 12), ev(4, "lead", "alden", "progress", "read", null, 15),
    ev(3, "kai", "mika", "join", "joined", null, 40), ev(2, "mika", "lead", "result", "resultQueued", null, 50), ev(1, "lead", "mika", "reassign", "escalated", "pool_full", 70),
  ];
  if (scenario === "traffic") {
    const who = ["alden", "mika", "helper", "eva", "lead", "kai"], chans = ["delegate", "followUp", "tell", "result", "progress", "requestSubmit", "join"];
    const disp: [string, string | null][] = [["accepted", null], ["held", "recipient_focus"], ["started", null], ["read", null], ["rejected", "director_request_required"], ["accepted", "wake_quiet"], ["resultQueued", null]];
    p.traffic = Array.from({ length: 75 }, (_, i) => {
      const n = 75 - i, [d, why] = disp[n % disp.length]!;
      return ev(n, who[n % who.length]!, who[(n + 1 + (n % 3)) % who.length]!, chans[n % chans.length]!, d, why, i * 4 + 1);
    });
    // Very long names: a session this project's roster does not hold (shown by its id) and one on another host.
    const far = (n: number, source: Ref, target: Ref, minutes: number): TrafficRow => ({ ...ev(n, "kai", "mika", "delegate", "held", "recipient_focus_with_a_rather_long_reason_code", minutes), source, target });
    p.traffic[1] = far(74, ref("desk-app-integration-review-assistant-for-the-quarterly-release-train"), ref("mika"), 5);
    // A result and a stage this version does not know: shown raw, never as a known one.
    p.traffic[3] = { ...ev(72, "alden", "mika", "tell", "deferredByCourier", "courier_window_closed", 13), stage: "courierHandoff" };
    p.traffic[2] = far(73, ref("kai"), { host: "remote-remote-maintenance-host", session: "backend-maintenance-agent-with-a-very-long-session-name" }, 9);
  }
  if (scenario === "cards" || scenario === "drafts") {
    p.cards = [
      { id: "card-1", revision: 2, logicalId: "ask-pack-31", generation: 1, state: "open", audience: "owner", reason: "not_started_after_wait", nextAt: new Date(Date.now() + 5 * 60_000).toISOString(), actions: ["assign", "wait", "requestInfo", "reject", "stop", "stopAutomation"], candidates: [ref("lead"), ref("kai")] },
      ...(scenario === "cards" ? [{ id: "card-2", revision: 1, logicalId: "ask-pack-27", generation: 2, state: "open", audience: "owner", reason: "pool_full", nextAt: null, actions: ["wait", "reject"] as Card["actions"], candidates: [] }] : []),
    ];
  }
  if (scenario === "conflict") p.failNextWrite = true;
  return p;
}

/**
 * Tests only: the latest mock host's project record. The member roster and the Director term have no write in this
 * API (they move with the project's members); a test moves them here to see that every write keeps its precondition.
 */
export let mockProjectState: ((projectId: string) => { revision: number; active: number | null; roster: number; directorEpoch: number | null }) | null = null;

export const mock: ModuleMock = {
  features: { new: params.has("noworkmodes") ? [] : [WORK_MODES_FEATURE] },
  api(core) {
    const projects = new Map<string, Project>();
    const get = (projectId: string) => projects.get(projectId) ?? (projects.set(projectId, project(projectId)), projects.get(projectId)!);
    mockProjectState = get;
    const director = (projectId: string) => core.projectRecords().projects?.projects.find((p) => p.project_id === projectId)?.director_cutex_session_id ?? null;
    const head = (projectId: string, p: Project): Head => {
      const latest = [...p.entries].reverse().find((e) => e.receipt.revision === p.active);
      const name = latest && typeof latest.command.change === "object" && "save" in latest.command.change ? latest.command.change.save.name : null;
      return {
        scope: { host: HOST, project: projectId }, revision: p.binding === "foreignDisabled" ? p.revision : p.revision, active: p.active, roster: p.roster,
        directorEpoch: director(projectId) ? p.directorEpoch : null, activeName: name, phase: p.phase, pending: p.pending, sealed: p.sealed,
        binding: p.binding, reason: p.reason, seq: String(p.seq),
      };
    };
    const saved = (projectId: string, p: Project): Saved[] => {
      const latest = new Map<string, Saved>();
      for (const e of p.entries) {
        const c = e.command.change;
        if (typeof c === "object" && "save" in c) latest.set(c.save.id, { id: c.save.id, name: c.save.name, version: e.receipt.revision, at: e.receipt.at, active: false });
      }
      const activeId = p.entries.find((e) => e.receipt.revision === p.active && typeof e.command.change === "object" && "save" in e.command.change);
      const activeSaveId = activeId && typeof activeId.command.change === "object" && "save" in activeId.command.change ? activeId.command.change.save.id : null;
      return [...latest.values()].map((s) => ({ ...s, active: s.id === activeSaveId })).sort((a, b) => b.at.localeCompare(a.at));
    };
    const fenced = (projectId: string, p: Project, w: { expectedRevision: number; expectedRoster: number; expectedDirectorEpoch: number | null }) => {
      if (w.expectedRevision !== p.revision) return refusal("revision_conflict", "the loadout changed", { revision: p.revision });
      if (w.expectedRoster !== p.roster) return refusal("roster_changed", "the roster changed");
      if (w.expectedDirectorEpoch !== (director(projectId) ? p.directorEpoch : null)) return refusal("director_changed", "the Director changed");
      return null;
    };
    const readOnly = (p: Project) => (p.binding === "foreignDisabled" ? refusal("work_mode_unavailable", "this project's loadout record comes from another host") : null);
    const changed = (projectId: string, p: Project) => { p.seq += 1; core.emitHost(WORK_MODES_CHANGED_EVENT, { scope: { host: HOST, project: projectId }, revision: p.revision, seq: String(p.seq) }); };
    const seen = new Map<string, { body: string; result: unknown }>();

    const explain = (s: Sample, pol: Policy | null): { item: Omit<PreviewItem, "key" | "current">; exp: Explanation } => {
      const base: Explanation = { original: { gate: "eligible", code: null, wake: true, ifBusyFail: false, canQuiet: true }, effect: "unchanged", reasons: [], versions: [], hits: [], pools: [], join: null, escalation: null };
      if ("eventId" in s) return { item: { candidate: base, uncertain: [], chosen: null, excluded: [], requiresReview: false }, exp: base };
      const uncertain: string[] = [];
      const exp = structuredClone(base);
      if (s.channel === "delegate" && s.target.session === "eva" && s.source.session !== "eva") { exp.original = { ...exp.original, gate: "denied", code: "director_request_required" }; }
      if (s.channel === "delegate" && s.source.session === "lead" && s.target.session === "mika") { exp.original = { ...exp.original, gate: "pendingReview" }; }
      if (s.target.host !== HOST) { uncertain.push("remote_proof_missing"); exp.effect = "recheck"; }
      for (const n of pol?.nodes ?? []) {
        // An isolated sender's new contact is refused too (both ways).
        if (typeof n.subject === "object" && n.subject.session === s.source.session && n.state === "isolation") { exp.effect = "reject"; exp.reasons.push("source_isolated"); }
        if (typeof n.subject === "object" && n.subject.session === s.target.session) {
          if (n.state === "isolation") { exp.effect = "reject"; exp.reasons.push("target_isolated"); }
          else if (n.state === "focus" && s.channel !== "tell") { exp.effect = s.channel === "wakeTell" ? "quiet" : "hold"; exp.reasons.push("target_focus"); }
        }
      }
      for (const r of pol?.rules ?? []) {
        if (!r.enabled || (r.when.channels && !r.when.channels.includes(s.channel))) continue;
        const t = r.target;
        if (t !== "any" && !(typeof t === "object" && "session" in t && t.session.id === s.target.session)) continue;
        if (r.when.categories?.length && !s.category) { uncertain.push("category"); exp.effect = "recheck"; continue; }
        if (r.then.delivery === "hold" && exp.effect === "unchanged") exp.effect = "hold";
        if (r.then.wake === "quiet" && exp.effect === "unchanged") exp.effect = "quiet";
        exp.hits.push({ scope: { host: HOST, project: "desktop" }, side: "receive", source: "any", target: s.target.session, rule: r.id, dimensions: Object.keys(r.then) });
      }
      return { item: { candidate: exp, uncertain, chosen: null, excluded: [], requiresReview: exp.original.gate === "pendingReview" }, exp };
    };
    const policyAt = (p: Project, version: number | null): Policy | null => {
      const e = p.entries.find((x) => x.receipt.revision === version);
      return e && typeof e.command.change === "object" && "save" in e.command.change ? e.command.change.save : null;
    };

    const api: Partial<DesktopApi> = {
      async workModesList(projectId, query = {}) {
        const p = get(projectId);
        const all = p.binding === "foreignDisabled" ? [] : saved(projectId, p);
        const start = query.cursor ? Number(query.cursor) || 0 : 0, size = query.limit ?? 25;
        return ok({ head: head(projectId, p), modes: { items: all.slice(start, start + size), nextCursor: start + size < all.length ? String(start + size) : null } });
      },
      async workModesHistory(projectId, query = {}) {
        const p = get(projectId);
        const ro = readOnly(p);
        if (ro) return ro as JobResult<never>;
        const before = query.before ?? Infinity, size = query.limit ?? 25;
        const items = p.entries.map((e) => e.receipt).filter((r) => r.revision < before).sort((a, b) => b.revision - a.revision);
        const page = items.slice(0, size);
        return ok({ items: page, nextBefore: items.length > size ? page[page.length - 1]!.revision : null });
      },
      async workModesDetail(projectId, revision) {
        const p = get(projectId);
        const ro = readOnly(p);
        if (ro) return ro as JobResult<never>;
        const e = p.entries.find((x) => x.receipt.revision === revision);
        if (!e) return refusal("version_not_found", "no such version");
        const command = e.raw ? { ...e.command, change: { save: e.raw } } : e.command;
        // Through the shared reader, as main does: a newer host's field marks the version unread.
        return ok(readDetail({ receipt: e.receipt, command })!);
      },
      async workModesChange(projectId, command) {
        const p = get(projectId);
        const ro = readOnly(p);
        if (ro) return ro as JobResult<never>;
        const body = JSON.stringify(command);
        const prior = seen.get(`${projectId}\n${command.actionId}`);
        // The first receipt, with the head as it is now (G §2).
        if (prior) return prior.body === body ? ok({ ...(prior.result as object), head: head(projectId, p), replayed: true } as never) : refusal("action_conflict", "the action id was used for another change");
        if (p.failNextWrite) {
          p.failNextWrite = false;
          p.revision += 1;
          p.entries.push({ receipt: { scope: { host: HOST, project: projectId }, revision: p.revision, active: p.active, actor: "owner", at: ago(0), actionId: "other-device" }, command: { expectedRevision: p.revision - 1, expectedRoster: p.roster, expectedDirectorEpoch: p.directorEpoch, actionId: "other-device", change: { save: focusUi() } } });
          changed(projectId, p);
        }
        const stale = fenced(projectId, p, command);
        if (stale) return stale as JobResult<never>;
        const c = command.change;
        if (typeof c === "object" && "save" in c) {
          if (c.save.rules.some((r) => r.name.includes("冲突") || r.name.toLowerCase().includes("conflict"))) return refusal("ambiguous_rules", "two rules conflict at the same level", { rules: c.save.rules.map((r) => r.id) });
        }
        if (typeof c === "object" && "activate" in c && !policyAt(p, c.activate.version)) return refusal("version_not_found", "no saved version with that revision");
        p.revision += 1;
        if (c === "disable") { p.active = null; p.phase = "disabled"; }
        else if ("activate" in c) { p.active = c.activate.version; p.phase = (policyAt(p, p.active)?.nodes ?? []).some((n) => n.state === "isolation") ? "isolating" : "active"; }
        const receipt: Receipt = { scope: { host: HOST, project: projectId }, revision: p.revision, active: p.active, actor: "owner", at: new Date().toISOString(), actionId: command.actionId };
        p.entries.push({ receipt, command });
        const result = { receipt, head: head(projectId, p), replayed: false };
        seen.set(`${projectId}\n${command.actionId}`, { body, result });
        changed(projectId, p);
        return ok(result);
      },
      async workModesPreview(projectId, preview) {
        const p = get(projectId);
        const ro = readOnly(p);
        if (ro) return ro as JobResult<never>;
        const stale = fenced(projectId, p, preview);
        if (stale) return stale as JobResult<never>;
        const cand = preview.candidate;
        const candidate = cand === "current" ? policyAt(p, p.active) : cand === "disable" ? null : "version" in cand ? policyAt(p, cand.version) : cand.draft;
        const current = policyAt(p, p.active);
        const results = preview.samples.map((given) => {
          // A recent event is read as it happened (its sender, recipient and channel); an unknown one stays uncertain.
          const row = "eventId" in given ? p.traffic.find((r) => r.eventId === given.eventId) : null;
          const s: Sample = row?.source && row.target ? { key: given.key, source: row.source, target: row.target, channel: row.channel, address: "explicit" } : given;
          const now = explain(s, current), next = explain(s, candidate);
          if ("eventId" in s) next.item.uncertain.push("event_not_found");
          // No answer for what was asked (a draft or another version) on a reassignment to helper: the host gives none, not the one in use.
          if (typeof cand === "object" && "channel" in s && s.channel === "reassign" && s.target.session === "helper") return { key: s.key, ...next.item, candidate: null, current: now.exp } satisfies PreviewItem;
          return { key: s.key, ...next.item, current: now.exp } satisfies PreviewItem;
        });
        const isolates = (candidate?.nodes ?? []).some((n) => n.state === "isolation");
        return ok({ head: head(projectId, p), impact: { queued: 2, running: 1, inFlight: 0, pendingReviews: 1, sealed: isolates ? 3 : 0, alarms: null, unknown: 1 }, simulated: true as const, results });
      },
      async workModesIsolation(projectId, query = {}) {
        const p = get(projectId);
        const rows = p.isolation.filter((r) => (!query.state || r.state === query.state) && (!query.channel || r.channel === query.channel) && (!query.sessionId || r.source?.session === query.sessionId || r.target?.session === query.sessionId));
        const start = query.cursor ? Number(query.cursor) || 0 : 0, size = query.limit ?? 25;
        return ok({ head: head(projectId, p), rows: { items: rows.slice(start, start + size), nextCursor: start + size < rows.length ? String(start + size) : null } });
      },
      async workModesResolve(projectId, resolve) {
        const p = get(projectId);
        const stale = fenced(projectId, p, resolve);
        if (stale) return stale as JobResult<never>;
        const items = resolve.items.map((i, n) => {
          const row = p.isolation.find((r) => r.id === i.id);
          if (!row || row.revision !== i.expectedItemRevision) return { id: i.id, revision: row?.revision ?? 0, outcome: "conflict", reason: "item_changed" };
          if (SCENARIO === "partial" && n % 2 === 1) return { id: i.id, revision: row.revision, outcome: "blocked", reason: "original_permission_withdrawn" };
          row.revision += 1;
          row.state = i.action === "restore" ? "restored" : i.action === "abandon" ? "abandoned" : row.state;
          row.actions = i.action === "keep" ? row.actions : [];
          return { id: i.id, revision: row.revision, outcome: i.action === "restore" ? "queued" : i.action === "abandon" ? "abandoned" : "kept", reason: null };
        });
        changed(projectId, p);
        return ok({ head: head(projectId, p), replayed: false, items });
      },
      async workModesTraffic(projectId, query = {}) {
        const p = get(projectId);
        if (TRAFFIC_FAIL === "all" || (TRAFFIC_FAIL === "after" && query.after) || (TRAFFIC_FAIL === "counts" && !query.after && !query.cursor && query.limit === 1)) return refusal("traffic_store_rotating", "the host is rotating its traffic store");
        // Something happened since: one new event for every incremental read (scenario traffic).
        if (query.after && SCENARIO === "traffic" && projectId === SCENARIO_PROJECT) {
          const n = p.traffic.length + 1;
          p.traffic = [{ eventId: `ev-${n}`, seq: String(1000 + n), at: new Date().toISOString(), logicalId: `ask-t${n}`, generation: 1, channel: "delegate", stage: "deliver", source: ref("kai"), target: ref("mika"), disposition: "held", reason: "recipient_focus", attempt: 1 }, ...p.traffic];
        }
        const mine = (r: TrafficRow) => !query.sessionId || (query.direction !== "receive" && r.source?.session === query.sessionId) || (query.direction !== "send" && r.target?.session === query.sessionId);
        const from = query.from ? Date.parse(query.from) : null;
        // Newest first; `after`: only events with a greater seq (the mock's seqs are decimal).
        const matched = p.traffic.filter((r) => (!query.channel || r.channel === query.channel) && (!query.disposition || r.disposition === query.disposition) && (!query.reason || r.reason === query.reason)
          && mine(r) && (from === null || Date.parse(r.at) >= from));
        const rows = matched.filter((r) => !query.after || Number(r.seq) > Number(query.after));
        const start = query.cursor ? Number(query.cursor) || 0 : 0, size = query.limit ?? 25;
        // The whole count for the filters, never narrowed by after / cursor (contract 2026-12-19); every known disposition,
        // zeros included (the traffic scenario leaves resultQueued out: unknown).
        const counts: Record<string, number> = Object.fromEntries(TRAFFIC_DISPOSITIONS.map((d) => [d, 0]));
        for (const r of matched) counts[r.disposition] = (counts[r.disposition] ?? 0) + 1;
        if (SCENARIO === "traffic") delete counts.resultQueued;
        const seq = String(Math.max(1000, ...p.traffic.map((r) => Number(r.seq))));
        return ok({ items: rows.slice(start, start + size), nextCursor: start + size < rows.length ? String(start + size) : null, seq, gap: SCENARIO === "gap", counts: SCENARIO === "gap" ? null : counts });
      },
      async workModesReason(projectId, eventId) {
        const p = get(projectId);
        const event = p.traffic.find((r) => r.eventId === eventId);
        if (!event) return refusal("version_not_found", "no such event");
        const exp = (code: string | null): Explanation => ({ original: { gate: code ? "denied" : "eligible", code, wake: true, ifBusyFail: false, canQuiet: true }, effect: event.disposition === "held" ? "hold" : "unchanged", reasons: event.reason ? [event.reason] : [], versions: [{ scope: { host: HOST, project: projectId }, revision: p.revision, active: p.active }], hits: [], pools: [], join: null, escalation: null });
        const gone = SCENARIO === "gap" && eventId === "ev-7";
        return ok({ event, then: gone ? null : exp(event.reason === "director_request_required" ? event.reason : null), current: exp(event.reason === "director_request_required" ? event.reason : null), factsChanged: gone ? null : false, policyChanged: gone ? null : false, outcomeChanged: gone ? null : false, uncertain: gone ? ["facts_missing"] : [], nextActions: event.reason === "director_request_required" ? ["requestSubmit"] : [] });
      },
      async workModesCards(projectId, query = {}) {
        const p = get(projectId);
        const rows = p.cards.filter((c) => c.audience === "owner" && (!query.state || c.state === query.state));
        return ok({ items: rows, nextCursor: null });
      },
      async workModesAct(projectId, cardId, act) {
        const p = get(projectId);
        const card = p.cards.find((c) => c.id === cardId);
        if (!card) return refusal("version_not_found", "no such card");
        if (cardId === "card-2" || act.expectedCardRevision !== card.revision || act.expectedGeneration !== card.generation) return refusal("card_changed", "the card changed or expired");
        card.revision += 1;
        card.state = act.action === "wait" ? "open" : "resolved";
        changed(projectId, p);
        return ok({ card, replayed: false });
      },
    };
    return api;
  },
};
