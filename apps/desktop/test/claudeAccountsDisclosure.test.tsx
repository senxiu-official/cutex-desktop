// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaudeAccount } from "../src/shared/claudeAccounts";

const env = vi.hoisted(() => ({ load: vi.fn(), reveals: {} as Record<string, () => void>, prefixes: {} as Record<string, (anchor: string) => void>, error: null as string | null, list: [] as import("../src/shared/claudeAccounts").ClaudeAccount[], created: null as import("../src/shared/claudeAccounts").ClaudeAccount | null }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string, vars?: { n?: number }) => vars?.n !== undefined ? `${key} ${vars.n}` : key }) }));
vi.mock("../src/renderer/src/lib/targetHost", async (importOriginal) => ({ ...(await importOriginal<object>()), useTargetHostId: () => "remote", useTargetApi: () => ({}) }));
vi.mock("../src/renderer/src/lib/settingsSearchView", () => ({ useOnSettingsReveal: (anchor: string, reveal: () => void) => { env.reveals[anchor] = reveal; }, useOnSettingsRevealPrefix: (prefix: string, reveal: (anchor: string) => void) => { env.prefixes[prefix] = reveal; } }));
vi.mock("../src/renderer/src/modules/claude-accounts/useClaudeAccounts", () => ({ useClaudeAccounts: () => ({ list: env.list, loading: false, unsupported: false, error: env.error, quotas: {}, load: env.load, put: (a: import("../src/shared/claudeAccounts").ClaudeAccount) => { env.list = [...env.list, a]; } }) }));
vi.mock("../src/renderer/src/modules/claude-accounts/hooks", () => ({ useAccountTitle: () => (a?: { label: string | null }) => a?.label ?? "Shared default", useRefusalText: () => () => "", errorText: String }));
vi.mock("../src/renderer/src/modules/claude-accounts/AccountFlow", () => ({ AddForm: ({ kind, onCreated }: { kind: string; onCreated(a: unknown): void }) => h("span", null, h("input", { "data-add-draft": "", "data-account-kind": kind, defaultValue: "" }), h("button", { "data-test-create": "", onClick: () => onCreated(env.created) })), AccountGuide: () => null }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: {} }));
vi.mock("../src/renderer/src/components/ComponentCard", () => ({ ComponentNotice: () => null }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({useSettingsRowDecoration: () => undefined, SettingsGroup: ({ children }: any) => typeof children === "function" ? children({ attributes: {}, marker: null }) : children, SettingsEffectCard: ({ children }: any) => children,
  Section: ({ actions, children }: { actions: React.ReactNode; children: React.ReactNode }) => h("section", null, actions, children),
  AddButton: ({ children, disabled, onClick }: { children: React.ReactNode; disabled?: boolean; onClick(): void }) => h("button", { disabled, onClick }, children),
  RefreshButton: () => null,
  ErrorNote: ({ children }: { children: React.ReactNode }) => h("p", { role: "alert" }, children),
  ArmedRemove: () => null, Button: () => null, IconButton: () => null, Loading: () => null, Notice: () => null,
  TextInput: ({ value, onChange }: { value: string; onChange(v: string): void }) => h("input", { value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) }),
}));
vi.mock("../src/renderer/src/modules/Outlet", () => ({ SettingsSections: () => null }));
import { ClaudeAccountsSection } from "../src/renderer/src/modules/claude-accounts/ClaudeAccountsSection";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement; let root: Root;
beforeEach(() => {
  localStorage.clear(); env.load.mockClear(); env.reveals = {}; env.error = null; env.list = [];
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

it("keeps the shared disclosure visible when open and preserves the account form draft across toggles", () => {
  act(() => root.render(h(ClaudeAccountsSection)));
  const toggle = host.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(host.querySelector("[data-disclosure-title]")!.textContent).toBe("claude-accounts.collapsedCount 0");
  const add = [...host.querySelectorAll("button")].find((b) => b.textContent === "claude-accounts.addApi")!;
  act(() => add.click());
  const draft = host.querySelector<HTMLInputElement>("[data-add-draft]")!; draft.value = "unsaved account";
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  act(() => toggle.click()); expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(localStorage.getItem("cutex-desktop.claude-accounts.open")).toBe("0");
  act(() => toggle.click());
  expect(host.querySelector("[data-add-draft]")).toBe(draft); expect(draft.value).toBe("unsaved account");
  expect(localStorage.getItem("cutex-desktop.claude-accounts.open")).toBe("1");
  expect(env.load).not.toHaveBeenCalled();
});

it("shows a warning at the same status position and search reveal does not overwrite the saved open choice", () => {
  env.error = "offline";
  act(() => root.render(h(ClaudeAccountsSection)));
  const status = host.querySelector("[data-disclosure-status]")!;
  expect(status.textContent).toBe("offline"); expect(status.classList.contains("text-warn")).toBe(true);
  act(() => env.reveals["claude-accounts.accounts"]?.());
  expect(host.querySelector("button[aria-expanded]")!.getAttribute("aria-expanded")).toBe("true");
  expect(localStorage.getItem("cutex-desktop.claude-accounts.open")).toBeNull();
});

it("reveals the existing API add form for the Anthropic route without changing the saved disclosure choice", () => {
  act(() => root.render(h(ClaudeAccountsSection)));
  act(() => env.reveals["claude-accounts.add-api"]?.());
  expect(host.querySelector('button[aria-expanded]')!.getAttribute("aria-expanded")).toBe("true");
  expect(host.querySelector('[data-add-draft]')!.getAttribute("data-account-kind")).toBe("api");
  expect(host.querySelector('#settings-claude-accounts\\.add-api')).not.toBeNull();
  expect(localStorage.getItem("cutex-desktop.claude-accounts.open")).toBeNull();
});

describe("长列表 C: the accounts list gets a filter once long", () => {
  const LABELS = ["apple", "banana", "cherry", "damson", "elder", "fig", "grape", "honeydew", "kiwi", "lemon"];
  const account = (label: string): ClaudeAccount => ({
    id: `acct-${label}`, label: `${label}-acct`, kind: "api", isDefault: false, home: null, createdAt: null, api: null, status: null, loginCommand: null,
    profiles: [], sessions: { active: 0, online: 0, retired: 0 }, removable: true,
  });
  const setInput = (input: HTMLInputElement, value: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const shownLabels = () => LABELS.filter((l) => [...host.querySelectorAll("span.truncate")].some((e) => e.textContent === `${l}-acct`));
  const filterInput = () => host.querySelector<HTMLInputElement>("[data-settings-list-filter] input");

  it("over 8 accounts the filter shows; an account's label narrows the rows; none says so", () => {
    env.list = LABELS.map(account);
    localStorage.setItem("cutex-desktop.claude-accounts.open", "1");
    act(() => root.render(h(ClaudeAccountsSection)));
    expect(shownLabels()).toHaveLength(10);
    expect(filterInput()).not.toBeNull();
    setInput(filterInput()!, "GRAPE");
    expect(shownLabels()).toEqual(["grape"]);
    expect(host.querySelector("[data-list-filter-none]")).toBeNull();
    setInput(filterInput()!, "zucchini");
    expect(shownLabels()).toEqual([]);
    expect(host.querySelector("[data-list-filter-none]")).not.toBeNull();
  });

  // Review baad8760d: an account located from a profile card (its login guide) is shown even under a query that hid it.
  it("a guide opened on an account the filter hides clears the filter", () => {
    env.list = LABELS.map(account);
    localStorage.setItem("cutex-desktop.claude-accounts.open", "1");
    act(() => root.render(h(ClaudeAccountsSection)));
    setInput(filterInput()!, "grape");
    expect(shownLabels()).toEqual(["grape"]);
    const [prefix, reveal] = Object.entries(env.prefixes)[0]!;
    act(() => reveal(prefix + "acct-apple"));
    expect(shownLabels()).toContain("apple");
    expect(filterInput()!.value).toBe("");
  });

  // Review baad8760d: the row's kind tag and its summary (a login's email, an API account's domain) find it too.
  it("matches an account by its kind tag and its summary", () => {
    env.list = LABELS.map(account).map((a) =>
      a.id === "acct-kiwi" ? ({ ...a, kind: "subscription", status: { loggedIn: true, email: "pat@farm.test", orgName: "Orchard Ltd", checkedAt: null } } as unknown as ClaudeAccount)
      : a.id === "acct-lemon" ? { ...a, api: { baseUrl: "https://gateway.example.org/v1", keyEnv: null, apiKeyPresent: true } as unknown as ClaudeAccount["api"] } : a);
    localStorage.setItem("cutex-desktop.claude-accounts.open", "1");
    act(() => root.render(h(ClaudeAccountsSection)));
    setInput(filterInput()!, "farm.test");
    expect(shownLabels()).toEqual(["kiwi"]);
    setInput(filterInput()!, "orchard");
    expect(shownLabels()).toEqual(["kiwi"]);
    setInput(filterInput()!, "claude-accounts.kind.subscription");
    expect(shownLabels()).toEqual(["kiwi"]);
    setInput(filterInput()!, "gateway.example");
    expect(shownLabels()).toEqual(["lemon"]);
  });

  // Review ebc9fe134: each locate asks once — locating the same account again clears a query typed since; a plain
  // re-render never clears one; a new account hidden by the query is shown once it is listed.
  it("locating the same account again shows it again; a re-render leaves the query alone", () => {
    env.list = LABELS.map(account);
    localStorage.setItem("cutex-desktop.claude-accounts.open", "1");
    act(() => root.render(h(ClaudeAccountsSection)));
    const [prefix, reveal] = Object.entries(env.prefixes)[0]!;
    act(() => reveal(prefix + "acct-apple"));
    setInput(filterInput()!, "grape");
    expect(shownLabels()).toEqual(["grape"]);
    act(() => root.render(h(ClaudeAccountsSection)));
    expect(filterInput()!.value).toBe("grape");
    act(() => reveal(prefix + "acct-apple"));
    expect(filterInput()!.value).toBe("");
    expect(shownLabels()).toContain("apple");
  });
  it("a new account the query hides is shown once listed", () => {
    env.list = LABELS.map(account);
    env.created = account("mango");
    localStorage.setItem("cutex-desktop.claude-accounts.open", "1");
    act(() => root.render(h(ClaudeAccountsSection)));
    setInput(filterInput()!, "grape");
    act(() => env.reveals["claude-accounts.add-api"]!());
    act(() => host.querySelector<HTMLButtonElement>("[data-test-create]")!.click());
    act(() => root.render(h(ClaudeAccountsSection)));
    expect(filterInput()!.value).toBe("");
    expect(shownLabels()).toEqual(LABELS);
    expect(host.textContent).toContain("mango-acct");
  });
});
