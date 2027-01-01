// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { DelegationList } from "../src/renderer/src/components/DelegationList";
import { I18nProvider, translate } from "../src/renderer/src/i18n";
import { closeMenu, useOverlayState } from "../src/renderer/src/lib/contextMenu";
import { useDelegations } from "../src/renderer/src/lib/delegationStore";
import { hostKey } from "../src/renderer/src/lib/hostKeys";
import { focusTurn } from "../src/renderer/src/lib/focusRequest";
import type { AskSummary } from "../src/shared/ipc";

const features = new Set(["agent-asks"]);
vi.mock("../src/renderer/src/lib/targetHost", async original => ({
  ...await original<object>(), useTargetFeatures: () => features, useTargetHostId: () => "other", useTargetIsFocus: () => false,
  useTargetSidebar: () => null, useTargetSelect: () => vi.fn(),
}));
vi.mock("../src/renderer/src/lib/focusRequest", async original => ({ ...await original<object>(), focusTurn: vi.fn() }));
vi.mock("../src/renderer/src/components/DataTable", () => ({
  DataTable: ({ groups, onRowContextMenu }: { groups: { rows: AskSummary[] }[]; onRowContextMenu(event: unknown, row: AskSummary): void }) =>
    h("button", { onContextMenu: event => onRowContextMenu(event, groups[0]!.rows[0]!) }),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it.each([true, false])("gates the row's turn jump by the list host's delegation-views (%s)", async enabled => {
  if (enabled) features.add("delegation-views");
  else features.delete("delegation-views");
  const ask = { askId: "ask-1234567890abcdef1234567890abcdef", target: "agent", title: "task", execution: "running", attempt: { turnId: "turn" } } as AskSummary;
  useDelegations.setState({ byKey: { [hostKey("other", ask.askId)]: ask } });
  const container = document.createElement("div");
  const root = createRoot(container);
  let overlay!: ReturnType<typeof useOverlayState>;
  function List() {
    overlay = useOverlayState();
    return h(DelegationList, { only: ["active"] });
  }
  try {
    act(() => root.render(h(I18nProvider, null, h(List))));
    act(() => void container.querySelector("button")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
    const jump = overlay.menu!.items.find(item => item !== "separator" && item.label === translate("delegation.jumpTurn"));
    expect(!!jump).toBe(enabled);
    if (jump && jump !== "separator") {
      await jump.onSelect();
      expect(focusTurn).toHaveBeenCalledWith("agent", "turn", "other");
    }
  } finally {
    act(() => root.unmount());
    closeMenu();
    useDelegations.getState().reset();
  }
});
