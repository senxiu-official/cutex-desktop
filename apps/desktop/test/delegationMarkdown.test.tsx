// @vitest-environment jsdom
// Text another agent wrote in a delegation (review of 5a0d1d51c, item 1): its images, file links and `cutex:`
// references never reach this desktop's hosts — nothing goes through hostApi, no local image loads — whatever
// conversation is selected; external links stay links. A cut preview's cut block is plain text: a half URL is no link.
import { act, createElement as h, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const read = vi.fn(() => new Promise(() => {}));
  return {
    read,
    hostApi: vi.fn(() => ({ fsFile: read, hostFile: read, browseDirs: read })),
    state: { sidebar: null, byHost: {}, hosts: null, selectedId: "local\u0000helper", features: new Set(["fs-file-read"]) } as Record<string, unknown>,
  };
});
vi.mock("../src/renderer/src/store", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return {
    ...real,
    hostApi: mocks.hostApi,
    useApp: Object.assign((select: (s: unknown) => unknown) => select(mocks.state), { getState: () => mocks.state, subscribe: () => () => {}, setState: () => {} }),
  };
});
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key, locale: "en" }) }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ contextMenu: () => () => {}, openMenuFrom: vi.fn() }));
vi.mock("../src/renderer/src/bridge", () => ({ api: { openExternal: vi.fn() }, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (value: string) => value }));
vi.mock("../src/renderer/src/components/CutexLink", () => ({
  CutexLink: ({ children }: { children: ReactNode }) => h("span", { "data-cutex-link": "" }, children),
  CutexImage: () => h("span", { "data-cutex-image": "" }),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { DelegationMarkdown } = await import("../src/renderer/src/components/DelegationMarkdown");
const { cutPreview } = await import("../src/renderer/src/lib/markdownPreview");

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  mocks.hostApi.mockClear();
  mocks.read.mockClear();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
async function render(node: ReactNode) {
  await act(async () => root.render(node));
  await act(async () => new Promise((r) => setTimeout(r, 0)));
}

const REMOTE = [
  "Done. See ![shot](shots/progress.png) and [the log](logs/run.txt) and [home](/home/remote/a.txt).",
  "",
  "![chart](cutex:artifact/chart-1) by [@bob](cutex:agent/cutex.12345678-1234-7234-8234-000000000001).",
  "",
  "Docs: [site](https://docs.example.invalid/a__b).",
].join("\n");

describe("DelegationMarkdown", () => {
  it("nothing is read through a host and no local image loads; the words and external links stay", async () => {
    await render(h(DelegationMarkdown, { text: REMOTE }));
    expect(mocks.hostApi).not.toHaveBeenCalled();
    expect(mocks.read).not.toHaveBeenCalled();
    expect(host.querySelector("img")).toBeNull();
    expect(host.querySelector("[data-cutex-image]")).toBeNull();
    expect(host.textContent).toContain("the log");
    expect(host.querySelector<HTMLAnchorElement>("a[href^='https://']")?.getAttribute("href")).toBe("https://docs.example.invalid/a__b");
  });

  it("the same for a cut preview and a compact note", async () => {
    await render(h("div", null, h(DelegationMarkdown, { text: cutPreview(REMOTE + "\n\n" + "x".repeat(400)), preview: true }), h(DelegationMarkdown, { text: REMOTE, compact: true })));
    expect(mocks.hostApi).not.toHaveBeenCalled();
    expect(host.querySelector("img")).toBeNull();
  });

  it("a cut preview: the half link is plain text (no link); whole blocks keep their URLs as written", async () => {
    const text = cutPreview("Docs: [site](https://docs.example.invalid/a__b).\n\nDetails in [review](https://docs.example.invalid/review/" + "cut".repeat(200));
    await render(h(DelegationMarkdown, { text, preview: true }));
    const links = [...host.querySelectorAll<HTMLAnchorElement>("a")].map((a) => a.getAttribute("href"));
    expect(links).toEqual(["https://docs.example.invalid/a__b"]);
    const tail = host.querySelector("[data-preview-cut]")!;
    expect(tail.textContent).toMatch(/^Details in \[review\]\(https:\/\/docs\.example\.invalid\/review\/cut.*…$/);
    expect(tail.querySelector("a")).toBeNull();
  });

  it("a short message ending with its own 「…」 keeps its last line", async () => {
    await render(h(DelegationMarkdown, { text: "任务状态\n\n请勿合并，等负责人确认…", preview: true }));
    expect(host.textContent).toContain("请勿合并，等负责人确认…");
    expect(host.querySelector("[data-preview-cut]")).toBeNull();
  });
});
