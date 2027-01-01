// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { BrowserHostSettings } from "../src/renderer/src/modules/browser/BrowserHostSettings";

const fixture = vi.hoisted(() => ({
  host: "local", clear: vi.fn(async (_target?: string) => ({ outcomeUnknown: 2, abandonedForwarded: 0 })),
}));
vi.mock("../src/renderer/src/bridge", () => ({ bridge: { browser: { forHost: () => ({
  settings: async () => ({ agentOpenApproval: "off" }), agents: async () => [{ sessionId: "session-one", name: "Agent" }],
  clearIdempotency: fixture.clear,
}) } } }));
vi.mock("../src/renderer/src/lib/targetHost", () => ({
  useTargetFeatures: () => new Set(["browser-relay-v1", "browser-idempotency-clear"]),
  useTargetHostId: () => fixture.host, useTargetSidebar: () => null,
}));
vi.mock("../src/renderer/src/modules/browser/hosts", () => ({
  afterBrowserHostsDelivered: async () => {}, browserHostCurrent: () => true, useBrowserHostEpoch: () => "epoch",
}));
vi.mock("../src/renderer/src/modules/browser/tabs", () => ({ useBrowserEnabled: () => true }));
vi.mock("../src/renderer/src/lib/browserIdentitiesV1", () => ({ useBrowserIdentitiesV1: () => true, noteBrowserIdentitiesV1: vi.fn() }));
vi.mock("../src/renderer/src/lib/prefs", () => ({ useUiPrefs: () => ({ projectOrder: [] }) }));
vi.mock("../src/renderer/src/lib/useAgentPicker", () => ({ useAgentPickerLabels: () => ({ search: "Search", top: "Top" }) }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("../src/renderer/src/components/settings/Form", () => {
  const Wrap = ({ children }: { children: ReactNode }) => <div>{children}</div>;
  return { Section: Wrap, SettingRow: Wrap, Select: Wrap };
});
vi.mock("../src/renderer/src/components/SearchablePicker", () => ({
  SearchableSelect: ({ value, options, onChange }: { value: string; options: { value: string }[]; onChange(value: string): void }) =>
    <select value={value} onChange={event => onChange(event.currentTarget.value)}>
      <option value="" />{options.map(option => <option key={option.value} value={option.value} />)}
    </select>,
}));

it("requires an explicit clear scope, including after a host change and after success", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const element = document.createElement("div"), root = createRoot(element);
  const select = () => element.querySelector("select")!;
  const button = () => element.querySelector("button")!;
  const submit = () => element.querySelectorAll("button")[2];
  const choose = (value: string) => act(() => {
    select().value = value;
    select().dispatchEvent(new Event("change", { bubbles: true }));
  });
  try {
    await act(async () => root.render(<BrowserHostSettings />));
    expect(select().value).toBe("");
    expect(button().disabled).toBe(true);
    await choose("all");
    await act(async () => button().click());
    expect(submit()).toBeDefined();
    fixture.host = "second";
    await act(async () => root.render(<BrowserHostSettings />));
    expect(select().value).toBe("");
    expect(button().disabled).toBe(true);
    expect(submit()).toBeUndefined();
    expect(fixture.clear).not.toHaveBeenCalled();
    for (const scope of ["session-one", "all"]) {
      await choose(scope);
      await act(async () => button().click());
      await act(async () => submit()!.click());
      expect(fixture.clear).toHaveBeenLastCalledWith(scope === "all" ? undefined : scope);
      expect(select().value).toBe("");
      expect(button().disabled).toBe(true);
    }
    expect(fixture.clear).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
