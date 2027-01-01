// @vitest-environment jsdom
// The Codex skipped strip (e934f5 review P3-4..6): it goes away by itself after six hours (the composer's slot too, not
// only at the next render), its reason is behind an ⓘ a keyboard or a touch can open, and 知道了 returns to the input.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterAll, expect, it, vi } from "vitest";

// The shared clock's interval is created when lib/time loads: fake timers first.
const T0 = Date.parse("2026-12-29T12:00:00Z");
vi.useFakeTimers({ now: T0 });

vi.mock("../src/renderer/src/i18n", () => {
  const t = (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key);
  return { useI18n: () => ({ t, locale: "en" }), translate: t };
});
vi.mock("../src/renderer/src/bridge", () => ({ bridge: { on: () => () => {} } }));
vi.mock("../src/renderer/src/store", () => {
  const app = { notify: () => {} };
  return { useApp: Object.assign((sel: (s: unknown) => unknown) => sel(app), { getState: () => app }), featuresOf: () => new Set(), hostApi: () => ({}) };
});
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  InfoTip: ({ children, id }: { children: unknown; id?: string }) => <button type="button" data-infotip={id} aria-label="info">{children as never}</button>,
}));

const { QUOTA_SKIP_SHOWN_MS } = await import("../src/shared/quotaContinue");
const { useQuotaStrip } = await import("../src/renderer/src/lib/quotaContinue");
const { QuotaContinueSection } = await import("../src/renderer/src/components/QuotaContinueSection");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const host = document.createElement("div");
document.body.append(host);
const root = createRoot(host);
afterAll(() => { act(() => root.render(null)); vi.useRealTimers(); });

type View = import("../src/shared/quotaContinue").QuotaContinueView;
const skipped = (at: number): View => ({ cutexSessionId: "anna", enabled: true, pending: null, last: { at: new Date(at).toISOString(), result: "skipped", reason: "creditsDepleted", resetAt: null } });

function Composer({ view, focusInput }: { view: View; focusInput(): void }) {
  const strip = useQuotaStrip("h", view);
  return <div data-slot={String(strip)}>{strip && <QuotaContinueSection hostId="h" sessionId="anna" view={view} focusInput={focusInput} />}</div>;
}
const slot = () => host.querySelector("[data-slot]")!.getAttribute("data-slot");
const strip = () => host.querySelector("[data-testid=quota-continue-skipped]");

it("goes away by itself after six hours, the slot with it", async () => {
  // Skipped 20 s before the six hours are up.
  await act(async () => root.render(<Composer view={skipped(T0 - QUOTA_SKIP_SHOWN_MS + 20_000)} focusInput={() => {}} />));
  expect(slot()).toBe("true");
  expect(strip()).not.toBeNull();
  await act(async () => { vi.advanceTimersByTime(30_000); });
  expect(slot()).toBe("false");
  expect(strip()).toBeNull();
});

it("shows a skip that just happened (the shared clock's value may lag it)", async () => {
  await act(async () => root.render(<Composer view={skipped(Date.now() + 1)} focusInput={() => {}} />));
  vi.setSystemTime(Date.now() + 5);
  await act(async () => root.render(<Composer view={skipped(Date.now() - 4)} focusInput={() => {}} />));
  expect(slot()).toBe("true");
  expect(strip()).not.toBeNull();
});

it("its reason is behind an ⓘ, and 知道了 goes back to the input", async () => {
  const focusInput = vi.fn();
  await act(async () => root.render(<Composer view={skipped(Date.now() - 60_000)} focusInput={focusInput} />));
  const info = host.querySelector("[data-testid=quota-continue-skipped-info] [data-infotip]")!;
  expect(info.textContent).toBe("quotaContinue.skippedHint");
  expect(strip()!.querySelector("[title]")).toBeNull();
  await act(async () => host.querySelector<HTMLButtonElement>("[data-testid=quota-continue-dismiss]")!.click());
  expect(focusInput).toHaveBeenCalledTimes(1);
  expect(strip()).toBeNull();
  expect(slot()).toBe("false");
});
