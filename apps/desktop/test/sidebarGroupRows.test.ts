// Sidebar group rows (owner 2026-12-02 / 12-03): 「工作」 is now 「快速对话」 / "Quick chats"; 文件夹 / 系统行 titles always have
// the band's colour and the stuck ones read as one seamless band, a line only on its edge toward the rows (lineKeys); an earlier 虚线 / 灰底条 system-row style goes back to 无线 once; 「布局改动暂存本机」 shows only when the
// 记忆主机 is unreachable, a write failed, or writes have waited ~5 s — not for the normal write on its way.
import { describe, expect, it } from "vitest";
import { BAND_FADE_PX, coverKeys, lineKeys } from "../src/renderer/src/lib/rosterStick";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { migrateSystemRows, SYSTEM_ROWS_REV } from "../src/renderer/src/lib/prefs";
import { LAYOUT_PENDING_NOTICE_MS, layoutStatusKey } from "../src/renderer/src/lib/userLayoutView";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { en } from "../src/renderer/src/i18n/en";
import { zhHantCN } from "../src/renderer/src/i18n/zh-Hant-CN";

describe("快速对话", () => {
  it("the quick-chats group is 快速对话 / Quick chats everywhere, and 快速会话 is gone", () => {
    expect([zhCN["sidebar.chats"], en["sidebar.chats"], zhHantCN["sidebar.chats"]]).toEqual(["快速对话", "Quick chats", "快速對話"]);
    expect(Object.values(zhCN).some((v) => v.includes("快速会话"))).toBe(false);
    expect(zhCN["agentPicker.chats"]).toBe("快速对话");
  });
});

/** The value of linear keyframes at scroll s (as the animation runs them). */
const sample = <K extends { offset: number }>(keys: K[], s: number, max: number, field: (k: K) => number) => {
  const o = s / max;
  const i = keys.findIndex((k) => k.offset >= o);
  if (i === -1) return field(keys.at(-1)!);
  if (keys[i]!.offset === o || i === 0) return field(keys[i]!);
  const a = keys[i - 1]!, b = keys[i]!;
  return field(a) + ((field(b) - field(a)) * (o - a.offset)) / (b.offset - a.offset);
};

describe("无缝的黑条: the stuck band's edge line (owner 2026-12-03)", () => {
  // Three stacking titles in a 300px list (scroll 0..1000): A, B (this one), C.
  const A = { header: { top: 0, height: 28 }, slot: { top: 0, bottom: 56 } };
  const B = { header: { top: 400, height: 28 }, slot: { top: 28, bottom: 28 } };
  const C = { header: { top: 800, height: 28 }, slot: { top: 56, bottom: 0 } };
  const s1 = 400 + 28 + 28 - 300, s2 = 400 - 28; // B: bottom stack below 156, top stack above 372.
  const a1 = 0 + 28 + 56 - 300; // A leaves the bottom stack at −216 (never in it).
  const c2 = 800 - 56; // C joins the top stack at 744.
  const keys = lineKeys(B, A, C, 300, 1000)!;
  const opacity = (s: number) => sample(keys, s, 1000, (k) => k.opacity);
  const y = (s: number) => sample(keys, s, 1000, (k) => k.y);

  it("over the highest title of the bottom stack, at its top edge", () => {
    expect(a1).toBeLessThan(0);
    expect(opacity(0)).toBe(1);
    expect(y(0)).toBe(0);
    expect(opacity(s1 - BAND_FADE_PX / 2)).toBeCloseTo(0.5);
    expect(opacity(s1)).toBe(0); // Reached its place: no line where it rests.
  });
  it("under the lowest title of the top stack, at its bottom edge; gone once the next title is stuck under it", () => {
    expect(opacity((s1 + s2) / 2)).toBe(0);
    expect(opacity(s2 + BAND_FADE_PX)).toBe(1);
    expect(y(s2 + BAND_FADE_PX)).toBe(27);
    expect(opacity(c2 - 1)).toBe(1);
    expect(opacity(c2 + BAND_FADE_PX)).toBe(0); // C carries the edge now: never a line between two stuck titles.
    expect(opacity(1000)).toBe(0);
  });
  it("while one of its 项目 titles is stuck right under it, that title's cover has the line instead", () => {
    const covered = lineKeys(B, A, C, 300, 1000, [[450, 600]])!;
    const o = (s: number) => sample(covered, s, 1000, (k) => k.opacity);
    expect(o(440)).toBe(1);
    expect(o(450 + BAND_FADE_PX)).toBe(0);
    expect(o(520)).toBe(0);
    expect(o(600)).toBe(1);
  });
  it("the bottom stack's highest title: the next one up takes the line as it joins the stack", () => {
    // C at the bottom with B still stuck above it: only B's line (C's own top edge is inside the band).
    const cKeys = lineKeys(C, B, null, 300, 1000)!;
    expect(sample(cKeys, 0, 1000, (k) => k.opacity)).toBe(0);
    expect(sample(cKeys, s1 + BAND_FADE_PX, 1000, (k) => k.opacity)).toBe(1);
  });
  it("a list that does not scroll: none", () => {
    expect(lineKeys(B, null, null, 300, 0)).toBeNull();
  });
  it("the stylesheet: the band is always there, square and edge to edge, with no ring or shadow; the line is the ::after", () => {
    const css = readFileSync(join(__dirname, "../src/renderer/src/styles.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const rule = (sel: string) => { const at = css.indexOf(`${sel} {`); expect(at, sel).toBeGreaterThan(-1); return css.slice(at, css.indexOf("}", at)); };
    const edge = 'nav[data-sidebar-roster="roster"][data-stick-js]:not([data-stick-off]) [data-stick="edge"]';
    expect(rule(`${edge}::before`)).toContain("background: var(--stick-band)");
    expect(rule(`${edge}::before`)).not.toMatch(/opacity|box-shadow|border-radius/);
    expect(rule(`${edge}::after`)).toContain("height: 1px");
    expect(rule(`${edge}::after`)).toContain("opacity: 0");
    expect(css).not.toContain("--stick-band-inset");
    expect(rule('[data-sidebar-roster="kept"] [data-stick="edge"]::before')).toContain("background: var(--stick-band)");
    expect(rule('nav[data-sidebar-roster="roster"]:not([data-stick-off]) [data-stick="project"] > [data-stick-cover]')).toContain("box-shadow: 0 1px 0 0 var(--stick-band-line)");
  });
});

describe("a 项目 title's cover", () => {
  it("hidden until the title leaves its place (top − stickTop), full BAND_FADE_PX later, and it stays while the title is off its place", () => {
    const keys = coverKeys(400, 56, 300, 1000)!;
    const at = (s: number) => {
      const o = s / 1000;
      const i = keys.findIndex((k) => k.offset >= o);
      if (keys[i]!.offset === o || i === 0) return keys[i]!.opacity;
      const a = keys[i - 1]!, b = keys[i]!;
      return a.opacity + ((b.opacity - a.opacity) * (o - a.offset)) / (b.offset - a.offset);
    };
    expect(at(0)).toBe(0);
    expect(at(344)).toBe(0);
    expect(at(344 + BAND_FADE_PX / 2)).toBeCloseTo(0.5);
    expect(at(344 + BAND_FADE_PX)).toBe(1);
    expect(at(1000)).toBe(1);
  });
  it("a folded project (no room to move) or a list that does not scroll: none", () => {
    expect(coverKeys(400, 56, 0, 1000)).toBeNull();
    expect(coverKeys(400, 56, 300, 0)).toBeNull();
    expect(coverKeys(2000, 0, 300, 1000)).toBeNull(); // Never reaches its place's top within the scroll range.
  });
  it("is drawn without a CSS container query (settingsCard guard, 26d3f9c75)", () => {
    const css = readFileSync(join(__dirname, "../src/renderer/src/styles.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css).not.toMatch(/scroll-state/);
    expect(css).toMatch(/\[data-stick="project"\] > \[data-stick-cover\] \{[^}]*opacity: 0;/);
  });
});

describe("系统行样式", () => {
  it("an earlier 虚线 / 灰底条 goes back to 无线 once; a pick at the current revision sticks", () => {
    expect(SYSTEM_ROWS_REV).toBe(2);
    expect(migrateSystemRows("band", 1)).toBe("plain");
    expect(migrateSystemRows("line", 1)).toBe("plain");
    expect(migrateSystemRows("band", undefined)).toBe("plain");
    expect(migrateSystemRows("band", 2)).toBe("band");
    expect(migrateSystemRows("line", 2)).toBe("line");
  });
});

describe("布局改动暂存本机", () => {
  const host = { instanceId: "i-1", label: "WORKSTATION" } as never;
  const base = { memoryHost: host, status: "synced", error: null, pending: 0 };
  it("not for a write still on its way", () => {
    expect(layoutStatusKey({ ...base, pending: 1 }, 0)).toBeNull();
    expect(layoutStatusKey({ ...base, pending: 2 }, LAYOUT_PENDING_NOTICE_MS - 1)).toBeNull();
    expect(layoutStatusKey(base, 0)).toBeNull();
  });
  it("after the writes waited too long, a failed write, or an unreachable host", () => {
    expect(layoutStatusKey({ ...base, pending: 1 }, LAYOUT_PENDING_NOTICE_MS)).toBe("layoutMemory.offline");
    expect(layoutStatusKey({ ...base, error: "layout_revision_conflict" }, 0)).toBe("layoutMemory.offline");
    expect(layoutStatusKey({ ...base, status: "offline", pending: 1 }, 0)).toBe("layoutMemory.offline");
  });
  it("missing / unsupported as before; no 记忆主机: nothing", () => {
    expect(layoutStatusKey({ ...base, status: "missing" }, 0)).toBe("layoutMemory.missing");
    expect(layoutStatusKey({ ...base, status: "unsupported" }, 0)).toBe("layoutMemory.unsupported");
    expect(layoutStatusKey({ ...base, memoryHost: null, status: "offline" }, 0)).toBeNull();
  });
});
