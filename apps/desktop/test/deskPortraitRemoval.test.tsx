// @vitest-environment jsdom
// Owner 2026-12-04: 「桌面立绘」 is removed (「删掉，从来没用过」): no setting, no bridge, no provider portrait behind
// the desktop (no cover: the sky scene). And the approval cards' cutex source chip wears cutex's own mark
// (「右上那个cutex为啥不用cutex 图标？」), not a generic icon.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string) => key, locale: "zh-CN" }) }));

const { ApprovalSource } = await import("../src/renderer/src/components/ApprovalSource");
const { Backdrop } = await import("../src/renderer/src/modules/home/Parts");
const ROOT = join(__dirname, "..");
const SRC = join(ROOT, "src/renderer/src");

describe("桌面立绘 is gone", () => {
  it("no settings card, renderer store, mock, shared contract or main handler", () => {
    for (const f of ["components/settings/LaunchArtSettings.tsx", "lib/launchArt.ts", "dev/mockLaunchArt.ts"]) expect(existsSync(join(SRC, f)), f).toBe(false);
    for (const f of ["src/shared/launchArt.ts", "src/main/launchArt.ts"]) expect(existsSync(join(ROOT, f)), f).toBe(false);
    for (const f of ["src/preload/index.ts", "src/shared/ipc.ts", "src/main/index.ts", "src/main/invokeAllowlist.ts", "src/main/registerPackIpc.ts", "src/main/registerWindowIpc.ts"]) expect(readFileSync(join(ROOT, f), "utf8"), f).not.toMatch(/launchArt|LAUNCH_ART/);
  });
  it("no strings left in any catalog", () => {
    for (const f of ["i18n/zh-CN.ts", "i18n/en.ts", "i18n/zh-Hant-CN.ts", "i18n/zh-Hant-TW.ts", "modules/home/i18n.ts", "modules/home/i18n.en.ts"]) {
      const s = readFileSync(join(SRC, f), "utf8");
      expect(s, f).not.toMatch(/"appearance\.launchArt|"home\.artCredit"|"home\.cover\.art"/);
      // 立绘 itself stays (外观's avatar portraits); the launcher / desktop art's names do not.
      expect(s, f).not.toMatch(/启动页立绘|桌面立绘|[啓啟]動頁立繪|桌面立繪|launch art/i);
    }
  });
  it("the background without a cover is the sky scene, never a portrait", () => {
    const html = renderToStaticMarkup(h(Backdrop, { cover: null }));
    expect(html).toContain('data-home-backdrop="scene"');
    expect(html).not.toContain("<img");
    expect(renderToStaticMarkup(h(Backdrop, { cover: "data:image/png;base64,AA" }))).toContain('data-home-backdrop="cover"');
  });
});

describe("the cutex source chip", () => {
  it("wears the cutex mark (the logo as a mask in the text colour), not a lucide icon", () => {
    const html = renderToStaticMarkup(h(ApprovalSource, { source: "cutex" }));
    expect(html).toContain("data-cutex-mark");
    expect(html).toMatch(/mask:url\(/);
    expect(html).toContain("bg-current");
    expect(html).not.toContain("<svg");
    expect(html).toContain("approvalSource.cutex");
  });
  it("the other sources keep their icons", () => {
    for (const source of ["native", "mcp"] as const) {
      const html = renderToStaticMarkup(h(ApprovalSource, { source }));
      expect(html, source).toContain("<svg");
      expect(html, source).not.toContain("data-cutex-mark");
    }
  });
});
