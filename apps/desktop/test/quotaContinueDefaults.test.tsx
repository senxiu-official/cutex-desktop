// @vitest-environment jsdom
// Layered defaults of 额度用完后自动继续 (cutex quota-auto-continue-layers-v1, delegation bf29a6): the global switch on
// 设置 › 新建默认 with the accounts that set their own, and an account's 跟随全局（开）/ 开 / 关 on its page.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({
  features: new Set<string>(),
  api: { quotaAutoContinueDefaults: vi.fn(), setQuotaAutoContinueGlobal: vi.fn(), setQuotaAutoContinueAccount: vi.fn() },
  opened: [] as string[],
}));
vi.mock("../src/renderer/src/i18n", () => {
  const t = (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key);
  return { useI18n: () => ({ t, locale: "en" }), translate: t };
});
vi.mock("../src/renderer/src/bridge", () => ({ bridge: { on: () => () => {} } }));
vi.mock("../src/renderer/src/lib/targetHost", () => ({ useTargetHostId: () => "h", useTargetFeatures: () => env.features }));
vi.mock("../src/renderer/src/store", () => {
  const app = { notify: () => {}, openSettings: (page: string) => env.opened.push(page) };
  return { useApp: Object.assign((sel: (s: unknown) => unknown) => sel(app), { getState: () => app }), featuresOf: () => env.features, hostApi: () => env.api };
});
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  Section: ({ children, title, hint }: { children: unknown; title: string; hint?: string }) => <section data-title={title} data-hint={hint}>{children as never}</section>,
  SettingRow: ({ children, label }: { children: unknown; label: string }) => <div data-row={label}>{children as never}</div>,
  SubPageRow: ({ title, summary, onOpen }: { title: string; summary?: unknown; onOpen(): void }) => <button data-subpage="" onClick={onOpen}><span data-subpage-title="">{title}</span>{summary as never}</button>,
  Toggle: ({ checked, onChange, ...rest }: { checked: boolean; onChange(v: boolean): void }) => <button role="switch" aria-checked={checked} onClick={() => onChange(!checked)} {...rest} />,
  Segmented: ({ value, options, onChange }: { value: string; options: { value: string; label: string }[]; onChange(v: string): void }) => (
    <div>{options.map((o) => <button key={o.value} role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>
  ),
}));
import { NATIVE_QUOTA_CONTINUE_FEATURE, QUOTA_CONTINUE_FEATURE, QUOTA_CONTINUE_LAYERS_FEATURE } from "../src/shared/quotaContinue";
import { QuotaContinueAccountRow, QuotaContinueGlobalSection } from "../src/renderer/src/components/settings/QuotaContinueDefaults";
import { useQuotaCache } from "../src/renderer/src/lib/quotaContinue";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const host = document.createElement("div");
document.body.append(host);
const root = createRoot(host);
afterEach(() => { act(() => root.render(null)); useQuotaCache.setState({ defaults: {} }); env.features = new Set(); env.opened = []; vi.clearAllMocks(); });
const DEFAULTS = { global: true, accounts: [{ accountId: "p-1", name: "Work", setting: "off" }, { accountId: "p-2", name: "Home", setting: "inherit" }] };

it("the global switch, and a way to the accounts with their own setting", async () => {
  env.features = new Set([QUOTA_CONTINUE_LAYERS_FEATURE]);
  env.api.quotaAutoContinueDefaults.mockResolvedValue(DEFAULTS);
  await act(async () => root.render(<QuotaContinueGlobalSection />));
  expect(host.querySelector("[role=switch]")!.getAttribute("aria-checked")).toBe("true");
  expect(host.querySelector("[data-subpage-title]")!.textContent).toBe('quotaContinue.defaults.ownAccounts {"n":1}');
  // The row names them, and the section says it applies to existing agents at once.
  expect(host.querySelector("[data-testid=quota-continue-own-accounts]")!.textContent).toBe('quotaContinue.defaults.ownAccount {"name":"Work","state":"quotaContinue.state.off"}');
  expect(host.querySelector("section")!.getAttribute("data-hint")).toBe("quotaContinue.defaults.existingHint");
  await act(async () => host.querySelector<HTMLButtonElement>("[data-subpage]")!.click());
  expect(env.opened).toEqual(["profiles"]);
  env.api.setQuotaAutoContinueGlobal.mockResolvedValue({ ok: true, defaults: { ...DEFAULTS, global: false } });
  await act(async () => host.querySelector<HTMLButtonElement>("[role=switch]")!.click());
  expect(env.api.setQuotaAutoContinueGlobal).toHaveBeenCalledWith(false);
  expect(host.querySelector("[role=switch]")!.getAttribute("aria-checked")).toBe("false");
});

it("more than three accounts with their own setting: the first three, then how many", async () => {
  env.features = new Set([QUOTA_CONTINUE_LAYERS_FEATURE]);
  const accounts = ["A", "B", "C", "D", "E"].map((name, i) => ({ accountId: `p-${i}`, name, setting: i % 2 ? "off" : "on" }));
  env.api.quotaAutoContinueDefaults.mockResolvedValue({ global: true, accounts: [...accounts, { accountId: "p-9", name: "F", setting: "inherit" }] });
  await act(async () => root.render(<QuotaContinueGlobalSection />));
  const own = (name: string, state: string) => `quotaContinue.defaults.ownAccount {"name":"${name}","state":"quotaContinue.state.${state}"}`;
  const list = [own("A", "on"), own("B", "off"), own("C", "on")].join("quotaContinue.defaults.listSep");
  expect(host.querySelector("[data-testid=quota-continue-own-accounts]")!.textContent).toBe(`quotaContinue.defaults.ownAccountsMore ${JSON.stringify({ list, n: 5, more: 2 })}`);
});

it("an account: follow the global switch (showing it), on or off; only accounts whose agents can continue", async () => {
  env.features = new Set([QUOTA_CONTINUE_LAYERS_FEATURE, QUOTA_CONTINUE_FEATURE]);
  env.api.quotaAutoContinueDefaults.mockResolvedValue(DEFAULTS);
  await act(async () => root.render(<QuotaContinueAccountRow accountId="p-2" cliKind="claude" />));
  const radios = () => [...host.querySelectorAll<HTMLButtonElement>("[role=radio]")];
  expect(radios().map((r) => r.textContent)).toEqual(['quotaContinue.setting.inheritGlobalState {"state":"quotaContinue.state.on"}', "quotaContinue.state.on", "quotaContinue.state.off"]);
  expect(radios()[0]!.getAttribute("aria-checked")).toBe("true");
  env.api.setQuotaAutoContinueAccount.mockResolvedValue({ ok: true, defaults: { ...DEFAULTS, accounts: [DEFAULTS.accounts[0], { ...DEFAULTS.accounts[1], setting: "off" }] } });
  await act(async () => radios()[2]!.click());
  expect(env.api.setQuotaAutoContinueAccount).toHaveBeenCalledWith("p-2", "off");
  expect(radios()[2]!.getAttribute("aria-checked")).toBe("true");
  // A Codex account needs the Native capability; other CLIs get no row.
  await act(async () => root.render(<QuotaContinueAccountRow accountId="p-1" cliKind="codex" />));
  expect(radios()).toHaveLength(0);
  env.features.add(NATIVE_QUOTA_CONTINUE_FEATURE);
  await act(async () => root.render(<QuotaContinueAccountRow accountId="p-1" cliKind="codex" />));
  expect(radios()).toHaveLength(3);
  await act(async () => root.render(<QuotaContinueAccountRow accountId="p-1" cliKind="kimi" />));
  expect(radios()).toHaveLength(0);
});

it("an older cutex: nothing", async () => {
  env.features = new Set([QUOTA_CONTINUE_FEATURE]);
  await act(async () => root.render(<><QuotaContinueGlobalSection /><QuotaContinueAccountRow accountId="p-1" cliKind="claude" /></>));
  expect(host.innerHTML).toBe("");
  expect(env.api.quotaAutoContinueDefaults).not.toHaveBeenCalled();
});
