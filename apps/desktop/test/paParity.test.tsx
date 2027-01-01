// @vitest-environment jsdom
import { act, createElement as h, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PA_PARITY_DEFAULTS, type PaAssistant, type PaParityKey } from "../src/shared/personalAssistants";
import { ParityCard } from "../src/renderer/src/modules/personal-assistants/ParityCard";

const fx = vi.hoisted(() => ({ update: vi.fn(), refresh: vi.fn() }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("../src/renderer/src/lib/personalAssistantStore", () => ({
  updateAssistant: fx.update,
  refreshAssistant: fx.refresh,
}));
vi.mock("../src/renderer/src/modules/personal-assistants/paHooks", () => ({
  paErrorText: (error: Error) => error.message,
}));
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  Section: ({ title, hint, children }: { title: string; hint?: string; children?: ReactNode }) => h("section", null, h("h3", null, title), hint, children),
  SettingRow: ({ children }: { children: ReactNode }) => children,
  Toggle: ({ checked, disabled, label, onChange }: { checked: boolean; disabled: boolean; label: string; onChange(v: boolean): void }) =>
    h("button", { role: "switch", "aria-label": label, "aria-checked": checked, disabled, onClick: () => onChange(!checked) }),
}));

const assistant: PaAssistant = {
  id: "pa-1", revision: 9, enabled: true, sessionId: "s", coordinationProjectId: "home-pa",
  config: { name: "Kai", profile: "claude", homeInstanceId: "host", projectIds: ["project"] },
  grants: { tier: "operational", operations: ["liveServices"], fullOwner: false },
  parity: { ...PA_PARITY_DEFAULTS },
};

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let div: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const render = (overrides: Partial<Parameters<typeof ParityCard>[0]> = {}) =>
  act(async () => root.render(h(ParityCard, { hostId: "local", assistant, supported: true, readOnly: false, ...overrides })));
const toggles = () => [...div.querySelectorAll<HTMLButtonElement>('[role="switch"]')];
const toggle = (key: PaParityKey) => div.querySelector<HTMLButtonElement>(`[aria-label="personal-assistants.parity.${key}"]`)!;

beforeEach(() => {
  fx.update.mockReset();
  fx.refresh.mockReset();
  div = document.createElement("div");
  document.body.append(div);
  root = createRoot(div);
});
afterEach(() => { act(() => root.unmount()); div.remove(); });

describe("assistant action settings", () => {
  it("uses the home host's settings, with four defaults on and eight off", async () => {
    await render();
    expect(toggles()).toHaveLength(12);
    expect(toggles().filter((button) => button.getAttribute("aria-checked") === "true").map((button) => button.getAttribute("aria-label")!.split(".").at(-1)))
      .toEqual(["memberContact", "agendaRead", "memoRead", "scheduleRead"]);

    await render({ hostId: "old-host", assistant: { ...assistant, parity: undefined }, supported: false });
    expect(toggles()).toHaveLength(0);
    expect(div.textContent).toContain("personal-assistants.parity.unsupported");
    await render({ assistant: { ...assistant, parity: undefined } });
    expect(toggles()).toHaveLength(0);
    expect(div.textContent).toContain("personal-assistants.parity.unavailable");
    await render({ supported: undefined, readOnly: true });
    expect(toggles()).toHaveLength(12);
    expect(toggles().every((button) => button.disabled)).toBe(true);
    expect(fx.update).not.toHaveBeenCalled();
  });

  it("changes one switch per revision and waits for the host projection", async () => {
    let resolveUpdate!: () => void;
    const pending = new Promise<void>((resolve) => { resolveUpdate = resolve; });
    fx.update.mockReturnValueOnce(pending);
    await render({ hostId: "paired-host" });
    await act(async () => toggle("memoWrite").click());
    const parity = { ...PA_PARITY_DEFAULTS, memoWrite: true };
    expect(fx.update).toHaveBeenCalledWith("paired-host", assistant, { kind: "parity", parity });
    expect(toggle("memoWrite").getAttribute("aria-checked")).toBe("false");
    expect(toggles().every((button) => button.disabled)).toBe(true);
    toggle("upgradeRead").click();
    expect(fx.update).toHaveBeenCalledTimes(1);

    await act(async () => resolveUpdate());
    const saved = { ...assistant, revision: 10, parity };
    await render({ hostId: "paired-host", assistant: saved });
    expect(toggle("memoWrite").getAttribute("aria-checked")).toBe("true");
    await act(async () => toggle("memoWrite").click());
    expect(fx.update).toHaveBeenNthCalledWith(2, "paired-host", saved, { kind: "parity", parity: PA_PARITY_DEFAULTS });
  });

  it("refreshes a revision conflict without replaying the change", async () => {
    fx.update.mockRejectedValue(new Error("revision_conflict: assistant revision changed"));
    fx.refresh.mockResolvedValue(undefined);
    await render();
    await act(async () => toggle("memberContact").click());
    expect(fx.update).toHaveBeenCalledTimes(1);
    expect(fx.refresh).toHaveBeenCalledWith("local", assistant.id);
    expect(toggle("memberContact").getAttribute("aria-checked")).toBe("true");
    expect(div.querySelector('[role="status"]')?.textContent).toBe("personal-assistants.form.stale");
  });
});
