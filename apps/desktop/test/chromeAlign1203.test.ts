// Composer status line, conversation header and icon-button sizes (owner 2026-12-03, three screenshots):
//   P1 the delegation hint uses both input lines and never folds the requester's name; ■ and ↑ sit side by side;
//   P3 the header's words share a baseline, the path is in the line's face, 花费 and 服务 are one tag shape;
//   P4 the window buttons are the Shelf group's size (28 px / 16 px icon), pane headers 24 px / 14 px, 2 px apart.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BAR_ICON, ICON_GHOST, PANE_ICON, PANE_ICON_GHOST, TAG_BUTTON } from "../src/renderer/src/components/Button";

const src = (p: string) => readFileSync(join(__dirname, "../src/renderer/src", p), "utf8");

describe("P1 the composer during a delegation turn", () => {
  const overlay = src("components/DelegationComposer.tsx");
  it("puts the title on its own second line and keeps the requester whole", () => {
    expect(overlay).toMatch(/data-delegation-overlay="" className="[^"]*grid grid-cols-\[20px_minmax\(0,1fr\)\]/);
    expect(overlay).toContain('className="col-start-2 min-w-0 truncate" data-delegation-overlay-title=""');
    expect(overlay).toContain('<span className="flex max-w-full shrink-0" data-delegation-requester=""><Who');
  });
  it("keeps ■ and ↑ adjacent: the send menu's slot comes before ■ (发送区 A: test/composerSendRow)", () => {
    const composer = src("components/Composer.tsx");
    const slot = composer.indexOf('data-delegation-menu-slot=""');
    const stop = composer.indexOf('data-stop-button=""');
    const send = composer.indexOf('data-send-button=""');
    expect(slot).toBeGreaterThan(0);
    expect(slot).toBeLessThan(stop);
    expect(stop).toBeLessThan(send);
  });
});

describe("P3 the conversation header", () => {
  const header = src("components/ConversationHeader.tsx");
  it("aligns line 1's words on one baseline, icons centred", () => {
    expect(header).toContain('data-conv-left="" className="flex min-w-0 flex-1 items-baseline');
    expect(header).toMatch(/ctrlBtn\(look === "important" \? "text-warn" : "text-muted"\)\} self-center/);
  });
  it("shows the path in the line's own face", () => {
    expect(header).toMatch(/data-conv-item="cwd" className="min-w-0 shrink-\[10\] truncate" style=/);
  });
  it("draws 花费 and 服务 as the same tag", () => {
    expect(src("components/AgentSpendChip.tsx")).toContain("${TAG_BUTTON} bg-surface-2 text-muted");
    expect(src("components/ServiceLinks.tsx")).toContain("className={`${TAG_BUTTON} ${open");
    expect(TAG_BUTTON).toContain("h-[18px]");
  });
});

describe("P4 icon buttons: two sizes, one gap", () => {
  it("bar buttons are 28 px with a 16 px icon, pane buttons 24 px with a 14 px icon", () => {
    expect(ICON_GHOST).toContain("size-7");
    expect(PANE_ICON_GHOST).toContain("size-6");
    expect([BAR_ICON, PANE_ICON]).toEqual([16, 14]);
  });
  it("the window buttons use the bar size, like the Shelf group beside them", () => {
    const w = src("components/WindowControls.tsx");
    expect(w).toContain("const BUTTON = `${btnShape({ icon: true })} text-muted`;");
    expect(w).not.toContain("w-9");
    expect(w).toContain("<Minus size={BAR_ICON} />");
  });
  it("a Shelf card's head uses the pane size, 2 px apart", () => {
    const card = src("components/side/SideCard.tsx");
    expect(card).toContain("const ICON_BTN = PANE_ICON_GHOST;");
    expect(card).not.toMatch(/size=\{13\}/);
    expect(card).toContain("flex shrink-0 items-center gap-0.5 transition-opacity");
  });
});
