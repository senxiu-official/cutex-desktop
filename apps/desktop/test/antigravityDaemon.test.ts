// r308 Google Antigravity (Gemini), main side: the create sends `{name, kind}` only whatever the renderer adds, and the
// sign-in status routes (GET reads, POST refresh with `{}`; 404 = an older cutex → null; refusals come back as such).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ clients: [] as any[], reply: null as unknown, fail: null as unknown }));
vi.mock("electron", () => ({ BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] }, dialog: {}, shell: {} }));
vi.mock("@cutex-desktop/cutex-client", () => {
  class CutexApiError extends Error {
    constructor(public status: number, public code: string, message: string) { super(message); }
  }
  return {
    CutexClient: class {
      request = vi.fn(async () => {
        if (fixture.fail) throw fixture.fail;
        return fixture.reply;
      });
      constructor(public endpoint: unknown) { fixture.clients.push(this); }
      host() { return new Promise(() => {}); }
    },
    readComponentOperation: (op: unknown) => op ?? null,
    CutexApiError,
    CutexUnreachableError: class extends Error {},
    EventFeed: class {},
    openStream: vi.fn(),
  };
});
import { CutexApiError } from "@cutex-desktop/cutex-client";
import { DaemonService } from "../src/main/daemon";

describe("Antigravity in main", () => {
  let service: DaemonService;
  beforeEach(() => {
    fixture.clients.length = 0;
    fixture.reply = null;
    fixture.fail = null;
    service = new DaemonService(() => {});
    service.useEndpoint({ baseUrl: "http://a.invalid", token: "fake" } as any, { remote: true });
  });
  afterEach(() => service.stop());
  const sent = () => fixture.clients.at(-1).request.mock.calls.at(-1);

  it("only forwards path overrides on Gemini detect and distinguishes omitted from reset", async () => {
    const name = "antigravity-runtime";
    for (const body of [{ name }, { name, paths: {} }, { name, paths: { agy: "D:\\bin\\agy.exe", node: "D:\\node.exe", npmPackages: "D:\\deps" } }]) {
      await service.runtimeSetupAction("detect", { ...body, ignored: true } as never);
      expect(sent()).toEqual(["POST", "/v2/components/runtime-setup/detect", { body }]);
    }
    expect(() => service.runtimeSetupAction("detect", { name: "kimi-runtime", paths: {} })).toThrow("invalid_request");
    expect(() => service.runtimeSetupAction("detect", { name, paths: { node: "relative" } })).toThrow("invalid_request");
    expect(() => service.runtimeSetupAction("install", { name, version: "v1", paths: {} })).toThrow("invalid_request");
    expect(() => service.runtimeSetupAction("refresh", { paths: {} })).toThrow("invalid_request");
  });

  it("create: `{name, kind:\"antigravity\"}` only", async () => {
    fixture.reply = { profile: { name: "gemini" } };
    await service.createProfile({ name: " gemini ", kind: "antigravity", preset: "gemini", baseUrl: "https://relay.example", model: "gemini-3.5-pro" } as never);
    const [method, path, { body }] = sent();
    expect([method, path]).toEqual(["POST", "/v2/profiles"]);
    expect(body).toEqual({ name: "gemini", kind: "antigravity" });
  });

  it("status: GET reads, POST refresh sends {}; unknown states fold into unavailable", async () => {
    fixture.reply = { contractVersion: 1, status: "signedOut", observedAt: null, cliVersion: "1.4.0", tier: null, models: [] };
    expect(await service.antigravityStatus()).toMatchObject({ status: "signedOut", cliVersion: "1.4.0" });
    expect(sent().slice(0, 2)).toEqual(["GET", "/v2/antigravity/status"]);
    fixture.reply = { contractVersion: 1, status: "brandNew", observedAt: "2026-12-01T00:00:00Z", cliVersion: null, tier: null, models: [] };
    expect(await service.refreshAntigravityStatus()).toEqual({ ok: true, status: expect.objectContaining({ status: "unavailable", observedAt: "2026-12-01T00:00:00Z" }) });
    const [method, path, { body }] = sent();
    expect([method, path, body]).toEqual(["POST", "/v2/antigravity/status/refresh", {}]);
  });

  it("an older cutex (404) reads null", async () => {
    fixture.fail = new (CutexApiError as any)(404, "not_found", "404 not_found");
    expect(await service.antigravityStatus()).toBeNull();
  });
});
