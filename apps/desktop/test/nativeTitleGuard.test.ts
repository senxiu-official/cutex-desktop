// Design 040 §2.1 (owner 2026-11-05): where it matters the app draws its own tooltip (`data-tip`, lib/tips) instead of
// the OS tooltip of a native `title` — the window's title bar, the tray, the Rails, the status row, the composer's
// footer, the conversation header, and every button that opens a panel (`aria-haspopup`: an OS tooltip would cover
// the panel it opened), and the sidebar (agent rows, project rows, folds, folder rows: their tips go beside the
// sidebar), and the pane toolbars and notice bars of the browser card, the file explorer and the terminal. This blocks new native titles there only; the ~1,300 minor titles elsewhere stay `title` in the source, and lib/tips shows them as app tips at run time (owner 2026-12-23; test/tips.test.ts).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { jsxTags, nativeTitle } from "./helpers/jsxTitles";

const SRC = join(process.cwd(), "src/renderer/src");

/** The listed areas: no native `title` on an element here. */
export const TIP_AREAS = [
  // Title bar
  "components/TitleBar.tsx",
  "components/side/TitleBarLaunchers.tsx",
  "components/HostSwitcher.tsx",
  "components/HostMark.tsx",
  "components/ShowDesktopButton.tsx",
  "components/side/NarrowChip.tsx",
  "components/RestoreBanner.tsx",
  // Tray
  "components/ChipTray.tsx",
  "components/NeedsYou.tsx",
  "components/BackgroundOperations.tsx",
  "modules/home/Dock.tsx",
  "modules/home/TrayNoteEditor.tsx",
  // Rails
  "components/side/ShelfRail.tsx",
  "components/side/WorkspaceRail.tsx",
  // Status row
  "components/StatusChip.tsx",
  "components/StatusBar.tsx",
  "components/AgentStatus.tsx",
  "modules/goal/GoalStatus.tsx",
  "modules/plan/PlanStatus.tsx",
  "modules/delegations/DelegationStatus.tsx",
  "modules/subagents/SubagentsStatus.tsx",
  "modules/background-terminals/TerminalsStatus.tsx",
  "modules/alarms/AlarmsStatus.tsx",
  "modules/jobs/JobStatus.tsx",
  "components/InputStatus.tsx",
  "components/QueueInsertStatus.tsx",
  "components/DeliveryStatus.tsx",
  "components/ClaudeRulesChip.tsx",
  "components/CutexRulesChip.tsx",
  // Composer footer
  "components/Composer.tsx",
  "components/ComposerTools.tsx",
  "components/ComposerPanels.tsx",
  "components/Menu.tsx",
  // Conversation header
  "components/ConversationHeader.tsx",
  // Sidebar (roster rows, project rows, folds, folder rows; the window-bar entries)
  "components/Sidebar.tsx",
  "components/AgentRows.tsx",
  "components/SidebarNowAll.tsx",
  "components/SidebarPeek.tsx",
  "components/SidebarNav.tsx",
  // Pane toolbars and notice bars (UI audit P1-10): the browser card, the file explorer, the terminal
  "components/PaneNotices.tsx",
  "modules/browser/BrowserBody.tsx",
  "modules/browser/BrowserControls.tsx",
  "modules/browser/BrowserBlockedNavigation.tsx",
  "modules/browser/BrowserOwnerNotice.tsx",
  "modules/browser/BrowserLoginHint.tsx",
  "modules/browser/BrowserSendConfirm.tsx",
  "modules/workspace/explorer/Explorer.tsx",
  "modules/terminal/TerminalBody.tsx",
];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.tsx$/.test(n) ? [p] : [];
  });
}

describe("native titles (design 040 §2.1)", () => {
  it("none in the listed areas: they use data-tip", () => {
    const found: string[] = [];
    for (const rel of TIP_AREAS) {
      for (const tag of jsxTags(readFileSync(join(SRC, rel), "utf8"))) if (nativeTitle(tag)) found.push(`${rel}:${tag.line} <${tag.name}>`);
    }
    expect(found, "use data-tip (lib/tips); how-to text goes into an InfoMark").toEqual([]);
  });

  it("none on a button that opens a panel (aria-haspopup), anywhere", () => {
    const found: string[] = [];
    for (const path of files(SRC)) {
      const rel = relative(SRC, path).replace(/\\/g, "/");
      if (rel.startsWith("dev/")) continue;
      for (const tag of jsxTags(readFileSync(path, "utf8"))) if (tag.attrs.has("aria-haspopup") && nativeTitle(tag)) found.push(`${rel}:${tag.line} <${tag.name}>`);
    }
    expect(found, "an OS tooltip would cover the panel the button opened: use data-tip").toEqual([]);
  });

  it("the scanner sees titles on elements, not on component props or inside expressions", () => {
    const tags = jsxTags(`<>
<div title="a" />
<Panel title="b" />
<span data-tip={x ? "title=" : y} />
<Tag title={t("x")} />
<button data-tip={"{"} title="x" />
<button data-tip="copy title=x" />
{/* <div title="c" /> */}
</>`);
    expect(tags.filter((t) => t.name).map((t) => [t.line, nativeTitle(t)])).toEqual([[2, true], [3, false], [4, false], [5, true], [6, true], [7, false]]);
  });

  it("the listed area files exist", () => {
    for (const rel of TIP_AREAS) expect(() => statSync(join(SRC, rel)), rel).not.toThrow();
  });
});
