// Owner 2026-12-04: 「为什么底下状态栏有一个空行」 — the composer kept a 20 px notice line reserved under its toolbar;
// then 「改成没内容时不占地方 —— 那可能会导致jitter……改成气泡或者飘浮的」. The notice / multi-line hint is now a float
// (components/ComposerNotice) that takes no room: nothing when there is nothing to say, absolutely placed otherwise.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement as h, createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ComposerNotice } from "../src/renderer/src/components/ComposerNotice";

const anchor = createRef<HTMLElement>();
const html = (notice: { text: string; tone?: string } | null, hint: string | null) => renderToStaticMarkup(h(ComposerNotice, { anchor, notice, hint }));

describe("ComposerNotice", () => {
  it("nothing to say: nothing at all (no reserved row)", () => {
    expect(html(null, null)).toBe("");
  });
  it("a notice: the toast face, announced (role=status), floating out of the layout", () => {
    const out = html({ text: "已中断" }, "Ctrl+Enter 发送");
    expect(out).toMatch(/class="pointer-events-none absolute right-4 bottom-full[^"]*"/);
    expect(out).toContain('role="status"');
    expect(out).toContain("float float-toast");
    expect(out).toContain("已中断");
    expect(out).not.toContain("Ctrl+Enter 发送");
  });
  it("an error leads with its tone; the multi-line hint floats the same way when there is no notice", () => {
    expect(html({ text: "发送失败", tone: "error" }, null)).toContain('data-tone="error"');
    const hint = html(null, "Ctrl+Enter 发送");
    expect(hint).toContain('data-testid="composer-multiline-hint"');
    expect(hint).toContain("absolute");
  });
  it("the composer no longer reserves a line under its toolbar", () => {
    const src = readFileSync(join(__dirname, "../src/renderer/src/components/Composer.tsx"), "utf8");
    expect(src).not.toContain('className="flex h-5 min-w-0 items-center justify-end" data-testid="composer-notice-slot"');
    expect(src).toContain("<ComposerNotice anchor={rootRef}");
    expect(src).toMatch(/ref=\{rootRef\} className="side-col side-col-composer relative /);
  });
});
