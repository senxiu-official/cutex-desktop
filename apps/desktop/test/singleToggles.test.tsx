// @vitest-environment jsdom
// Owner 2026-12-23: a single on/off option is a switch (settings/Form Toggle), never a check box; check boxes stay for
// picking several items from a list and for "I understand" confirmations. The switch: role=switch, its label toggles
// it, Space / Enter work (a native button), and one that cannot change now says why on hover / focus and ignores a press.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement as h, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Toggle } from "../src/renderer/src/components/settings/Form";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let node: HTMLDivElement, root: Root;
beforeEach(() => { node = document.createElement("div"); document.body.append(node); root = createRoot(node); });
afterEach(() => { act(() => root.unmount()); node.remove(); });

function Row({ reason }: { reason?: string }) {
  const [on, setOn] = useState(false);
  return h("label", null, h(Toggle, { checked: on, onChange: setOn, label: "Show handled", size: "sm", reason }), "Show handled");
}
const sw = () => node.querySelector<HTMLButtonElement>("[role=switch]")!;

describe("Toggle", () => {
  it("is a switch named by its label; a press on it or on the label text turns it", () => {
    act(() => root.render(h(Row)));
    expect(sw().getAttribute("aria-checked")).toBe("false");
    expect(sw().getAttribute("aria-label")).toBe("Show handled");
    expect(sw().tagName).toBe("BUTTON");
    act(() => sw().click());
    expect(sw().getAttribute("aria-checked")).toBe("true");
    act(() => node.querySelector("label")!.click());
    expect(sw().getAttribute("aria-checked")).toBe("false");
  });

  it("with a reason: stays focusable, says why (tip and read out), and a press changes nothing", () => {
    act(() => root.render(h(Row, { reason: "Only the owner can do this" })));
    expect(sw().disabled).toBe(false);
    expect(sw().getAttribute("aria-disabled")).toBe("true");
    expect(sw().dataset.tip).toBe("Only the owner can do this");
    expect(sw().getAttribute("aria-description")).toBe("Only the owner can do this");
    act(() => sw().click());
    act(() => node.querySelector("label")!.click());
    expect(sw().getAttribute("aria-checked")).toBe("false");
  });
});

// The pages the 2026-12-23 inventory listed (agent-page-checkbox-inventory.md): their single on/off options are switches.
const SRC = join(__dirname, "../src/renderer/src");
const SWITCHED = [
  "modules/agent-config/NewAgentPage.tsx", "components/AgentInfoDialog.tsx", "components/ComposerPanels.tsx", "components/GeminiAuthority.tsx",
  "components/ServiceLinks.tsx", "components/JobParts.tsx", "components/projectMemory/MemoryPage.tsx", "modules/personal-assistants/RequestToolRow.tsx",
  "modules/agent-bus/BusSettings.tsx", "modules/bookmarks/BookmarksList.tsx", "modules/browser/IdentityAccess.tsx", "modules/users/DevicesSection.tsx",
  "modules/projects/ProjectsPage.tsx", "modules/users/PairingRoute.tsx", "modules/delegations/UpgradeRunControls.tsx",
  "modules/owner-variables/Editor.tsx", "components/settings/CopyProfileToHostDialog.tsx",
];

it("the listed pages keep no check box for a single on/off option", () => {
  const boxes = SWITCHED.filter((f) => /type="checkbox"|<Checkbox\b/.test(readFileSync(join(SRC, f), "utf8")));
  expect(boxes).toEqual([]);
});
