// @vitest-environment jsdom
// 规则 › 额度 › 额度用完后自动继续 (owner 2026-12-29: nobody found it): a switch near the top of the page for every agent.
// Where the runtime or the host cannot do it the switch stays, off, with why; which runtimes can is one table
// (shared/quotaContinue QUOTA_CONTINUE_RUNTIMES), so a runtime that gains it adds a line there.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({ features: new Set<string>(), api: { quotaAutoContinue: vi.fn(), setQuotaAutoContinue: vi.fn(), setQuotaAutoContinueSetting: vi.fn() }, notes: [] as string[] }));
vi.mock("../src/renderer/src/i18n", () => {
  const t = (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key);
  return { useI18n: () => ({ t, locale: "en" }), translate: t };
});
vi.mock("../src/renderer/src/bridge", () => ({ bridge: { on: () => () => {} } }));
vi.mock("../src/renderer/src/store", () => {
  const app = { notify: (m: string) => env.notes.push(m) };
  return { useApp: Object.assign((sel: (s: unknown) => unknown) => sel(app), { getState: () => app }), featuresOf: () => env.features, hostApi: () => env.api };
});
import { NATIVE_QUOTA_CONTINUE_FEATURE, QUOTA_CONTINUE_FEATURE, QUOTA_CONTINUE_LAYERS_FEATURE } from "../src/shared/quotaContinue";
import { QuotaContinueSwitch } from "../src/renderer/src/components/QuotaContinueSwitch";
import { useQuotaCache } from "../src/renderer/src/lib/quotaContinue";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const host = document.createElement("div");
document.body.append(host);
const root = createRoot(host);
afterEach(() => { act(() => root.render(null)); useQuotaCache.setState({ byKey: {} }); env.features = new Set(); env.notes = []; vi.clearAllMocks(); });
const view = (enabled: boolean) => ({ cutexSessionId: "a", enabled, pending: null, last: null });
const draw = async (runtime: string) => { await act(async () => root.render(<QuotaContinueSwitch hostId="h" session={{ cutexSessionId: "a", launchBinding: { runtime } } as never} />)); };
const toggle = () => host.querySelector<HTMLButtonElement>("[role=switch]")!;

it("a Claude agent: shows cutex's value and writes the flip at once", async () => {
  env.features.add(QUOTA_CONTINUE_FEATURE);
  env.api.quotaAutoContinue.mockResolvedValue(view(false));
  await draw("claude");
  expect(toggle().getAttribute("aria-checked")).toBe("false");
  expect(host.querySelector("[data-quota-continue-reason]")).toBeNull();
  env.api.setQuotaAutoContinue.mockResolvedValue({ ok: true, view: view(true) });
  await act(async () => toggle().click());
  expect(env.api.setQuotaAutoContinue).toHaveBeenCalledWith("a", true);
  expect(toggle().getAttribute("aria-checked")).toBe("true");
});

it("a refused write goes back to cutex's value and says so", async () => {
  env.features.add(QUOTA_CONTINUE_FEATURE);
  env.api.quotaAutoContinue.mockResolvedValue(view(true));
  env.api.setQuotaAutoContinue.mockResolvedValue({ ok: false, error: { message: "busy" } });
  await draw("claude");
  await act(async () => toggle().click());
  expect(toggle().getAttribute("aria-checked")).toBe("true");
  expect(env.notes[0]).toContain("busy");
});

it("a runtime without it, and a host too old for it: the switch stays, off, with why, and writes nothing", async () => {
  env.features.add(QUOTA_CONTINUE_FEATURE);
  await draw("kimi");
  expect(host.querySelector("[data-quota-continue-reason]")!.textContent).toBe('quotaContinue.needsRuntime {"runtime":"Kimi","list":"Claude CodequotaContinue.listSepCodex"}');
  expect(toggle().getAttribute("aria-checked")).toBe("false");
  await act(async () => toggle().click());
  env.features = new Set();
  await draw("claude");
  expect(host.querySelector("[data-quota-continue-reason]")!.textContent).toBe("quotaContinue.needsHost");
  await act(async () => toggle().click());
  expect(env.api.setQuotaAutoContinue).not.toHaveBeenCalled();
  expect(env.api.quotaAutoContinue).not.toHaveBeenCalled();
});

it("a Codex agent needs the Native capability (e934f5)", async () => {
  env.features.add(QUOTA_CONTINUE_FEATURE);
  await draw("codex");
  expect(host.querySelector("[data-quota-continue-reason]")!.textContent).toBe("quotaContinue.needsHost");
  env.features.add(NATIVE_QUOTA_CONTINUE_FEATURE);
  env.api.quotaAutoContinue.mockResolvedValue(view(true));
  await draw("codex");
  expect(host.querySelector("[data-quota-continue-reason]")).toBeNull();
  expect(toggle().getAttribute("aria-checked")).toBe("true");
});

it("layered defaults (bf29a6): follow / on / off, and what applies with where it comes from", async () => {
  env.features = new Set([QUOTA_CONTINUE_FEATURE, QUOTA_CONTINUE_LAYERS_FEATURE]);
  const layered = (setting: string, enabled: boolean, source: string) => ({ ...view(enabled), setting, source, account: { id: "p-1", name: "Example Account" } });
  env.api.quotaAutoContinue.mockResolvedValue(layered("inherit", true, "account"));
  await draw("claude");
  expect(host.querySelector("[role=switch]")).toBeNull();
  const radios = [...host.querySelectorAll<HTMLButtonElement>("[role=radio]")];
  expect(radios.map((r) => r.textContent)).toEqual(["quotaContinue.setting.inheritAccount", "quotaContinue.state.on", "quotaContinue.state.off"]);
  expect(radios[0]!.getAttribute("aria-checked")).toBe("true");
  expect(host.querySelector("[data-quota-continue-effective]")!.textContent).toBe('quotaContinue.effective.account {"state":"quotaContinue.state.on","name":"Example Account"}');
  env.api.setQuotaAutoContinueSetting.mockResolvedValue({ ok: true, view: layered("off", false, "agent") });
  await act(async () => radios[2]!.click());
  expect(env.api.setQuotaAutoContinueSetting).toHaveBeenCalledWith("a", "off");
  expect(host.querySelector("[data-quota-continue-effective]")!.textContent).toBe('quotaContinue.effective.agent {"state":"quotaContinue.state.off"}');
  // No account (deleted): it follows the global switch.
  useQuotaCache.setState({ byKey: {} });
  env.api.quotaAutoContinue.mockResolvedValue({ ...view(false), setting: "inherit", source: "global", account: null });
  act(() => root.render(null));
  await draw("claude");
  expect(host.querySelector("[role=radio]")!.textContent).toBe("quotaContinue.setting.inheritGlobal");
  expect(host.querySelector("[data-quota-continue-effective]")!.textContent).toBe('quotaContinue.effective.global {"state":"quotaContinue.state.off"}');
});

it("an older cutex without the layers keeps the single switch", async () => {
  env.features = new Set([QUOTA_CONTINUE_FEATURE, QUOTA_CONTINUE_LAYERS_FEATURE]);
  env.api.quotaAutoContinue.mockResolvedValue(view(true));
  await draw("claude");
  expect(toggle().getAttribute("aria-checked")).toBe("true");
});
