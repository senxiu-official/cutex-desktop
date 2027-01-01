// @vitest-environment jsdom
// Owner 2026-12-23: the artifact store's 10 GiB filled up. 设置 → 存储 → 成果库 shows used / limit with a bar, the limit
// (whole GiB inside the host's range, 恢复默认) and the size past which a file is registered by its path; the host's
// whole store, the Settings host's. A full-store refusal (publish form) and cutex's artifactsQuotaFull notice say it in
// the desktop's words, without the internal setting name, with a way to 设置 → 存储 → 成果库 for that host.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const GIB = 1024 ** 3;
const MIB = 1024 ** 2;
const fx = vi.hoisted(() => ({
  failure: "",
  settings: {} as Record<string, unknown>,
  patches: [] as unknown[],
  usage: null as unknown,
  hosts: [] as string[],
  /** When set, the next PATCH waits for it. */
  gate: null as null | Promise<void>,
}));
vi.mock("../src/renderer/src/bridge", () => ({
  api: {},
  apiFor: (hostId: string) => {
    fx.hosts.push(hostId);
    return {
      getSettings: async () => {
        if (fx.failure === "read") throw Error("host /private failed");
        return structuredClone(fx.settings);
      },
      patchSettings: async (p: { artifacts: Record<string, unknown> }) => {
        fx.patches.push(p);
        if (fx.failure === "save") throw Error("write /private failed");
        if (fx.gate) { const g = fx.gate; fx.gate = null; await g; }
        fx.settings = { ...fx.settings, artifacts: { ...(fx.settings.artifacts as object), ...p.artifacts } };
        return structuredClone(fx.settings);
      },
      artifactStoreUsage: async () => {
        if (fx.failure === "usage") throw Error("usage /private failed");
        return fx.usage;
      },
    };
  },
  bridge: { on: () => () => {} },
  onEvent: () => () => {},
  cleanIpcMessage: (m: string) => m,
}));
vi.mock("../src/renderer/src/i18n", async (original) => {
  const actual = await original<typeof import("../src/renderer/src/i18n")>();
  return { ...actual, useI18n: () => ({ t: actual.translate, locale: "en" }) };
});

import { artifactLimitsOf, quotaNoticeParts } from "../src/shared/artifactStore";
import { ArtifactStoreSection, inUnit, unitRange } from "../src/renderer/src/modules/storage/ArtifactStoreSection";
import { artifactsQuotaNoticeText, isArtifactsQuotaNotice } from "../src/renderer/src/lib/artifactsQuotaNotice";
import { translate } from "../src/renderer/src/i18n";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { en } from "../src/renderer/src/i18n/en";
import { zhCN as artifactsZh } from "../src/renderer/src/modules/artifacts/i18n";
import { en as artifactsEn } from "../src/renderer/src/modules/artifacts/i18n.en";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const VIEW = () => ({
  artifacts: { maxBlobBytes: 64 * MIB, hashExternalMaxBytes: GIB, quotaBytes: 10 * GIB, autoCapture: { enabled: false, patterns: [] } },
  artifactsDefault: { maxBlobBytes: 64 * MIB, hashExternalMaxBytes: GIB, quotaBytes: 10 * GIB, autoCapture: { enabled: false, patterns: [] } },
  artifactsRange: { maxBlobBytes: [64 * 1024, 16 * GIB], hashExternalMaxBytes: [0, 1024 * GIB], quotaBytes: [100 * MIB, 100 * 1024 * GIB], "autoCapture.patterns": [0, 64] },
});
const NOTICE = 'The artifact store is full (9.87 of 10.00 GiB): "weekly-report.md" was not published. Delete or archive old artifacts, or raise artifacts.quotaBytes in Settings.';

describe("limits and notice parsing", () => {
  it("reads the host's limits, defaults and ranges; null when any is missing (older cutex)", () => {
    expect(artifactLimitsOf(VIEW())).toEqual({
      value: { quotaBytes: 10 * GIB, maxBlobBytes: 64 * MIB },
      defaults: { quotaBytes: 10 * GIB, maxBlobBytes: 64 * MIB },
      range: { quotaBytes: [100 * MIB, 100 * 1024 * GIB], maxBlobBytes: [64 * 1024, 16 * GIB] },
    });
    expect(artifactLimitsOf({})).toBeNull();
    expect(artifactLimitsOf({ ...VIEW(), artifactsRange: { quotaBytes: [1, 2] } })).toBeNull();
    expect(artifactLimitsOf({ ...VIEW(), artifacts: { quotaBytes: "10" } })).toBeNull();
  });

  it("whole units inside the host's range; one decimal below one unit", () => {
    expect(unitRange([100 * MIB, 100 * 1024 * GIB], GIB)).toEqual([1, 102400]);
    expect(unitRange([64 * 1024, 16 * GIB], MIB)).toEqual([1, 16384]);
    expect(inUnit(500 * MIB, GIB)).toBe(0.5);
    expect(inUnit(10 * GIB, GIB)).toBe(10);
  });

  it("the notice's numbers and name; another wording gives the general line", () => {
    expect(quotaNoticeParts(NOTICE)).toEqual({ usedGiB: "9.87", quotaGiB: "10.00", name: "weekly-report.md" });
    expect(quotaNoticeParts("something else")).toBeNull();
    const text = artifactsQuotaNoticeText(NOTICE, translate);
    expect(text).toContain("9.87 of 10.00 GiB");
    expect(text).toContain("weekly-report.md");
    expect(text).not.toContain("quotaBytes");
    expect(artifactsQuotaNoticeText("other", translate)).toBe(translate("artifactsQuota.noticeGeneric"));
    expect(isArtifactsQuotaNotice({ systemKind: "artifactsQuotaFull" })).toBe(true);
    expect(isArtifactsQuotaNotice({ systemKind: "safetyBlock" })).toBe(false);
  });

  it("no message names the internal setting", () => {
    for (const cat of [zhCN, en] as Record<string, string>[]) {
      for (const [k, v] of Object.entries(cat)) if (k.startsWith("artifactsQuota.")) expect(v, k).not.toMatch(/quotaBytes|maxBlobBytes/);
    }
    const mod = readFileSync(join(__dirname, "../src/renderer/src/modules/artifacts/i18n.en.ts"), "utf8");
    expect(mod).not.toMatch(/quotaBytes/);
    // Archiving frees nothing (cutex counts every version's blob): the advice is to raise the limit or delete.
    for (const text of [zhCN["artifactsQuota.notice"], zhCN["artifactsQuota.noticeGeneric"], artifactsZh["artifacts.err.artifact_quota_exceeded"]]) expect(text).not.toContain("归档");
    for (const text of [en["artifactsQuota.notice"], en["artifactsQuota.noticeGeneric"], artifactsEn["artifacts.err.artifact_quota_exceeded"]]) expect(text).not.toMatch(/archiv/i);
  });
});

describe("设置 → 存储 → 成果库", () => {
  let root: Root | null = null;
  let div: HTMLDivElement;
  beforeEach(() => {
    fx.failure = "";
    fx.settings = VIEW();
    fx.patches = [];
    fx.hosts = [];
    fx.usage = { bytes: Math.round(9.5 * GIB), blobs: 40, artifacts: 12, versions: 40, quotaBytes: 10 * GIB, maxBlobBytes: 64 * MIB, hashExternalMaxBytes: GIB };
    div = document.createElement("div");
    document.body.append(div);
  });
  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    div.remove();
  });
  const render = async (hostId = "remote") => {
    root = createRoot(div);
    await act(async () => root!.render(h(ArtifactStoreSection, { hostId, connected: true })));
    await act(async () => { await Promise.resolve(); });
  };
  const field = (label: string) => div.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`) ?? [...div.querySelectorAll<HTMLInputElement>("input[type=text]")].find((i) => i.closest("[data-setting-row]")?.textContent?.includes(label))!;
  const type = async (input: HTMLInputElement, text: string) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      input.focus();
      set.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  };

  it("explains settings failures, retries reads and tolerates missing usage without exposing details", async () => {
    fx.failure = "read";
    await render();
    expect(div.innerHTML).not.toContain("/private");
    expect(div.textContent).toContain(translate("hostAction.readFailed"));
    fx.failure = "usage";
    await act(async () => div.querySelector<HTMLButtonElement>("[data-error-retry]")!.click());
    expect(div.querySelector("[role=alert]")).toBeNull();
    expect(field(translate("storage.artifacts.quota")).value).toBe("10");
    fx.failure = "save";
    await type(field(translate("storage.artifacts.quota")), "30");
    expect(div.textContent).toContain(translate("hostAction.saveFailed"));
    expect(div.innerHTML).not.toContain("/private");
    expect(fx.settings).toEqual(VIEW());
  });

  it("used against the limit with a bar, warning colours from 90%, on the Settings host", async () => {
    await render("remote");
    expect(fx.hosts.every((x) => x === "remote")).toBe(true);
    const bar = div.querySelector('[role="progressbar"]')!;
    expect(bar.getAttribute("aria-valuenow")).toBe("95");
    expect(bar.querySelector("span")!.className).toContain("bg-warn");
    expect(div.textContent).toContain("95%");
    expect(div.textContent).toContain(translate("storage.artifacts.counts", { artifacts: "12", versions: "40" }));
  });

  it("the limit in whole GiB: typing patches bytes, kept inside the host's range", async () => {
    await render();
    const quota = field(translate("storage.artifacts.quota"));
    expect(quota.value).toBe("10");
    await type(quota, "50");
    expect(fx.patches.at(-1)).toEqual({ artifacts: { quotaBytes: 50 * GIB } });
    await type(quota, "999999");
    expect(fx.patches.at(-1)).toEqual({ artifacts: { quotaBytes: 102400 * GIB } });
  });

  it("恢复默认 restores the default; the path threshold patches MiB", async () => {
    fx.settings = { ...VIEW(), artifacts: { ...VIEW().artifacts, quotaBytes: 40 * GIB } };
    await render();
    const blob = field(translate("storage.artifacts.maxBlob"));
    await type(blob, "256");
    expect(fx.patches.at(-1)).toEqual({ artifacts: { maxBlobBytes: 256 * MIB } });
    const quotaRow = [...div.querySelectorAll("[data-setting-row]")].find((r) => r.textContent?.includes(translate("storage.artifacts.quota")))!;
    const reset = quotaRow.querySelector<HTMLButtonElement>("button:not([disabled])")!;
    await act(async () => { reset.click(); await Promise.resolve(); await Promise.resolve(); });
    expect(fx.patches).toContainEqual({ artifacts: { quotaBytes: 10 * GIB } });
  });

  it("a reconnect while a save is on its way: the new read wins, the card is usable again, the late answer changes nothing", async () => {
    const { useApp } = await import("../src/renderer/src/store");
    const hosts = (epoch: number) => ({ active: "remote", hosts: [{ id: "remote", kind: "remote", label: "R", conn: { epoch } }] });
    useApp.setState({ hosts: hosts(1) as never });
    await render("remote");
    let release!: () => void;
    fx.gate = new Promise<void>((done) => { release = done; });
    const quota = field(translate("storage.artifacts.quota"));
    await type(quota, "20");
    expect(quota.disabled).toBe(true);
    // The host reconnects; its settings now say 30 GiB.
    fx.settings = { ...VIEW(), artifacts: { ...VIEW().artifacts, quotaBytes: 30 * GIB } };
    await act(async () => { useApp.setState({ hosts: hosts(2) as never }); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(field(translate("storage.artifacts.quota")).disabled).toBe(false);
    expect(field(translate("storage.artifacts.quota")).value).toBe("30");
    // The old PATCH answers late: it neither overwrites the newer read nor locks the card.
    await act(async () => { release(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
    expect(field(translate("storage.artifacts.quota")).disabled).toBe(false);
    expect(field(translate("storage.artifacts.quota")).value).toBe("30");
    // And it saves again.
    await type(field(translate("storage.artifacts.quota")), "40");
    expect(fx.patches.at(-1)).toEqual({ artifacts: { quotaBytes: 40 * GIB } });
    expect(field(translate("storage.artifacts.quota")).disabled).toBe(false);
  });

  it("usage that cannot be read: the text says so and the bar reports no value", async () => {
    fx.usage = null;
    await render();
    expect(div.textContent).toContain(translate("storage.artifacts.usageUnknown"));
    expect(div.querySelector('[role="progressbar"]')!.hasAttribute("aria-valuenow")).toBe(false);
  });

  it("an older host without the limits shows nothing", async () => {
    fx.settings = {};
    await render();
    expect(div.textContent).toBe("");
  });
});

describe("source: the full-store refusal and notice offer 设置 → 存储 → 成果库", () => {
  const src = (file: string) => readFileSync(join(__dirname, "../src/renderer/src", file), "utf8");
  it("publish form: artifact_quota_exceeded shows 调整成果库上限 for the form's host", () => {
    const text = src("modules/artifacts/Library.tsx");
    expect(text).toContain('setFull(r.error.code === "artifact_quota_exceeded")');
    expect(text).toContain("openStorageAt(STORAGE_ANCHOR.artifacts, hostId)");
  });
  it("owner notice: localized text and the same way there, for the notice's host", () => {
    const text = src("components/OwnerNotifyCard.tsx");
    expect(text).toContain("artifactsQuotaNoticeText(r.text, t)");
    expect(text).toContain("openStorageAt(STORAGE_ANCHOR.artifacts, hostId)");
    expect(src("lib/ownerNotifyStore.ts")).toContain("artifactsQuotaNoticeText(record.text, translate)");
  });
  it("opening the storage page at an anchor can pick the Settings host", () => {
    expect(src("lib/storageLinks.ts")).toMatch(/if \(hostId\) setSettingsHost\(hostId\)/);
  });
});
