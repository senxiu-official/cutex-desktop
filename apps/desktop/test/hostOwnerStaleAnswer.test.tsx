// @vitest-environment jsdom
// Review baad8760d: a host that reconnects while its owner is still being read must not be held in 「正在读取」 by the late
// answer (or late failure) of the old connection's request — only the newest connection's answer counts.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

type Pending = { resolve(v: unknown): void; reject(e: unknown): void };
const fx = vi.hoisted(() => ({ pending: [] as Pending[], state: { hosts: { hosts: [] as unknown[] } } }));
vi.mock("../src/renderer/src/store", () => ({ useApp: (select: (s: unknown) => unknown) => select(fx.state) }));
vi.mock("../src/renderer/src/lib/useHostScope", () => ({ useHostLook: () => undefined, useHostData: () => undefined }));
vi.mock("../src/renderer/src/lib/personIdentity", () => ({ usePersonIdentity: () => ({ fingerprint: "me-fp" }), personPublicKeyNow: () => null }));
vi.mock("../src/renderer/src/lib/hostAccess", () => ({ useHostAccess: () => null, lastAccessOf: () => null }));
vi.mock("../src/renderer/src/lib/myAccess", () => ({ myAccessRow: () => ({ role: "owner" }) }));
vi.mock("../src/renderer/src/bridge", () => ({
  api: {}, bridge: {},
  apiFor: () => ({ hostOwner: () => new Promise((resolve, reject) => fx.pending.push({ resolve, reject })) }),
}));
const { useHostOwnerWords } = await import("../src/renderer/src/lib/hostOwnership");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const owner = (name: string) => ({ displayName: name, fingerprint: "other-fp", confirmed: true, source: "firstRootClaim" });
let seen: ReturnType<typeof useHostOwnerWords> | null = null;
function Probe() { seen = useHostOwnerWords(); return null; }
function connect(id: string, epoch: string) { fx.state.hosts = { hosts: [{ id, kind: "ssh", conn: { epoch, daemon: { kind: "connected" } } }] }; }
const flush = () => act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });

async function run(id: string, settleOld: (old: Pending) => void) {
  fx.pending = [];
  const root = createRoot(document.createElement("div"));
  connect(id, "e1");
  await act(async () => root.render(h(Probe)));
  connect(id, "e2");
  await act(async () => root.render(h(Probe)));
  expect(fx.pending.length).toBe(2);
  const [old, fresh] = fx.pending as [Pending, Pending];
  fresh.resolve(owner("Fresh"));
  await flush();
  settleOld(old);
  await flush();
  await act(async () => root.render(h(Probe)));
  expect(seen!.reading).toBe(false);
  expect(seen!.shown[id]?.displayName).toBe("Fresh");
  act(() => root.unmount());
}

it("the old connection's late answer does not replace the new one", () => run("ha", (old) => old.resolve(owner("Stale"))));
it("the old connection's late failure does not put the host back to reading", () => run("hb", (old) => old.reject(new Error("gone"))));
