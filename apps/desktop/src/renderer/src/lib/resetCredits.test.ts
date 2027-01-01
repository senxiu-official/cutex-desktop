// Fakes only: no test reaches cutex or a real account; the consume call is a stub.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { consumeResultOf, creditTarget, creditsAt, creditToUse, targetStillUsable, hasResetCredits, resetCreditsViewOf, soonestExpiry, validIdempotencyKey, newIdempotencyKey, type ResetCredit, type ResetCreditsView } from "../../../shared/resetCredits";

const confirm = vi.fn<(message: string) => Promise<boolean>>();
const consume = vi.fn();
const read = vi.fn();
const toast = vi.fn();
vi.mock("./contextMenu", () => ({ confirmDialog: (message: string) => confirm(message) }));
vi.mock("./hostLists", () => ({ hostApi: () => ({ consumeResetCredit: consume, profileResetCredits: read }) }));
vi.mock("./shelves", () => ({ showShelfToast: (text: string) => toast(text) }));

const { confirmText, expiryText, spendResetCredit, summaryText, outcomeText, useResetCredits } = await import("./resetCredits");

const t = (key: string, vars?: Record<string, string | number>) => (vars ? `${key}${JSON.stringify(vars)}` : key);

function codexView(over: Partial<ResetCreditsView> = {}): ResetCreditsView {
  return resetCreditsViewOf({
    profile: { id: "p1", name: "gamma" },
    provider: "codex",
    supported: true,
    availableCount: 2,
    detailsComplete: true,
    credits: [
      { id: "rc_late", status: "available", expiresAt: 2_000_000_000, resetsLeft: 1 },
      { id: "rc_soon", status: "available", expiresAt: 1_900_000_000, resetsLeft: 1 },
      { id: "rc_used", status: "redeemed", expiresAt: 1_800_000_000 },
    ],
    ...over,
  })!;
}

describe("reset credit views", () => {
  it("normalizes replies and picks the soonest-expiring usable credit", () => {
    const view = codexView();
    expect(view.credits).toHaveLength(3);
    expect(creditToUse(view)).toBe("rc_soon");
    expect(soonestExpiry(view)).toBe(1_900_000_000);
    expect(hasResetCredits(view)).toBe(true);
    expect(hasResetCredits(codexView({ availableCount: 0 }))).toBe(false);
    expect(resetCreditsViewOf({ nonsense: 1 })).toBeNull();
    const glm = resetCreditsViewOf({ profile: { name: "GLM" }, provider: "glm", supported: false, unsupportedReason: "zcodeOnly" })!;
    expect(hasResetCredits(glm)).toBe(false);
    expect(summaryText(glm, t as never, "en")).toBe("resets.unsupported.zcodeOnly");
  });

  it("coerces outcomes and validates idempotency keys", () => {
    expect(consumeResultOf({ outcome: "reset", resetsLeft: 1 })).toEqual({ outcome: "reset", reason: null, resetsLeft: 1 });
    expect(consumeResultOf({ outcome: "brandNew" })).toEqual({ outcome: "unconfirmed", code: "brandNew" });
    expect(validIdempotencyKey(newIdempotencyKey())).toBe(true);
    expect(validIdempotencyKey("x")).toBe(false);
    expect(validIdempotencyKey("has space 1234")).toBe(false);
  });

  it("the confirm text names the account and says it cannot be undone", () => {
    const text = confirmText(codexView(), null, t as never, "en");
    expect(text).toContain("resets.account.codex");
    expect(text).toContain("gamma");
    expect(text).toContain("resets.confirm.final");
    const claude = resetCreditsViewOf({ profile: { name: "claude" }, provider: "claude", supported: true, availableCount: 1, account: { id: "ca-work" }, credits: [] })!;
    expect(confirmText(claude, null, t as never, "en")).toMatch(/resets.account.claude.*ca-work/);
    expect(outcomeText("nothingToReset", t as never, null)).toBe("resets.outcome.nothingToReset");
  });
});

describe("spendResetCredit", () => {
  beforeEach(() => {
    confirm.mockReset();
    consume.mockReset();
    read.mockReset().mockResolvedValue(null);
    toast.mockReset();
  });

  it("does nothing when the owner cancels", async () => {
    confirm.mockResolvedValue(false);
    await spendResetCredit({ hostId: "h", profile: "gamma", view: codexView(), t: t as never, locale: "en" });
    expect(consume).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it("confirmed: uses the soonest credit with a key, toasts and re-reads", async () => {
    confirm.mockResolvedValue(true);
    consume.mockResolvedValue({ outcome: "reset", resetsLeft: 1 });
    const after = vi.fn();
    await spendResetCredit({ hostId: "h", profile: "gamma", view: codexView(), t: t as never, locale: "en", afterReset: after });
    expect(consume).toHaveBeenCalledTimes(1);
    const [profile, body] = consume.mock.calls[0]!;
    expect(profile).toBe("gamma");
    expect(body.creditId).toBe("rc_soon");
    expect(validIdempotencyKey(body.idempotencyKey)).toBe(true);
    expect(toast).toHaveBeenCalledWith('resets.outcome.resetLeft{"n":1}');
    expect(after).toHaveBeenCalled();
    expect(read).toHaveBeenCalledWith("gamma", true);
  });

  it("a failed click's retry reuses its key, so a second credit is never used", async () => {
    confirm.mockResolvedValue(true);
    consume.mockRejectedValueOnce(new Error("timeout")).mockResolvedValueOnce({ outcome: "alreadyRedeemed" });
    await spendResetCredit({ hostId: "h2", profile: "gamma", view: codexView(), t: t as never, locale: "en" });
    expect(toast).toHaveBeenCalledWith("resets.outcome.unconfirmed");
    await spendResetCredit({ hostId: "h2", profile: "gamma", view: codexView(), t: t as never, locale: "en" });
    expect(consume.mock.calls[1]![1].idempotencyKey).toBe(consume.mock.calls[0]![1].idempotencyKey);
    // Settled: the next click is a new attempt.
    consume.mockResolvedValueOnce({ outcome: "reset" });
    await spendResetCredit({ hostId: "h2", profile: "gamma", view: codexView(), t: t as never, locale: "en" });
    expect(consume.mock.calls[2]![1].idempotencyKey).not.toBe(consume.mock.calls[0]![1].idempotencyKey);
  });
});

// Review a014f1e87. Times are fixed: A expires 2 min after the click, B ten days after; single-use Codex credits.
const T0 = 1_800_000_000_000;
const S0 = T0 / 1000;
const ROW = { title: null, description: null, grantedAt: null };
const A: ResetCredit = { ...ROW, id: "rc_a", status: "available", expiresAt: S0 + 120, resetsLeft: 1 };
const B: ResetCredit = { ...ROW, id: "rc_b", status: "available", expiresAt: S0 + 10 * 86400, resetsLeft: 1 };
const KEEP: ResetCredit = { ...ROW, id: "rc_keep", status: "available", expiresAt: null, resetsLeft: 1 };

describe("what is left at a point in time (P2)", () => {
  it("a listed credit past its expiry comes off the count and never turns into an unlisted one", () => {
    const both = codexView({ availableCount: 2, credits: [A, B] });
    expect(creditsAt(both, T0)).toMatchObject({ count: 2, unlisted: 0, pending: false });
    expect(creditsAt(both, T0 + 125_000)).toMatchObject({ count: 1, unlisted: 0, pending: false });
    expect(creditsAt(both, T0 + 125_000).usable.map((c) => c.id)).toEqual(["rc_b"]);
    expect(creditsAt(codexView({ availableCount: 1, credits: [A] }), T0 + 125_000).count).toBe(0);
    const capped = codexView({ availableCount: 3, detailsComplete: false, credits: [A, B] });
    expect(creditsAt(capped, T0)).toMatchObject({ count: 3, unlisted: 1, pending: false });
    expect(creditsAt(capped, T0 + 125_000)).toMatchObject({ count: 2, unlisted: 1, pending: true });
    expect(creditsAt(capped, B.expiresAt! * 1000 + 1)).toMatchObject({ count: 1, unlisted: 1, pending: true });
  });

  it("a Claude grant counts its uses (cutex sums resets_left): an expired one takes all of them off", () => {
    const claude = resetCreditsViewOf({ profile: { name: "claude" }, provider: "claude", supported: true, availableCount: 3, detailsComplete: true, credits: [{ ...A, resetsLeft: 2 }, B] })!;
    expect(creditsAt(claude, T0 + 125_000)).toMatchObject({ count: 1, unlisted: 0 });
  });

  it("summary and confirm text say the same count at the same time", () => {
    const both = codexView({ availableCount: 2, credits: [A, B] });
    const later = T0 + 125_000;
    expect(summaryText(both, t as never, "en", later)).toBe(`resets.countExpiring${JSON.stringify({ n: 1, at: expiryText(B.expiresAt!, "en", later) })}`);
    expect(confirmText(both, creditTarget(both, later)!.credit, t as never, "en", later)).toContain(`resets.confirm.leftExpiring${JSON.stringify({ n: 1, at: expiryText(B.expiresAt!, "en", later) })}`);
    const capped = codexView({ availableCount: 3, detailsComplete: false, credits: [A, B] });
    expect(summaryText(capped, t as never, "en", later)).toBe(`resets.countPending${JSON.stringify({ n: 2 })}`);
  });
});

describe("用一张 uses the credit the dialog named (P1)", () => {
  let answer: (ok: boolean) => void;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    useResetCredits.setState({ views: {}, errors: {}, loading: {}, using: {} });
    confirm.mockReset().mockImplementation(() => new Promise<boolean>((r) => (answer = r)));
    consume.mockReset().mockResolvedValue({ outcome: "reset", resetsLeft: 1 });
    read.mockReset().mockReturnValue(new Promise(() => {}));
    toast.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  /** Click at T0, the owner confirms `after` ms later. */
  const spend = async (view: ResetCreditsView, after: number, profile = "gamma") => {
    const done = spendResetCredit({ hostId: `h-${profile}`, profile, view, t: t as never, locale: "en" });
    await Promise.resolve();
    vi.setSystemTime(T0 + after);
    answer?.(true);
    await done;
  };

  // Review 6cd527efa (cases from the review): a newer read that rules a use out stops it even without rows.
  it.each([true, false])("a newer read rules out a use even without rows (supported = %s)", async (supported) => {
    const view = codexView({ availableCount: 2, credits: [A, B] });
    const done = spendResetCredit({ hostId: "h-stop", profile: "gamma", view, t: t as never, locale: "en" });
    await Promise.resolve();
    const latest = codexView({ supported, availableCount: supported ? 0 : null, credits: [], detailsComplete: false });
    useResetCredits.setState({ views: { ["h-stop gamma"]: latest } });
    answer(true);
    await done;
    expect(consume).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith("resets.stopped.gone");
    expect(read).toHaveBeenCalledWith("gamma", true);
  });

  it("count only: a newer read of 0 stops it; a newer read whose count is unknown (it failed) does not", async () => {
    const view = codexView({ availableCount: 2, detailsComplete: false, credits: [] });
    const run = async (latest: ResetCreditsView) => {
      const done = spendResetCredit({ hostId: "h-count", profile: "gamma", view, t: t as never, locale: "en" });
      await Promise.resolve();
      useResetCredits.setState({ views: { ["h-count gamma"]: latest } });
      answer(true);
      await done;
    };
    await run(codexView({ availableCount: 0, detailsComplete: false, credits: [] }));
    expect(consume).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith("resets.stopped.gone");
    toast.mockClear();
    await run(codexView({ availableCount: null, detailsComplete: false, credits: [], error: "503 upstream" }));
    expect(consume).toHaveBeenCalledTimes(1);
    expect(consume.mock.calls[0]![1].creditId).toBeNull();
  });

  it("a pending upper bound is not an exact post-use balance", async () => {
    vi.setSystemTime(T0 + 125_000);
    consume.mockResolvedValueOnce({ outcome: "reset" });
    const view = codexView({ availableCount: 4, detailsComplete: false, credits: [A, B] });
    await spend(view, 125_000);
    expect(confirm.mock.calls[0]![0]).toContain("resets.confirm.leftPendingExpiring");
    expect(consume.mock.calls[0]![1].creditId).toBe("rc_b");
    expect(toast.mock.calls[0]![0]).not.toMatch(/^resets.outcome.resetLeft/);
    expect(toast.mock.calls[0]![0]).toBe("resets.outcome.reset");
  });

  it("a certain count with no balance in the reply still says what is left", async () => {
    consume.mockResolvedValueOnce({ outcome: "reset" });
    await spend(codexView({ availableCount: 2, credits: [A, B] }), 10_000);
    expect(toast).toHaveBeenCalledWith(`resets.outcome.resetLeft${JSON.stringify({ n: 1 })}`);
  });

  it("confirmed in time: the request asks for the credit the dialog named", async () => {
    await spend(codexView({ availableCount: 2, credits: [A, B] }), 10_000);
    expect(confirm.mock.calls[0]![0]).toContain(expiryText(A.expiresAt!, "en", T0));
    expect(consume.mock.calls[0]![1].creditId).toBe("rc_a");
  });

  it("A expires while the dialog is open: nothing is used (never B), the owner is told and the credits are read again", async () => {
    await spend(codexView({ availableCount: 2, credits: [A, B] }), 125_000);
    expect(consume).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(expect.stringMatching(/^resets\.stopped\.expired/));
    expect(read).toHaveBeenCalledWith("gamma", true);
  });

  it("only A, expired while the dialog is open: nothing is used (never the server's pick)", async () => {
    await spend(codexView({ availableCount: 1, credits: [A] }), 125_000);
    expect(consume).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(expect.stringMatching(/^resets\.stopped\.expired/));
  });

  it("only A, already past its expiry at the click (the line not caught up): no dialog, nothing used, read again", async () => {
    vi.setSystemTime(T0 + 125_000);
    await spendResetCredit({ hostId: "h-x", profile: "gamma", view: codexView({ availableCount: 1, credits: [A] }), t: t as never, locale: "en" });
    expect(confirm).not.toHaveBeenCalled();
    expect(consume).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith("resets.stopped.gone");
    expect(read).toHaveBeenCalledWith("gamma", true);
  });

  it("A already expired at the click, B usable: the dialog names B and B is asked for", async () => {
    vi.setSystemTime(T0 + 125_000);
    const done = spendResetCredit({ hostId: "h-y", profile: "gamma", view: codexView({ availableCount: 2, credits: [A, B] }), t: t as never, locale: "en" });
    await Promise.resolve();
    answer(true);
    await done;
    expect(confirm.mock.calls[0]![0]).toContain(`"n":1,"at":"${expiryText(B.expiresAt!, "en", T0 + 125_000)}"`);
    expect(consume.mock.calls[0]![1].creditId).toBe("rc_b");
  });

  it("a credit with no expiry is asked for however long the dialog stays open", async () => {
    await spend(codexView({ availableCount: 1, credits: [KEEP] }), 30 * 86_400_000);
    expect(consume.mock.calls[0]![1].creditId).toBe("rc_keep");
  });

  it("only the count known (no rows): the server picks", async () => {
    await spend(codexView({ availableCount: 2, detailsComplete: false, credits: [] }), 125_000);
    expect(consume.mock.calls[0]![1].creditId).toBeNull();
  });

  it("a read while the dialog was open no longer lists it: nothing used", async () => {
    const view = codexView({ availableCount: 2, credits: [A, B] });
    const done = spendResetCredit({ hostId: "h-z", profile: "gamma", view, t: t as never, locale: "en" });
    await Promise.resolve();
    useResetCredits.setState((s) => ({ views: { ...s.views, ["h-z\u0000gamma"]: codexView({ availableCount: 1, credits: [B] }) } }));
    answer(true);
    await done;
    expect(consume).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith("resets.stopped.gone");
    expect(targetStillUsable(A, codexView({ availableCount: 1, detailsComplete: false, credits: [B] }), T0)).toBe("ok");
    expect(creditToUse(view, T0 + 125_000)).toBe("rc_b");
  });
});
