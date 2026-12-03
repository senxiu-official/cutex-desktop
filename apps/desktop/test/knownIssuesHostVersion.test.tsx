// Owner 2026-12-01: Settings → 关于 → 已知问题 still listed the "cutex 0.1.1" Windows entries while the
// connected host ran r306 (package 0.1.5). The section matched `appliesTo.cutex` against
// `cutexBuild.release`, which our own builds set to "r306" (no version), so every range counted as unknown.
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ state: { hosts: null } as Record<string, unknown> }));

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string) => key, locale: "en" }),
}));
vi.mock("../src/renderer/src/store", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useApp: Object.assign((select: (s: unknown) => unknown) => select(fx.state), { getState: () => fx.state, setState: () => {}, subscribe: () => () => {} }),
}));
vi.mock("../src/renderer/src/lib/update", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useUpdateStatus: () => ({ state: "idle", current: { version: "0.2.10" } }),
}));
const text = (en: string) => ({ "zh-CN": `中文 ${en}`, en });
vi.mock("../src/renderer/src/modules/about/knownIssues", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  // A fetched (release branch) list that still carries an old-host entry.
  useKnownIssues: () => ({
    source: "github",
    fetchedAt: "2026-12-01T00:00:00Z",
    issues: [
      { id: "always", title: text("Always"), body: text("Always body") },
      { id: "winSandbox", title: text("Old host"), body: text("Old host body"), fixedIn: "cutex 0.1.2", appliesTo: { cutex: "<0.1.2" } },
    ],
  }),
}));

const { KnownIssuesSection } = await import("../src/renderer/src/modules/about/AboutSections");

const shownWith = (cutexBuild: unknown) => {
  fx.state = { hosts: { active: "local", hosts: [{ id: "local", conn: { cutexBuild } }] } };
  const html = renderToStaticMarkup(h(KnownIssuesSection));
  return [...html.matchAll(/data-issue="([^"]+)"/g)].map((m) => m[1]);
};

describe("已知问题 against the connected host's version", () => {
  it("hides old-host entries on our own r306 builds and on public 0.2.x hosts", () => {
    expect(shownWith({ version: "0.1.5", release: "r306", commit: "58f85d8e", builtAt: null, profile: "release", channel: "main" })).toEqual(["always"]);
    expect(shownWith({ version: "0.1.5", release: "0.2.6", commit: "ca0bfb3f", builtAt: null, profile: "release", channel: "release" })).toEqual(["always"]);
  });

  it("shows them on an old host and when the version is unknown", () => {
    expect(shownWith({ version: "0.1.1", release: "0.1.1", commit: null, builtAt: null, profile: "release", channel: "release" })).toEqual(["always", "winSandbox"]);
    expect(shownWith(null)).toEqual(["always", "winSandbox"]);
    expect(shownWith({ version: "?", release: null, commit: null, builtAt: null, profile: "debug", channel: "main" })).toEqual(["always", "winSandbox"]);
  });
});
