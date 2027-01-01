// Mention grants v1 in a client (grantDraft for the rules, grants for the wire): the access each chip of a draft carries,
// the pasted links on offer, the send's checks and preparations, and what a sent message shared (the timeline's line
// under it). Only the composer of a host with `mention-grants-v1` writes here; without the feature nothing is read or
// sent and the composer is as before. Framework-free: the store has zustand's shape (getState / setState / subscribe /
// getInitialState), so a React client reads it with zustand's `useStore`; the host calls are injected.
import { chipBlocksSend, chipIdOf, defaultDuration, draftIntents, existingRights, newChipGrant, rightsOf, type ChipCheck, type ChipGrant, type DraftGrants, type GrantLevel, type PastedLink } from "./grantDraft";
import { grantResourceKey, type Grant, type GrantAgent, type GrantDuration, type GrantIntent, type GrantPreparation, type GrantPreview, type GrantReceipt, type GrantRight, type GrantResource, type MentionGrantAnswer, type MentionGrantError, type MentionGrantsSubmit } from "./grants";

/** One composer's draft: `${hostId}\n${sessionId}`. */
export const draftKeyOf = (hostId: string, sessionId: string): string => `${hostId}\n${sessionId}`;

/** What a sent message shared, as the composer knew it at send (the timeline's line until the host's record is read). */
export interface SentGrants { hostId: string; recipientSessionId?: string; messageId: string; items: { key: string; resource: GrantResource; label: string; level: GrantLevel; wake?: boolean; duration: GrantDuration }[]; receipt: GrantReceipt | null; failed?: boolean }

export interface MentionGrantsState {
  drafts: Record<string, DraftGrants>;
  /** Links inside the last pasted block, offered one by one (they stay text unless shared). */
  offers: Record<string, PastedLink[]>;
  /** Chip labels as the composer showed them (for the failure line and the timeline). */
  labels: Record<string, string>;
  /** By `${hostId}\n${messageId}`. */
  sent: Record<string, SentGrants>;
  /** Host records read for the timeline / settings, by `${hostId}\n${grantId}`. */
  grants: Record<string, Grant>;
  /** A send in progress or refused for this draft. */
  sending: Record<string, { phase: "preparing" | "checking"; messageId: string } | { phase: "failed"; error: MentionGrantError; key: string | null }>;
}

/** The host calls a client makes for mention grants (one host's API; the desktop's hostApi, the phone's client). */
export interface MentionGrantHostApi {
  /** `actionId` (optional): the check's id, for a host that correlates it with later records; older hosts ignore it. */
  mentionGrantResolve(body: { recipient: GrantAgent; resource: GrantResource; actionId?: string }): Promise<MentionGrantAnswer<GrantPreview>>;
  mentionGrantPrepare(body: { clientMessageId: string; actionId: string; intent: GrantIntent }): Promise<MentionGrantAnswer<GrantPreparation>>;
  mentionGrantSubmission(messageId: string, recipientSessionId?: string): Promise<MentionGrantAnswer<GrantReceipt>>;
  mentionGrantGet(grantId: string): Promise<MentionGrantAnswer<Grant>>;
}

export type GrantSendPlan =
  | { kind: "none" }
  | { kind: "blocked"; key: string; reason: string }
  | { kind: "ready"; messageId: string; mentionGrants: MentionGrantsSubmit; items: SentGrants["items"]; snapshot: DraftGrants };

/** A minimal store with zustand's API (a React client reads it with zustand's `useStore`). */
export interface GrantsStore {
  getState(): MentionGrantsState;
  getInitialState(): MentionGrantsState;
  setState(partial: Partial<MentionGrantsState> | ((state: MentionGrantsState) => Partial<MentionGrantsState> | MentionGrantsState)): void;
  subscribe(listener: (state: MentionGrantsState, previous: MentionGrantsState) => void): () => void;
}

const emptyState = (): MentionGrantsState => ({ drafts: {}, offers: {}, labels: {}, sent: {}, grants: {}, sending: {} });

function createGrantsStore(): GrantsStore {
  const initial = emptyState();
  let state = initial;
  const listeners = new Set<(state: MentionGrantsState, previous: MentionGrantsState) => void>();
  return {
    getState: () => state,
    getInitialState: () => initial,
    setState(partial) {
      const next = typeof partial === "function" ? partial(state) : partial;
      if (Object.is(next, state)) return;
      const previous = state;
      state = { ...state, ...next };
      for (const listener of listeners) listener(state, previous);
    },
    subscribe(listener) { listeners.add(listener); return () => void listeners.delete(listener); },
  };
}

/** A host's identity is not known now (its connection is down or not read yet): refresh, then retry. */
export const HOST_IDENTITY_UNKNOWN_CODE = "hostIdentityUnknown";
const HOST_IDENTITY_UNKNOWN = { ok: false as const, error: { code: HOST_IDENTITY_UNKNOWN_CODE, retryable: true } };

/** How long a send waits for chips still being checked. */
export const CHECK_WAIT_MS = 4000;

export const fallbackLabel = (resource: GrantResource): string => (resource.kind === "agent" ? resource.agent.sessionId : `${resource.artifactId.slice(0, 11)}… v${resource.version}`);

const resourceHost = (intent: GrantIntent) => (intent.resource.kind === "agent" ? intent.resource.agent.hostId : intent.resource.hostId);
const keyOfChip = (chips: DraftGrants, chipId: string) => Object.keys(chips).find(key => chipIdOf(key) === chipId) ?? "";
function levelFromRights(grant: Grant): GrantLevel {
  if (grant.resource.kind === "artifact") return "view";
  return grant.rights.includes("delegate") ? "delegate" : grant.rights.includes("message") ? "message" : "view";
}

export interface MentionGrantsOptions {
  /** The host API of a host (by the client's host id). */
  api(hostId: string): MentionGrantHostApi;
  /**
   * The host identity cutex knows a host by (`/v2/host` `hostId`, the name its peers and its own mention-grant checks use)
   * for the client's host id, or null when it is not known now (not connected). The client's host ids only pick a
   * connection (a desktop calls its own machine `local`): every protocol body — the chip check, a cross-host preparation
   * and the send — carries these identities instead. Default: the client's host ids are already the identities.
   */
  wireHost?(hostId: string): string | null;
  /** A new client message id (default crypto.randomUUID). */
  newId?(): string;
}

/** One client's mention grants: the store and the actions on it. */
export function createMentionGrants({ api, newId = () => crypto.randomUUID(), wireHost = (hostId) => hostId }: MentionGrantsOptions) {
  const store = createGrantsStore();
  // One conversion for the check, the preparation and the send (r309 refuses a body naming no host as itself:
  // `invalidIntent`). Null: a host identity is not known now.
  const wireAgent = (agent: GrantAgent): GrantAgent | null => { const hostId = wireHost(agent.hostId); return hostId ? { ...agent, hostId } : null; };
  const wireResource = (resource: GrantResource): GrantResource | null => {
    if (resource.kind === "agent") { const agent = wireAgent(resource.agent); return agent ? { ...resource, agent } : null; }
    const hostId = wireHost(resource.hostId);
    return hostId ? { ...resource, hostId } : null;
  };
  const wireIntent = (intent: GrantIntent): GrantIntent | null => {
    const recipient = wireAgent(intent.recipient), resource = wireResource(intent.resource);
    return recipient && resource ? { ...intent, recipient, resource } : null;
  };

  const patchDraft = (draft: string, key: string, patch: Partial<ChipGrant> | ((chip: ChipGrant) => Partial<ChipGrant>)) =>
    store.setState(state => {
      const chip = state.drafts[draft]?.[key];
      if (!chip) return state;
      const next = { ...chip, ...(typeof patch === "function" ? patch(chip) : patch) };
      return { drafts: { ...state.drafts, [draft]: { ...state.drafts[draft], [key]: next } } };
    });

  /** Resolve one chip on the recipient's host (a pure preview); the chip says what it found. */
  async function checkChip(draft: string, recipient: GrantAgent, key: string): Promise<void> {
    const chip = store.getState().drafts[draft]?.[key];
    if (!chip) return;
    // One action id per chip, kept across re-checks (a downgrade record names the same id).
    const actionId = chip.actionId ?? `resolve-${newId()}`;
    patchDraft(draft, key, { check: { state: "checking" }, failure: null, actionId });
    let check: ChipCheck;
    try {
      const wireRecipient = wireAgent(recipient), wire = wireResource(chip.resource);
      const answer = wireRecipient && wire ? await api(recipient.hostId).mentionGrantResolve({ recipient: wireRecipient, resource: wire, actionId }) : HOST_IDENTITY_UNKNOWN;
      if (!answer.ok) check = { state: "failed", code: answer.error.code, retryable: answer.error.retryable, ...((answer.error as { reasonCode?: string }).reasonCode ? { reasonCode: (answer.error as { reasonCode?: string }).reasonCode } : {}) };
      else {
        // A host that cannot name a remote resource answers its bare id: the name shown when it was picked stays.
        const known = store.getState().labels[key];
        const bare = answer.value.label === (chip.resource.kind === "agent" ? chip.resource.agent.sessionId : chip.resource.artifactId);
        const preview = { ...answer.value, label: bare && known ? known : answer.value.label };
        if (preview.label && preview.label !== known) store.setState(state => ({ labels: { ...state.labels, [key]: preview.label } }));
        if (preview.state !== "ready") check = { state: preview.state };
        else {
          const wanted = rightsOf(chip.level, chip.resource.kind, chip.wake === true);
          const wakeRefused = preview.unsupportedRights?.find(item => item.right === "wake")?.reason;
          const messageRefused = preview.unsupportedRights?.find(item => item.right === "message")?.reason;
          check = wanted.every(right => preview.existingRights.includes(right))
            ? { state: "sufficient", existing: preview.existingRights }
            : { state: "ready", existing: preview.existingRights, allowed: preview.allowedRights, label: preview.label,
              ...(wakeRefused ? { unsupportedWake: wakeRefused } : {}), ...(messageRefused ? { unsupportedMessage: messageRefused } : {}),
              ...(preview.requestRoute ? { requestRoute: preview.requestRoute } : {}) };
        }
      }
    } catch (error) {
      check = { state: "failed", code: error instanceof Error ? error.message.slice(0, 64) : "error", retryable: true };
    }
    // A newer edit of the same chip (another recheck) wins: only a chip still checking takes this answer.
    if (store.getState().drafts[draft]?.[key]?.check.state === "checking") patchDraft(draft, key, { check });
  }

  /** A picked / pasted chip: read-only until revoked, no confirmation; checked at once. */
  function addChip(draft: string, recipient: GrantAgent, resource: GrantResource, label?: string): string {
    const key = grantResourceKey(resource);
    store.setState(state => {
      const current = state.drafts[draft]?.[key];
      return {
        drafts: { ...state.drafts, [draft]: { ...state.drafts[draft], [key]: current ?? newChipGrant(resource) } },
        ...(label ? { labels: { ...state.labels, [key]: label } } : {}),
      };
    });
    void checkChip(draft, recipient, key);
    return key;
  }

  /** The chip menu's choice (read-only at once; contact rights only through the menu's Apply). */
  function setChipLevel(draft: string, recipient: GrantAgent, key: string, level: GrantLevel, duration: GrantDuration = defaultDuration(level)): void {
    const chip = store.getState().drafts[draft]?.[key];
    if (!chip) return;
    patchDraft(draft, key, { level, duration, failure: null });
    recheckAfterChange(draft, recipient, key, chip, rightsOf(level, chip.resource.kind, chip.wake === true));
  }

  /** The chip menu's 唤醒 switch (rush R4): wake on top of 可留言 / 可委托; off by default, applied like contact rights. */
  function setChipWake(draft: string, recipient: GrantAgent, key: string, wake: boolean): void {
    const chip = store.getState().drafts[draft]?.[key];
    if (!chip) return;
    patchDraft(draft, key, { wake, failure: null });
    recheckAfterChange(draft, recipient, key, chip, rightsOf(chip.level, chip.resource.kind, wake));
  }

  function recheckAfterChange(draft: string, recipient: GrantAgent, key: string, chip: ChipGrant, wanted: GrantRight[]): void {
    // Rights changed: whether the recipient reaches it already is a different question.
    const existing = existingRights(chip.check);
    if (chip.check.state === "sufficient" || chip.check.state === "ready") {
      if (!wanted.every(right => existing.includes(right)) && chip.check.state === "sufficient") void checkChip(draft, recipient, key);
    } else if (chip.check.state !== "checking") void checkChip(draft, recipient, key);
    store.setState(state => {
      const sending = state.sending[draft];
      if (sending?.phase !== "failed" || sending.key !== key) return state;
      const next = { ...state.sending };
      delete next[draft];
      return { sending: next };
    });
  }

  /** Chips no longer in the draft go (the same resource cited again later starts fresh). */
  function pruneChips(draft: string, cited: ReadonlySet<string>): void {
    const chips = store.getState().drafts[draft];
    if (!chips || Object.keys(chips).every(key => cited.has(key))) return;
    store.setState(state => ({ drafts: { ...state.drafts, [draft]: Object.fromEntries(Object.entries(chips).filter(([key]) => cited.has(key))) } }));
  }

  function clearDraftGrants(draft: string): void {
    store.setState(state => {
      const drafts = { ...state.drafts }, offers = { ...state.offers }, sending = { ...state.sending };
      delete drafts[draft]; delete offers[draft]; delete sending[draft];
      return { drafts, offers, sending };
    });
  }

  function restoreDraftGrants(draft: string, grants: DraftGrants): void {
    store.setState(state => ({ drafts: { ...state.drafts, [draft]: grants } }));
  }

  function setOffers(draft: string, links: PastedLink[]): void {
    store.setState(state => ({ offers: { ...state.offers, [draft]: links } }));
  }

  function setSendFailure(draft: string, error: MentionGrantError): void {
    const chips = store.getState().drafts[draft] ?? {};
    const key = error.chipId ? Object.keys(chips).find(k => chipIdOf(k) === error.chipId) ?? null : null;
    if (key) patchDraft(draft, key, { failure: { code: error.code, retryable: error.retryable, ...(error.cause ? { cause: error.cause } : {}),
      ...(error.requestRoute ? { requestRoute: error.requestRoute } : {}) } });
    store.setState(state => ({ sending: { ...state.sending, [draft]: { phase: "failed", error, key } } }));
  }

  function clearSendState(draft: string): void {
    store.setState(state => {
      if (!state.sending[draft]) return state;
      const sending = { ...state.sending };
      delete sending[draft];
      return { sending };
    });
  }

  /** 仅发送引用: every chip of the draft becomes a plain reference (the text is unchanged). */
  function referenceOnly(draft: string): void {
    const chips = store.getState().drafts[draft];
    if (!chips) return;
    store.setState(state => ({
      drafts: { ...state.drafts, [draft]: Object.fromEntries(Object.entries(chips).map(([key, chip]) => [key, { ...chip, level: "reference" as const, failure: null }])) },
      sending: Object.fromEntries(Object.entries(state.sending).filter(([k]) => k !== draft)),
    }));
  }

  function settledChecks(draft: string, cited: ReadonlySet<string>, ms: number): Promise<void> {
    const pending = () => Object.values(store.getState().drafts[draft] ?? {}).some(chip => cited.has(chip.key) && chip.level !== "reference" && chip.check.state === "checking");
    if (!pending()) return Promise.resolve();
    return new Promise(resolve => {
      const done = () => { clearTimeout(timer); stop(); resolve(); };
      const timer = setTimeout(done, ms);
      const stop = store.subscribe(() => { if (!pending()) done(); });
    });
  }

  /**
   * Before a send: the intents the draft's chips add, each checked; a resource on another host than the recipient's is
   * prepared there first (bound to this message id). Nothing leaves the composer until this says ready; a chip still
   * checking, offline, unsupported or refused holds the send and says so beside itself.
   */
  async function planGrantSend(draft: string, recipient: GrantAgent, cited: ReadonlySet<string>, latestCitations = () => cited): Promise<GrantSendPlan> {
    // A chip picked a moment ago may still be checking: wait for it (bounded) rather than refuse the send.
    await settledChecks(draft, cited, CHECK_WAIT_MS);
    const current = latestCitations();
    const chips = store.getState().drafts[draft] ?? {};
    const live = Object.values(chips).filter(chip => current.has(chip.key));
    const blocked = live.find(chipBlocksSend);
    if (blocked) {
      // Still checking / offline / unsupported / denied / a failed check: the chip says which, with Retry and 仅发送引用.
      const reason = blocked.check.state === "failed" ? blocked.check.code : blocked.check.state;
      const reasonCode = blocked.check.state === "failed" ? blocked.check.reasonCode : undefined;
      setSendFailure(draft, { code: reason, retryable: blocked.check.state !== "denied", chipId: chipIdOf(blocked.key), ...(reasonCode ? { reasonCode } : {}) });
      return { kind: "blocked", key: blocked.key, reason };
    }
    const intents = draftIntents(chips, current, recipient);
    if (!intents.length) return { kind: "none" };
    const messageId = newId();
    store.setState(state => ({ sending: { ...state.sending, [draft]: { phase: "preparing", messageId } } }));
    const prepared: { key: string; item: MentionGrantsSubmit["items"][number] }[] = [];
    for (const intent of intents) {
      const key = keyOfChip(chips, intent.chipId);
      if (!latestCitations().has(key)) continue;
      // Routing by the client's host ids; the bodies carry the hosts' identities (wireHost).
      const host = resourceHost(intent);
      const wire = wireIntent(intent);
      if (!wire) {
        setSendFailure(draft, { ...HOST_IDENTITY_UNKNOWN.error, chipId: intent.chipId });
        return { kind: "blocked", key: keyOfChip(chips, intent.chipId), reason: HOST_IDENTITY_UNKNOWN.error.code };
      }
      if (host === recipient.hostId) { prepared.push({ key, item: { intent: wire } }); continue; }
      try {
        const answer = await api(host).mentionGrantPrepare({ clientMessageId: messageId, actionId: `${messageId}:${intent.chipId}`, intent: wire });
        if (!latestCitations().has(key)) continue;
        if (!answer.ok) { setSendFailure(draft, { ...answer.error, chipId: answer.error.chipId ?? intent.chipId }); return { kind: "blocked", key: keyOfChip(chips, intent.chipId), reason: answer.error.code }; }
        prepared.push({ key, item: { intent: wire, preparationId: answer.value.preparationId } });
      } catch {
        if (!latestCitations().has(key)) continue;
        setSendFailure(draft, { code: "peerUnavailable", retryable: true, chipId: intent.chipId });
        return { kind: "blocked", key: keyOfChip(chips, intent.chipId), reason: "peerUnavailable" };
      }
    }
    const final = latestCitations();
    const items = prepared.filter(entry => final.has(entry.key));
    if (!items.length) { clearSendState(draft); return { kind: "none" }; }
    const labels = store.getState().labels;
    const sentItems = items.map(({ key }) => {
      const chip = chips[key]!;
      return { key, resource: chip.resource, label: labels[key] ?? fallbackLabel(chip.resource), level: chip.level, ...(chip.wake ? { wake: true } : {}), duration: chip.duration };
    });
    return { kind: "ready", messageId, mentionGrants: { version: 1, items: items.map(({ item }) => item) }, items: sentItems, snapshot: chips };
  }

  /** After the host took the message: the timeline shows what it shared (and reads the record later). */
  function noteSent(sent: SentGrants): void {
    store.setState(state => ({ sent: { ...state.sent, [`${sent.hostId}\n${sent.messageId}`]: sent } }));
  }

  /** The durable receipt of a message (the timeline's record; after an uncertain send). Cached; a 404 means no grants. */
  type ReceiptRead = Promise<void | "notFound">;
  const receiptReads = new Map<string, ReceiptRead>();
  function readReceipt(hostId: string, messageId: string): Promise<void>;
  function readReceipt(hostId: string, messageId: string, recipientSessionId: string | undefined): ReceiptRead;
  function readReceipt(hostId: string, messageId: string, recipientSessionId?: string): ReceiptRead {
    const id = `${hostId}\n${messageId}`;
    const identity = wireHost(hostId);
    const key = JSON.stringify([hostId, identity, messageId, recipientSessionId]);
    const pending = receiptReads.get(key);
    if (pending) return pending;
    const run = (async () => {
      try {
        const host = api(hostId);
        const answer = recipientSessionId ? await host.mentionGrantSubmission(messageId, recipientSessionId) : await host.mentionGrantSubmission(messageId);
        if (!answer.ok) return recipientSessionId && answer.error.status === 404 ? "notFound" as const : undefined;
        if (answer.value.messageId !== messageId || wireHost(hostId) !== identity) return;
        const receipt = answer.value;
        const grants = await Promise.all(receipt.grantIds.slice(0, 32).map(grantId => host.mentionGrantGet(grantId).then(a => (a.ok ? a.value : null), () => null)));
        store.setState(state => {
          if (wireHost(hostId) !== identity) return state;
          const known = state.sent[id];
          if (known?.recipientSessionId && known.recipientSessionId !== recipientSessionId) return state;
          if (known?.receipt && known.receipt.state !== "pending" && receipt.state === "pending") return state;
          const records = { ...state.grants };
          for (const grant of grants) if (grant) records[`${hostId}\n${grant.grantId}`] = grant;
          const items = known?.items ?? grants.filter((g): g is Grant => !!g).map(g => ({ key: grantResourceKey(g.resource), resource: g.resource, label: state.labels[grantResourceKey(g.resource)] ?? fallbackLabel(g.resource), level: levelFromRights(g), duration: "untilRevoked" as GrantDuration }));
          return { grants: records, sent: { ...state.sent, [id]: { hostId, messageId, items, receipt, ...(recipientSessionId ? { recipientSessionId } : {}) } } };
        });
      } catch { /* no record: nothing to show */ }
    })();
    receiptReads.set(key, run);
    // An ingress acknowledgement may precede the grant transaction. Allow subsequent reads until terminal.
    if (recipientSessionId) void run.finally(() => { if (receiptReads.get(key) === run) receiptReads.delete(key); });
    return run;
  }

  return { store, checkChip, addChip, setChipLevel, setChipWake, pruneChips, clearDraftGrants, restoreDraftGrants, setOffers, setSendFailure, clearSendState, referenceOnly, planGrantSend, noteSent, readReceipt };
}

export type MentionGrants = ReturnType<typeof createMentionGrants>;
