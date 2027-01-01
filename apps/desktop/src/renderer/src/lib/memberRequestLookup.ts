// The project's member requests as one map by id, for the Director's new-requests notice rows (components/
// MemberRequestInboxRows): the host's 全部 list (recent closed ones too), read once per project and shared by every
// notice on screen; read again when a row mounts after a short while, and whenever cutex says a request changed. The
// 成员请示 page keeps its own paged reads (modules/member-requests/store).
import { useEffect, useState } from "react";
import { MEMBER_REQUEST_CHANGED_EVENT, type MemberRequest } from "@cutex-desktop/cutex-client/memberRequests";
import { bridge } from "../bridge";
import { hostApi } from "./hostLists";

/** A read newer than this is reused by another row instead of asking the host again. */
const FRESH_MS = 15_000;
type Entry = { at: number; read: Promise<ReadonlyMap<string, MemberRequest>>; value?: ReadonlyMap<string, MemberRequest> };
const cache = new Map<string, Entry>();
const listeners = new Map<string, Set<() => void>>();
const key = (hostId: string, projectId: string) => `${hostId}\n${projectId}`;
let watching = false;

function read(hostId: string, projectId: string, force = false): Entry {
  const k = key(hostId, projectId);
  const cur = cache.get(k);
  if (cur && !force && Date.now() - cur.at < FRESH_MS) return cur;
  const entry: Entry = {
    at: Date.now(),
    value: cur?.value,
    read: hostApi(hostId).memberRequests(projectId, { state: "all" }).then(
      (r) => (r.ok && Array.isArray(r.value?.items) ? new Map(r.value.items.map((i) => [i.requestId, i])) : cur?.value ?? new Map()),
      () => cur?.value ?? new Map(),
    ),
  };
  entry.read.then((value) => {
    if (cache.get(k) !== entry) return;
    entry.value = value;
    for (const fn of listeners.get(k) ?? []) fn();
  });
  cache.set(k, entry);
  return entry;
}

function watch(): void {
  if (watching || typeof bridge.on !== "function") return;
  watching = true;
  // A cue only ({projectId}): that project's requests are read again on that host.
  bridge.on("hostEvent", ({ hostId, envelope }) => {
    if (envelope?.cutex?.method !== MEMBER_REQUEST_CHANGED_EVENT) return;
    const projectId = (envelope.cutex.params as { projectId?: unknown } | undefined)?.projectId;
    if (typeof projectId === "string" && cache.has(key(hostId, projectId))) read(hostId, projectId, true);
  });
}

/** The project's requests by id (empty until read, or when this connection cannot read them). */
export function useMemberRequestRecords(hostId: string, projectId: string | null): ReadonlyMap<string, MemberRequest> {
  const [, bump] = useState(0);
  useEffect(() => {
    if (!projectId) return;
    watch();
    const k = key(hostId, projectId);
    const fn = () => bump((n) => n + 1);
    let set = listeners.get(k);
    if (!set) listeners.set(k, (set = new Set()));
    set.add(fn);
    if (read(hostId, projectId).value) fn();
    return () => void set!.delete(fn);
  }, [hostId, projectId]);
  return (projectId && cache.get(key(hostId, projectId))?.value) || EMPTY;
}

const EMPTY: ReadonlyMap<string, MemberRequest> = new Map();

/** Tests: forget every read. */
export function resetMemberRequestRecords(): void {
  cache.clear();
}
