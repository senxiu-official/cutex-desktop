// @vitest-environment jsdom
// UI audit P1-14 (conversation.md E, batch C6): the hover bar, the turn's footer, the conversation header and 需要你
// draw icons from the shared vocabulary (no lucide picked on the spot, stroke and size tiers from ui-icons); a person
// with no colour gets the one neutral initials colour, not a literal; the header's dots are the shared StatusDot and
// its assistant button is always openable. The settlement control's reasons are in
// messageSettlementUi.test.tsx.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { ICONS } from "@cutex-desktop/ui-icons";
import { StatusDot } from "../src/renderer/src/components/StatusDot";
import { NEUTRAL_INITIALS } from "../src/renderer/src/lib/identity";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const src = (path: string) => readFileSync(resolve(__dirname, "../src/renderer/src", path), "utf8");

describe("conversation oddments (UI audit P1-14)", () => {
  it.each(["components/MessageActions.tsx", "components/TurnSummary.tsx", "components/ConversationHeader.tsx", "components/NeedsYou.tsx"])("%s draws no lucide icon directly", (file) => {
    expect(src(file)).not.toMatch(/from "lucide-react"/);
  });

  it("the vocabulary names the header's and the turn footer's icons", () => {
    for (const name of ["moveRight", "branch", "fileKindDoc"] as const) expect(ICONS[name]).toBeTruthy();
  });

  it("a person's initials use the shared neutral colour, never a literal at the call site", () => {
    expect(NEUTRAL_INITIALS).toMatch(/^#[0-9a-f]{6}$/i);
    for (const file of ["components/Timeline.tsx", "components/settings/IdentitySettings.tsx", "components/settings/MeOnHost.tsx", "modules/users/UserDot.tsx", "lib/identityView.ts"]) {
      expect(src(file), file).not.toContain("#868e96");
      expect(src(file), file).toContain("NEUTRAL_INITIALS");
    }
  });

  it("the header's dots are StatusDot; the assistant button carries no unreachable reason", () => {
    const header = src("components/ConversationHeader.tsx");
    expect(header).not.toMatch(/size-\[\d+px\][^"]*rounded-full/);
    expect(header).toMatch(/<StatusDot tone=\{online \? "ok" : "off"\}/);
    expect(header).toMatch(/<StatusDot tone="accent" data-conv-folded-dot=""/);
    // The header finds the assistant by this very session (paAgentOf), so it always has one (review P1-14 r1 P3).
    expect(header).toMatch(/<button type="button" data-side-nodrag data-pa-header-assistant=\{pa\.assistantId\} onClick=/);
    expect(header).not.toMatch(/data-pa-header-assistant[^>]*reason=/);
  });

  it("StatusDot: one size, the tone's colour, hidden unless it is the only place the state is said", () => {
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    act(() => root.render(h("div", null, h(StatusDot, { tone: "ok" }), h(StatusDot, { tone: "off", label: "离线" }))));
    const [ok, off] = [...host.querySelectorAll<HTMLElement>("[data-status-dot]")];
    expect(ok!.className).toContain("bg-ok");
    expect(ok!.className).toContain("size-1.5");
    expect(ok!.getAttribute("aria-hidden")).toBe("true");
    expect(off!.className).toContain("bg-subtle/50");
    expect(off!.getAttribute("role")).toBe("img");
    expect(off!.getAttribute("aria-label")).toBe("离线");
    act(() => root.unmount());
    host.remove();
  });
});
