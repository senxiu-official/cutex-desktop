// 个人助理 requests waiting for the owner's 发给主管 / 取消请求 (state `awaitingOwner`) as 需要你 items: the 通知中心, the
// status-row bell and the desktop's 需要你 list show them beside the agents (phase 0, 2026-11-27). One item per
// assistant, from what the 个人助理 store already read (lib/personalAssistantStore; the nav badge keeps every supported
// host read) — no new store, no host call. Opening one opens that assistant's 请求 tab (lib/attentionActivate: chip
// ids `pa:<assistant>`). A × hides it on this device
// until the set of waiting requests changes (lib/needsYouDismiss, fingerprint = the request ids).
import type { AttentionNeed } from "../../../shared/attention";
import type { AttentionChip, NeedsYou } from "./agentAttention";
import { needsOf, type HostAttention } from "./hostAttention";
import { hostKey } from "./hostKeys";
import { needsYouChip, needsYouOf, type NeedItem } from "./needItems";
import { isDismissed, needFingerprint, type Dismissals } from "./needsYouDismiss";
import { requestGroup } from "./personalAssistants";
import type { HostPa } from "./personalAssistantStore";

/** The chip id prefix of an assistant's item (agent ids never start with it). */
export const ASSISTANT_NEED_PREFIX = "pa:";

/** The host key of an assistant's item. */
export const assistantNeedKey = (hostId: string, assistantId: string) => hostKey(hostId, `${ASSISTANT_NEED_PREFIX}${assistantId}`);

/**
 * Items for the hosts in view, in host then list order; `current` gets each shown or dismissed item's fingerprint and
 * `inView` every assistant's key of a read host (so a × is forgotten once nothing waits there).
 */
export function assistantNeedItems(byHost: Readonly<Record<string, HostPa>>, hosts: readonly string[], dismissals: Dismissals, track?: { current: Map<string, string>; inView: Set<string> }): NeedItem[] {
  const out: NeedItem[] = [];
  for (const hostId of hosts) {
    const h = byHost[hostId];
    if (!h || h.loadedAt == null) continue;
    for (const a of h.assistants) {
      const key = assistantNeedKey(hostId, a.id);
      track?.inView.add(key);
      const ids = (h.requests[a.id] ?? []).filter((r) => requestGroup(r.state) === "decide").map((r) => r.id).sort();
      if (!ids.length) continue;
      const need: NeedsYou = { count: ids.length, reasons: [], askIds: ids };
      track?.current.set(key, needFingerprint(need));
      const chip: AttentionChip = { id: `${ASSISTANT_NEED_PREFIX}${a.id}`, key, hostId, name: a.config.name, signal: "needsYou", reason: null, count: ids.length, askId: null, at: 0 };
      if (isDismissed(dismissals, key, chip, need)) continue;
      out.push({ chip, host: hostId, key, row: undefined, need, assistant: { assistantId: a.id, sessionId: a.sessionId ?? null } });
    }
  }
  return out;
}

/** Needs-you items first, then the assistants' requests, then 出错. */
export function withAssistantNeeds(items: readonly NeedItem[], extra: readonly NeedItem[]): NeedItem[] {
  if (!extra.length) return items as NeedItem[];
  const firstOther = items.findIndex((i) => i.chip.signal !== "needsYou");
  return firstOther < 0 ? [...items, ...extra] : [...items.slice(0, firstOther), ...extra, ...items.slice(firstOther)];
}

// ── cutex r305: the host files these requests itself (personalAssistantsAttentionV1) ─────────────────────────────

/** The host need kind of a waiting request (cutex r305; packages/cutex-client summary.ts PA_REQUEST_NEED). */
export const PA_REQUEST_NEED = "personalAssistantRequest";

export interface AssistantNeedsInput {
  /** The agents' items (lib/needItems). */
  agentItems: readonly NeedItem[];
  byHost: Readonly<Record<string, HostPa>>;
  /** The hosts in view. */
  hosts: readonly string[];
  dismissals: Dismissals;
  /** The host announces personalAssistantsAttentionV1 (PA_ATTENTION_FEATURE). */
  capable: (hostId: string) => boolean;
  /** The host's cross-device read state (lib/hostAttention attentionOn). */
  stateOf: (hostId: string) => HostAttention | null;
}

/**
 * The 需要你 items with the assistants' requests counted once (owner 2026-11-29, r305). On a host with
 * personalAssistantsAttentionV1 the requests are also 需要你 items of the assistant's agent:
 * - with its read state: the host's `personalAssistantRequest` needs are the assistant's card (× dismisses exactly those
 *   on every device, a × on another device hides it here) and leave the agent's own item; an agent waiting for nothing
 *   else is not listed;
 * - without it (a host that cannot tell who this is yet): the card from the 个人助理 store as before, and the agent is
 *   not listed for those requests unless something else of its own waits.
 * Other hosts: the agent items plus the store's cards, as before. Cards open the assistant's 请求 tab in both cases.
 */
export function withAssistantAttention({ agentItems, byHost, hosts, dismissals, capable, stateOf }: AssistantNeedsInput): NeedItem[] {
  const localHosts = hosts.filter((h) => !(capable(h) && stateOf(h)));
  const local = assistantNeedItems(byHost, localHosts, dismissals);
  const fromHost: NeedItem[] = [];
  for (const hostId of hosts) {
    const state = capable(hostId) ? stateOf(hostId) : null;
    if (state) fromHost.push(...hostAssistantCards(hostId, state, byHost[hostId]));
  }
  // Agents whose assistant has waiting requests on a capable host without read state (a × on the card included).
  const carded = new Set(assistantNeedItems(byHost, localHosts.filter(capable), {}).map((i) => hostKey(i.host, i.assistant?.sessionId ?? "")));
  const agents: NeedItem[] = [];
  for (const item of agentItems) {
    if (!capable(item.host) || item.chip.signal !== "needsYou") { agents.push(item); continue; }
    const state = stateOf(item.host);
    if (item.itemKeys && state) {
      // The host's needs of this agent without its assistant's requests (those are the card's).
      const all = needsOf(state, item.chip.id).needs.filter((n) => item.itemKeys!.includes(n.itemKey));
      const rest = all.filter((n) => n.kind !== PA_REQUEST_NEED);
      if (rest.length === all.length) { agents.push(item); continue; }
      if (!rest.length) continue;
      const need = needsYouOf(rest);
      agents.push({ ...item, chip: needsYouChip(item.chip, need), need, itemKeys: rest.map((n) => n.itemKey) });
      continue;
    }
    // No read state: the agent's 需要你 comes from its summary status; with nothing else of its own it is the card's.
    if (carded.has(item.key) && !(item.need && item.need.count > 0)) continue;
    agents.push(item);
  }
  return withAssistantNeeds(agents, [...local, ...fromHost]);
}

/** One card per assistant with requests the host holds for the person (in the host's agent order). */
function hostAssistantCards(hostId: string, state: HostAttention, pa: HostPa | undefined): NeedItem[] {
  const groups = new Map<string, { sessionId: string; needs: AttentionNeed[] }>();
  for (const [agentId, agent] of state.agents) {
    for (const n of agent.needs) {
      if (n.kind !== PA_REQUEST_NEED) continue;
      const assistantId = n.assistantId ?? pa?.assistants.find((a) => a.sessionId === agentId)?.id ?? agentId;
      const g = groups.get(assistantId) ?? { sessionId: agentId, needs: [] };
      g.needs.push(n);
      groups.set(assistantId, g);
    }
  }
  const out: NeedItem[] = [];
  for (const [assistantId, g] of groups) {
    const ids = g.needs.map((n) => n.id ?? n.itemKey).sort();
    const need: NeedsYou = { count: ids.length, reasons: [], askIds: ids };
    const key = assistantNeedKey(hostId, assistantId);
    const name = pa?.assistants.find((a) => a.id === assistantId)?.config.name ?? assistantId;
    const chip: AttentionChip = { id: `${ASSISTANT_NEED_PREFIX}${assistantId}`, key, hostId, name, signal: "needsYou", reason: null, count: ids.length, askId: null, at: 0 };
    out.push({ chip, host: hostId, key, row: undefined, need, itemKeys: g.needs.map((n) => n.itemKey), assistant: { assistantId, sessionId: g.sessionId } });
  }
  return out;
}
