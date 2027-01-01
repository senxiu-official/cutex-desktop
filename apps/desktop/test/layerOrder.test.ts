// @vitest-environment jsdom
// Menus / popovers / tooltips are always on top (owner 2026-10-23: the 「独占」 foretell outline crossed the open
// Shelf ⋯ menu). The order (styles.css 「Layers」): panes ≤ 39 < Settings Shelf 45 < drag shields 47 < foretell / drop
// previews 48 < drop labels / ghost 49 < dialogs 150 < menus / popovers 160 < toasts 170 < tooltips 180 — and since a popover inside a pane can
// never rise above a window-level layer (its card's stacking context), the preview layers leave a hole where each
// open popover is (lib/overlayHoles).
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { holesClip, openPopoverBoxes, POPOVER_SELECTOR } from "../src/renderer/src/lib/overlayHoles";

const src = (p: string) => readFileSync(resolve(__dirname, "../src/renderer/src", p), "utf8");
const zs = (text: string) => [...text.matchAll(/\bz-\[(\d+)\]|\bz-(\d+)\b/g)].map((m) => Number(m[1] ?? m[2]));

describe("the layer order", () => {
  it("foretell and drop previews: above the panes and the Settings Shelf, under every menu / popover (< 50)", () => {
    const z = Number(/z-index: (\d+);/.exec(src("components/foretell.css").split(".foretell-layer {")[1]!)![1]);
    expect(z).toBeGreaterThan(45);
    expect(z).toBeLessThan(50);
    for (const p of ["components/side/SideDndLayer.tsx", "components/WorkspaceDndLayer.tsx"]) {
      const all = zs(src(p));
      expect(all.length).toBeGreaterThan(0);
      for (const n of all) {
        expect(n, p).toBeGreaterThanOrEqual(47);
        expect(n, p).toBeLessThan(50);
      }
    }
  });

  // The window-level table (040 §2.1, owner 2026-11-05): dialogs 150… < floats 160… < toasts 170… < tooltips 180…,
  // all over every preview layer (< 50).
  const BAND = { dialog: [150, 159], float: [160, 169], toast: [170, 179], tip: [180, 189] } as const;
  const surfaces: [string, RegExp, keyof typeof BAND][] = [
    ["components/Overlays.tsx", /role="menu"[\s\S]{0,80}?className="float fixed z-\[(\d+)\]/, "float"],
    ["components/Menu.tsx", /data-popover=\{open \? "" : undefined\}\s+className={`float (?:float-scroll )?absolute bottom-full z-\[(\d+)\]/, "float"],
    ["components/SlashPalette.tsx", /data-popover="" className="float absolute [^"]*z-\[(\d+)\]/, "float"],
    ["components/ComposerPanels.tsx", /data-popover="" className={`float absolute [^`]*z-\[(\d+)\]/, "float"],
    ["components/MenuFlyout.tsx", /data-flyout="" data-popover="" className="fixed z-\[(\d+)\]/, "float"],
    ["components/StatusChip.tsx", /data-popover="" className={`float float-scroll absolute [^`]*z-\[(\d+)\]/, "float"],
    ["components/PendingOwnerNotes.tsx", /data-popover="" className="float absolute [^"]*z-\[(\d+)\]/, "float"],
    ["components/GoalBar.tsx", /popover idleBorder="border-transparent" className="float absolute [^"]*z-\[(\d+)\]/, "float"],
    ["components/HostPicker.tsx", /role="listbox" data-popover="" [^>]*z-\[(\d+)\]/, "float"],
    ["components/HostSwitcher.tsx", /role="menu" className="float float-scroll absolute [^"]*z-\[(\d+)\]/, "float"],
    ["components/settings/FontCombo.tsx", /role="listbox" data-popover="" className="float absolute [^"]*z-\[(\d+)\]/, "float"],
    ["components/settings/Form.tsx", /role="note" data-popover="" [^>]*className="float fixed z-\[(\d+)\]/, "float"],
    ["components/RestoreBanner.tsx", /role="dialog" [^>]*z-\[(\d+)\]/, "float"],
    ["modules/status-capsule/StatusCapsule.tsx", /role="menu" className="float absolute [^"]*z-\[(\d+)\]/, "float"],
    ["components/AnchoredPanel.tsx", /className={`float fixed z-\[(\d+)\]/, "float"],
    ["modules/quick-switch/Palette.tsx", /fixed inset-0 z-\[(\d+)\]/, "dialog"],
    ["components/side/ShelfToast.tsx", /data-shelf-toast="" className="[^"]*z-\[(\d+)\]/, "toast"],
    ["components/DeskPerformanceNotice.tsx", /data-desk-performance-notice="" className="[^"]*z-\[(\d+)\]/, "toast"],
    ["components/WidthTip.tsx", /fixed z-\[(\d+)\]/, "tip"],
    ["components/Overlays.tsx", /data-menu-info-tip="" [^>]*className="tip fixed z-\[(\d+)\]/, "tip"],
  ];

  it("dialogs 150 < floats 160 < toasts 170 < tooltips 180, every one over the preview layers", () => {
    for (const [p, re, band] of surfaces) {
      const m = re.exec(src(p));
      expect(m, p).not.toBeNull();
      const z = Number(m![1]);
      expect(z, `${p} (${band})`).toBeGreaterThanOrEqual(BAND[band][0]);
      expect(z, `${p} (${band})`).toBeLessThanOrEqual(BAND[band][1]);
    }
    expect(src("lib/tips.ts")).toContain('zIndex: "180"');
  });

  // The dialogs draw their scrim with lib/dialogShell (P0-2): its layers are the dialog band (test/dialogShell.test.ts
  // checks every overlay dialog uses it).
  // The per-file checks the dialogs had before the shell: each still draws its scrim there, at its own layer.
  const DIALOG_FILES: [string, number][] = [
    ["components/AgentListDialog.tsx", 150], ["components/JobParts.tsx", 150], ["modules/projects/MemberPicker.tsx", 150],
    ["modules/projects/DirectorRotationDialog.tsx", 150], ["modules/claude-accounts/AccountFlow.tsx", 150],
    ["modules/jobs/MarkExternalDialog.tsx", 150], ["modules/usage/UsagePage.tsx", 150], ["components/SshPromptDialog.tsx", 151],
    ["components/RemoteCloseDialog.tsx", 152], ["components/UserLayoutMemory.tsx", 154], ["components/settings/SettingsSync.tsx", 154],
  ];
  it("each dialog draws its scrim with the shell, at its layer in the dialog band", () => {
    for (const [p, want] of DIALOG_FILES) {
      const m = /dialogScrim\(([^)]*)\)/.exec(src(p));
      expect(m, p).not.toBeNull();
      const z = Number(/layer: (\d+)/.exec(m![1]!)?.[1] ?? 150);
      expect(z, p).toBe(want);
      expect(z, p).toBeGreaterThanOrEqual(BAND.dialog[0]);
      expect(z, p).toBeLessThanOrEqual(BAND.dialog[1]);
    }
  });

  it("the dialog shell's layers stay in the dialog band", () => {
    const layers = [...src("lib/dialogShell.ts").matchAll(/(\d+): "z-\[(\d+)\]"/g)];
    expect(layers.length).toBeGreaterThan(0);
    for (const [, key, z] of layers) {
      expect(z).toBe(key);
      expect(Number(z)).toBeGreaterThanOrEqual(BAND.dialog[0]);
      expect(Number(z)).toBeLessThanOrEqual(BAND.dialog[1]);
    }
  });

  it("a submenu is over its menu, and a popover's own note over the popover", () => {
    const z = (p: string, re: RegExp) => Number(re.exec(src(p))![1]);
    expect(z("components/MenuFlyout.tsx", /className="fixed z-\[(\d+)\]/)).toBeGreaterThan(z("components/Overlays.tsx", /className="float fixed z-\[(\d+)\] min-w-48/));
    expect(z("components/MenuFlyout.tsx", /className="fixed z-\[(\d+)\]/)).toBeGreaterThan(z("components/Menu.tsx", /absolute bottom-full z-\[(\d+)\]/));
  });

  it("each preview layer cuts a hole for the open popovers", () => {
    const foretell = src("components/ForetellLayer.tsx");
    expect(foretell).toContain("openPopovers(win.document)");
    expect(foretell).toContain("holesClip(win.innerWidth, win.innerHeight, popoverBoxes(popovers))");
    expect(foretell).toContain("clipPath: holes");
    expect(src("components/side/SideDndLayer.tsx")).toContain("useOverlayHoles(!!drag)");
    expect(src("components/WorkspaceDndLayer.tsx")).toContain("useOverlayHoles(!!s.ref)");
  });
});

describe("lib/overlayHoles", () => {
  it("no popover: no clip; one popover: the window with a rounded hole (even-odd)", () => {
    expect(holesClip(1500, 900, [])).toBeUndefined();
    expect(holesClip(1500, 900, [{ left: 0, top: 0, width: 0, height: 10 }])).toBeUndefined();
    const clip = holesClip(1500, 900, [{ left: 100, top: 200, width: 300, height: 400 }])!;
    expect(clip.startsWith('path(evenodd, "M0,0H1500V900H0Z M112,200H388A12,12')).toBe(true);
  });

  it("what counts: menus, dialogs, tooltips and marked popovers — not a list in a pane, not the preview layers' own parts", () => {
    document.body.innerHTML = `
      <div role="menu" id="a"></div>
      <div data-popover id="b"></div>
      <ul role="listbox" id="c"></ul>
      <div data-foretell><div role="dialog" id="d"></div></div>`;
    for (const el of document.querySelectorAll<HTMLElement>("[id]")) el.getBoundingClientRect = () => ({ left: 10, top: 10, width: 50, height: 20, right: 60, bottom: 30, x: 10, y: 10, toJSON: () => ({}) }) as DOMRect;
    expect(POPOVER_SELECTOR).not.toContain("listbox");
    expect(openPopoverBoxes()).toHaveLength(2);
  });
});
