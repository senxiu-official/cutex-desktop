// r308 Google Antigravity (Gemini) runtime in the desktop (cutex docs/development/antigravity-runtime-contract.md): one
// more row of the ACP runtime table, an Antigravity-kind Profile on the host's own Google sign-in (`{name, kind}` only),
// the sign-in status and its guide, the Gemini quota windows, model-specific efforts, and the conversation's context
// event and approval source. Old hosts (no `antigravity-runtime-profiles`) see none of it.
import { describe, expect, it } from "vitest";
import { ACP_RUNTIME_INFO, acpRuntimeAvailable, acpRuntimeOf, isAcpRuntime } from "../src/renderer/src/lib/acpRuntimes";
import { agentFeaturesOf, isAcpAgent, lacks } from "../src/renderer/src/lib/agentFeatures";
import { approvalSourceKeys } from "../src/renderer/src/components/ApprovalSource";
import { profileKind } from "../src/renderer/src/lib/profileKind";
import { initialRuntimes, newProfilePlan, previewCompatibility, reasonKey, RUNTIME_LABEL, type NewProfileDraft } from "../src/renderer/src/lib/profileVariants";import { primaryVariantOwnsDefaults, effortIds, runtimeModelChoices } from "@cutex-desktop/cutex-client/models";
import { choiceFor, createKindOf, createPlanOf, providerCards, resolveChoice } from "../src/renderer/src/lib/newProfileModel";
import { cardChips, optionDescription, optionLabel } from "../src/renderer/src/lib/newProfileText";
import { modelEfforts, runtimeEfforts, variantCatalogModels } from "../src/renderer/src/lib/runtimeChoices";import { antigravityGuide, antigravityTone, ANTIGRAVITY_LOGIN_COMMAND } from "../src/renderer/src/lib/antigravityGuide";
import { antigravityStatusOf } from "../src/shared/antigravity";
import { gaugeLabel, gaugeName, gaugeShortLabel } from "../src/renderer/src/lib/quota";
import { contextUsageOf, timelineFromThreadRead } from "../src/renderer/src/lib/timeline";
import { contextReasonMessage } from "../src/renderer/src/lib/contextCompaction";
import { modelFamily } from "../src/renderer/src/lib/avatarThemes";
import { profileProvider } from "../src/renderer/src/lib/provider";
import { translate, type MessageKey } from "../src/renderer/src/i18n";
import type { ProfilePreset } from "../src/shared/ipc";

const t = (key: MessageKey, vars?: Record<string, string | number>) => translate(key, vars);
const gemini = { id: "gemini", aliases: [], label: "Gemini", providerId: "gemini", baseUrl: "", baseUrlRequired: true, defaultModel: "gemini-3.5-pro" } as unknown as ProfilePreset;
const NEW_HOST = new Set(["profile-runtime-variants", "antigravity-runtime-profiles"]);

describe("ACP runtime table: antigravity", () => {
  it("names the protocol, backend, capability, component and the Gemini label", () => {
    expect(ACP_RUNTIME_INFO.antigravity).toMatchObject({ protocol: "antigravity-acp-subset", backend: "antigravity", capability: "antigravity-runtime", known: "antigravity-runtime-profiles", component: "antigravity-runtime", label: "Gemini" });
    expect(isAcpRuntime("antigravity")).toBe(true);
    expect(acpRuntimeOf({ protocol: "antigravity-acp-subset" })).toBe("antigravity");
    expect(acpRuntimeOf({ backend: "antigravity" })).toBe("antigravity");
    expect(acpRuntimeAvailable("antigravity", new Set(["antigravity-runtime-profiles"]))).toBe(false);
    expect(acpRuntimeAvailable("antigravity", new Set(["antigravity-runtime"]))).toBe(true);
    expect(RUNTIME_LABEL.antigravity).toBe("Gemini");
  });

  it("a Gemini session: interrupt and images on, steer / fork / revert / delete off (busy sends queue)", () => {
    const f = agentFeaturesOf({ native: { schema: { protocol: "antigravity-acp-subset", capabilities: { features: { turnInterrupt: true, turnSteer: false, imageInput: true, textInputOnly: false, threadSettingsUpdate: true, contextOccupancy: true } } } }, runtime: { backend: "antigravity" } });
    expect(f.runtime).toBe("antigravity");
    expect(isAcpAgent(f)).toBe(true);
    for (const k of ["turnSteer", "fork", "historyRevert", "threadDelete", "sideChat"] as const) expect(lacks(f, k)).toBe(true);
    expect(lacks(f, "imageInput")).toBe(false);
  });

  it("its approvals are Google Antigravity's own", () => {
    expect(approvalSourceKeys("native", "antigravity")).toEqual({ label: "antigravity.approvalSource", hint: "antigravity.approvalSource.hint" });
    expect(approvalSourceKeys("mcp", "antigravity").label).toBe("approvalSource.mcp");
  });

  it("an Antigravity-kind Profile is its own kind, Gemini-coloured", () => {
    expect(profileKind({ cliKind: "antigravity", authKind: "none" } as never)).toBe("antigravity");
    expect(modelFamily({ cliKind: "antigravity", model: null })).toBe("gemini");
    expect(profileProvider({ name: "g", authKind: "none", cliKind: "antigravity", baseUrl: null, appearance: { providerCategory: "other" } } as never)).toBe("gemini");
    expect(primaryVariantOwnsDefaults("antigravity")).toBe(true);
    expect(primaryVariantOwnsDefaults("dsh")).toBe(false);
  });
});

describe("new Profile: Google Antigravity on the Gemini card", () => {
  it("only on a host with antigravity-runtime-profiles (and variants), first on the Gemini card", () => {
    const old = providerCards([gemini], new Set(["profile-runtime-variants"])).find((c) => c.id === "gemini")!;
    expect(old.options.map((o) => o.auth)).toEqual(["apiKey"]);
    expect(providerCards([], new Set(["profile-runtime-variants"])).some((c) => c.id === "gemini")).toBe(false);
    const card = providerCards([gemini], NEW_HOST).find((c) => c.id === "gemini")!;
    expect(card.options.map((o) => [o.id, o.auth, o.runtime])).toEqual([["antigravity", "antigravitySubscription", "antigravity"], ["apiKey", "apiKey", "codex"]]);
    expect(card.runtimes).toEqual(["antigravity", "codex"]);
    expect(providerCards([], NEW_HOST).find((c) => c.id === "gemini")!.options).toHaveLength(1);
    expect(optionLabel(t, card.options[0]!)).toBe(t("agent-config.profiles.new.kind.antigravity"));
    expect(optionDescription(t, card, card.options[0]!)).toBe(t("antigravity.create.what"));
    expect(cardChips(t, card)).toContain(t("agent-config.profiles.new.kind.antigravity"));
  });

  it("creates `{name, kind:\"antigravity\"}` and nothing else (no key, address or model)", () => {
    expect(createKindOf("antigravitySubscription")).toBe("antigravity");
    const cards = providerCards([gemini], NEW_HOST);
    const card = cards.find((c) => c.id === "gemini")!;
    const r = resolveChoice(cards, choiceFor(card, card.options[0]!))!;
    const plan = createPlanOf(r, { name: "gemini", address: "https://relay.example/v1", apiKey: "sk-should-not-go", model: "gemini-3.5-pro", color: null }, []);
    if (!("plan" in plan)) throw new Error("no plan");
    expect(plan.plan.profile).toEqual({ name: "gemini", kind: "antigravity" });
    expect(plan.plan.account).toBeNull();
  });

  it("runtime rows: Gemini only for its own Profile, greyed with a reason for the others", () => {
    const own = previewCompatibility({ provider: "antigravity", envName: null, baseUrl: "" }, null, { dshInstalled: true, claudeInstalled: true, kimiProfiles: true, antigravityProfiles: true, antigravityInstalled: false });
    expect(own.map((r) => [r.runtime, r.status, r.reason])).toEqual([
      ["codex", "unsupported", "antigravitySubscriptionOnly"], ["dsh", "unsupported", "antigravitySubscriptionOnly"], ["kimi", "unsupported", "antigravitySubscriptionOnly"],
      ["antigravity", "componentNotInstalled", null], ["claude", "unsupported", "antigravitySubscriptionOnly"],
    ]);
    expect(initialRuntimes(own)).toEqual(["antigravity"]);
    const other = previewCompatibility({ provider: "chatgpt", envName: null, baseUrl: "" }, null, { dshInstalled: true, claudeInstalled: true, antigravityProfiles: true });
    expect(other.find((r) => r.runtime === "antigravity")).toMatchObject({ status: "unsupported", reason: "antigravitySubscriptionRequired" });
    expect(initialRuntimes(other)).toEqual(["codex"]);
    expect(reasonKey("antigravitySubscriptionRequired")).toBe("variants.reason.antigravitySubscriptionRequired");
    // Old hosts: no antigravity row at all.
    const legacy = previewCompatibility({ provider: "chatgpt", envName: null, baseUrl: "" }, null, { dshInstalled: true, claudeInstalled: true });
    expect(legacy.some((r) => r.runtime === "antigravity")).toBe(false);
  });

  it("the variants plan: an antigravity create, then the primary variant's defaults", () => {
    const rows = previewCompatibility({ provider: "antigravity", envName: null, baseUrl: "" }, null, { dshInstalled: true, claudeInstalled: true, antigravityProfiles: true, antigravityInstalled: true });
    const draft: NewProfileDraft = { provider: "antigravity", preset: "", baseUrl: "", apiKey: "", envName: null, runtimes: ["antigravity"], defaults: { antigravity: { model: "gemini-3.5-pro", reasoningEffort: "high" } }, name: "g", color: null };
    const r = newProfilePlan(draft, { name: "g" }, rows);
    if (!("plan" in r)) throw new Error(r.error);
    expect(r.plan.create).toEqual({ name: "g", kind: "antigravity" });
    expect(r.plan.addVariants).toEqual([]);
    expect(r.plan.defaultVariant).toBeNull();
    expect(r.plan.primaryDefaults).toEqual({ variantId: "antigravity", defaults: { model: "gemini-3.5-pro", reasoningEffort: "high" } });
    const bare = newProfilePlan({ ...draft, defaults: {} }, { name: "g" }, rows);
    expect("plan" in bare && bare.plan.primaryDefaults).toBeFalsy();
  });
});

describe("models and efforts: only what the host's CLI reported", () => {
  const catalog = { models: [
    { id: "gemini-3.5-pro", isDefault: true, supportedReasoningEfforts: [{ reasoningEffort: "low", description: "Low" }, { reasoningEffort: "high", description: "High" }] },
    { id: "gemini-3.5-flash", isDefault: false, supportedReasoningEfforts: [] },
  ] };

  it("no fixed effort list; per model, default model when none is chosen; adapter rows or ids", () => {
    expect(runtimeEfforts("antigravity")).toEqual([]);
    expect(modelEfforts("antigravity", catalog, null)).toEqual(["low", "high"]);
    expect(modelEfforts("antigravity", catalog, "gemini-3.5-flash")).toEqual([]);
    expect(modelEfforts("antigravity", null, null)).toEqual([]);
    expect(modelEfforts("kimi", null, null)).toEqual(["off", "low", "medium", "high", "max"]);
    expect(effortIds(["low", { reasoningEffort: "max" }, 3, null, "low"])).toEqual(["low", "max"]);
  });

  it("the model select lists the catalog, free text before sign-in", () => {
    expect(runtimeModelChoices("antigravity", catalog, null)).toEqual(["gemini-3.5-pro", "gemini-3.5-flash"]);
    expect(runtimeModelChoices("antigravity", { models: [] }, null)).toBeNull();
    expect(variantCatalogModels(catalog as never)[0]!.supportedReasoningEfforts).toEqual(["low", "high"]);
  });

  it("context settings are greyed with Gemini's own reason", () => {
    expect(contextReasonMessage("antigravityContextSettingsUnsupported").key).toBe("settings.modelContext.unsupportedAntigravity");
  });
});

describe("sign-in status", () => {
  it("keeps cutex's state, folds unknown ones into unavailable, never invents fields", () => {
    expect(antigravityStatusOf({ contractVersion: 1, status: "ready", observedAt: "2026-12-01T00:00:00Z", cliVersion: "1.4.0", tier: "g1-pro-tier", models: [{ id: "gemini-3.5-pro" }, { name: "no id" }] })).toEqual({ contractVersion: 1, status: "ready", observedAt: "2026-12-01T00:00:00Z", cliVersion: "1.4.0", tier: "g1-pro-tier", models: [{ id: "gemini-3.5-pro" }] });
    expect(antigravityStatusOf({ status: "somethingNew" })).toMatchObject({ status: "unavailable", observedAt: null, models: [] });
    expect(antigravityStatusOf(null)).toBeNull();
  });

  it("guides with the host and `agy acp --login` only where a terminal sign-in helps", () => {
    expect(ANTIGRAVITY_LOGIN_COMMAND).toBe("agy acp --login");
    expect(antigravityGuide("ready")).toBeNull();
    expect(antigravityGuide("signedOut")).toEqual({ text: "antigravity.guide.signIn", command: true });
    expect(antigravityGuide("verificationRequired")).toEqual({ text: "antigravity.guide.verify", command: true });
    expect(antigravityGuide("cliMissing")?.command).toBe(false);
    expect(antigravityGuide("componentMissing")?.text).toBe("antigravity.guide.componentMissing");
    expect(antigravityGuide("unknown")?.text).toBe("antigravity.guide.unknown");
    expect(antigravityGuide("unavailable")?.text).toBe("antigravity.guide.unavailable");
    expect(antigravityTone("ready")).toBe("ok");
    expect(antigravityTone("verificationRequired")).toBe("attention");
    expect(antigravityTone("unknown")).toBe("neutral");
    for (const s of ["signedOut", "verificationRequired", "cliMissing", "componentMissing", "unknown", "unavailable"] as const) expect(t(antigravityGuide(s)!.text, { host: "WORKSTATION" })).toContain("WORKSTATION");
  });
});

describe("quota windows and the conversation", () => {
  it("names Gemini's fixed gauge ids in the app language (cutex's labels are fallbacks)", () => {
    const g = (id: string) => ({ id, label: "Gemini", windowLabel: "5h", displayLabel: null });
    expect(gaugeName(g("gemini-five-hour"))).toBe(translate("quota.window.gemini-five-hour"));
    expect(gaugeShortLabel(g("gemini-weekly"))).toBe(translate("quota.window.gemini-weekly"));
    expect(gaugeLabel(g("gemini-five-hour"))).toBe(`Gemini ${translate("quota.window.gemini-five-hour")}`);
    expect(gaugeLabel(g("partner-weekly"))).toBe(translate("quota.window.partner-weekly"));
    expect(gaugeLabel(g("other"))).toBe("Gemini 5h");
  });

  it("reads context occupancy from the thread and the live event", () => {
    const read = timelineFromThreadRead({ thread: { id: "th", turns: [], antigravityContext: { used: 9, size: 90, observedAt: "2026-12-01T00:00:00Z", source: "acp" } } });
    expect(read.contextUsage).toMatchObject({ used: 9, window: 90 });
    const live = contextUsageOf({ native: { kind: "notification", message: { method: "antigravity/contextUsage/updated", params: { threadId: "th", used: 11, size: 90, observedAt: null, source: "acp" } } } } as never);
    expect(live).toMatchObject({ threadId: "th", used: 11, window: 90 });
  });
});
