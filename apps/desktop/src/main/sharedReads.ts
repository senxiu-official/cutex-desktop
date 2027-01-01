// Identical reads of one connection within a short window share one request (desktop load study 2026-12-09: at
// startup independent callers read /v2/settings 4–5 times, /v2/approvals 3, users, profiles, services and the
// home twice each). A write through the same connection, any cutex host event (not agents' own traffic or session
// status) and a new connection drop every shared read, so a read never returns state from before a change this
// desktop made or was told about.

/** Requests that write nothing the shared reads return (this device's browser relay and presence). */
const NEUTRAL_WRITES = ["/v2/browser/devices/register", "/v2/clients/presence"];

/** Host events that change none of the shared resources: agents' own traffic and session status. */
const NEUTRAL_EVENT_METHODS = new Set(["cutex/session/backgroundWork/changed", "cutex/session/claudeDiagnostics/changed"]);

/** Whether a host event may change what the shared reads return (any cutex event but session status). */
export function eventChangesSharedReads(envelope: { cutex?: { method?: string } | null }): boolean {
  const method = envelope.cutex?.method;
  return typeof method === "string" && !NEUTRAL_EVENT_METHODS.has(method);
}

/** How long a settled read is shared (ms). In-flight reads are always shared. */
export const SHARED_READ_WINDOW_MS = 1500;

export class SharedReads {
  private readonly reads = new Map<string, { settledAt: number | null; value: Promise<unknown> }>();
  private epoch = 0;

  constructor(private readonly windowMs = SHARED_READ_WINDOW_MS, private readonly now: () => number = Date.now) {}

  /** `read()` once per `key` while in flight and for the window after it resolved; a failure is never shared. */
  get<T>(key: string, read: () => Promise<T>): Promise<T> {
    const held = this.reads.get(key);
    if (held && (held.settledAt === null || this.now() - held.settledAt < this.windowMs)) return held.value as Promise<T>;
    const epoch = this.epoch;
    const entry: { settledAt: number | null; value: Promise<unknown> } = { settledAt: null, value: Promise.resolve() };
    const value = read().then(
      (result) => {
        if (this.epoch === epoch && this.reads.get(key) === entry) entry.settledAt = this.now();
        return result;
      },
      (error: unknown) => {
        if (this.reads.get(key) === entry) this.reads.delete(key);
        throw error;
      },
    );
    entry.value = value;
    this.reads.set(key, entry);
    return value;
  }

  /** A list snapshot may predate a stream gap. Keep unrelated startup reads shared. */
  forget(key: string): void {
    this.reads.delete(key);
  }

  /** A write, a host event or a new connection: later reads go to the host again. */
  clear(): void {
    this.epoch++;
    this.reads.clear();
  }

  /** A fetch that clears the shared reads before any request that is not a plain read (or a neutral write). */
  clearingFetch(fetch: typeof globalThis.fetch): typeof globalThis.fetch {
    return (input, init) => {
      const method = (init?.method ?? (typeof input === "object" && "method" in input ? input.method : "GET")).toUpperCase();
      if (method !== "GET" && method !== "HEAD" && !NEUTRAL_WRITES.includes(pathOf(input))) this.clear();
      return fetch(input, init);
    };
  }
}

function pathOf(input: Parameters<typeof globalThis.fetch>[0]): string {
  try {
    return new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url).pathname;
  } catch {
    return "";
  }
}
