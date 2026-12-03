// cutex human-agent-avatar-mode (r318): main puts `avatarMode` on POST /v2/human/agents only when the renderer asks
// (inherit = 跟随 Profile, fixed = a face picked on 新建智能体); anything else, or nothing, keeps the old request.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const fixture = vi.hoisted(() => ({ clients: [] as any[] }));
vi.mock("electron", () => ({ BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] }, dialog: {}, shell: {} }));
vi.mock("@cutex-desktop/cutex-client", () => ({
  CutexClient: class {
    request = vi.fn(async () => ({ cutexSessionId: "new-agent" }));
    constructor(public endpoint: unknown) { fixture.clients.push(this); }
    host() { return new Promise(() => {}); }
  },
  CutexApiError: class extends Error {},
  CutexUnreachableError: class extends Error {},
  EventFeed: class {},
  openStream: vi.fn(),
}));
import { DaemonService } from "../src/main/daemon";

describe("human-agent-avatar-mode on create", () => {
  let service: DaemonService;
  beforeEach(() => {
    fixture.clients.length = 0;
    service = new DaemonService(() => {});
  });
  afterEach(() => service.stop());

  it("sends inherit / fixed when asked, never otherwise", async () => {
    service.useEndpoint({ baseUrl: "http://a.invalid", token: "fake" } as any, { remote: true });
    const c = fixture.clients.at(-1);
    const body = () => c.request.mock.calls.at(-1)[2].body;
    await service.createAgent({ name: "Ada", start: true, avatarMode: "inherit" });
    expect(body()).toMatchObject({ name: "Ada", avatarMode: "inherit" });
    await service.createAgent({ name: "Bo", start: true, avatarMode: "fixed" });
    expect(body()).toMatchObject({ avatarMode: "fixed" });
    await service.createAgent({ name: "Cy", start: true });
    expect(body()).not.toHaveProperty("avatarMode");
    await service.createAgent({ name: "Di", start: true, avatarMode: "other" as never });
    expect(body()).not.toHaveProperty("avatarMode");
  });

  it("新建智能体 asks only on a host with the capability; 跟随 Profile stores no face, a fixed agent still gets its face", () => {
    const page = readFileSync(join(__dirname, "../src/renderer/src/modules/agent-config/NewAgentPage.tsx"), "utf8");
    expect(page).toContain('!features.has(HUMAN_AGENT_AVATAR_MODE_FEATURE) ? null : avatarFollow ? "inherit" : avatar ? "fixed" : null');
    expect(page).toContain('if (createAvatarMode === "inherit") return;');
    expect(page).toContain('createAvatarMode === "fixed" && r.avatarMode === "fixed"');
    expect(page).toContain("follow={features.has(HUMAN_AGENT_AVATAR_MODE_FEATURE) ?");
  });
});
