// Compile-time checks are also included by tsconfig.web.json. These protect the stable
// baseline's page/timeline shapes when the engine and renderer evolve separately.
import { expect, expectTypeOf, it } from "vitest";
import { SLOT_SPECS } from "../src/renderer/src/modules/slots";
import type * as SDK from "@cutex-desktop/plugin-sdk";
import type { MessageKey } from "../src/renderer/src/i18n";
import type { AppModule, AppModuleHost, ModuleContext, ModuleServices, SideBodyProps, SlotMap } from "../src/renderer/src/modules/slots";
import type { HostInput, ModuleContext as EngineModuleContext, ModuleDefinition, ModuleHost, PageParams } from "../src/renderer/src/modules/types";

it("uses the SDK as the one definition of neutral contracts", () => {
  expectTypeOf<HostInput>().toEqualTypeOf<SDK.ModuleHostTarget>();
  expectTypeOf<PageParams>().toEqualTypeOf<SDK.PageParams>();
  expectTypeOf<AppModule>().toEqualTypeOf<SDK.ModuleDefinition<SlotMap, ModuleServices, MessageKey>>();
  expectTypeOf<ModuleContext>().toEqualTypeOf<SDK.ModuleContext<SlotMap, ModuleServices, MessageKey>>();
  expectTypeOf<AppModuleHost>().toEqualTypeOf<SDK.ModuleHost<SlotMap, ModuleServices, MessageKey>>();
  expectTypeOf<ModuleDefinition<SlotMap>>().toEqualTypeOf<SDK.ModuleDefinition<SlotMap>>();
  expectTypeOf<EngineModuleContext<SlotMap>>().toEqualTypeOf<SDK.ModuleContext<SlotMap>>();
  expectTypeOf<ModuleHost<SlotMap>>().toEqualTypeOf<SDK.ModuleHost<SlotMap>>();
});

// v1.15 (§12.1): a module names the optional cutex component its pages need; the engine does not gate on it.
export const componentRequiresProbe: AppModule = { id: "probe", titleKey: "jobs.title", requires: { capabilities: ["job-service"], component: "job-service" } };
// @ts-expect-error A component is one name, not a list.
export const componentRequiresListProbe: AppModule = { id: "probe", titleKey: "jobs.title", requires: { component: ["job-service"] } };

// v1.16 (§23): a signed pack's entry exports the range, an ordinary definition and its own messages.
export const packEntryProbe: SDK.ModulePackEntry<SlotMap, ModuleServices, MessageKey> = { moduleApi: "^1.16", module: componentRequiresProbe, messages: { en: { "probe.title": "Probe" } } };
// @ts-expect-error A pack entry must say which MODULE_API_VERSION range it was built for.
export const packEntryNoRangeProbe: SDK.ModulePackEntry<SlotMap, ModuleServices, MessageKey> = { module: componentRequiresProbe };
it("v1.16 pack ranges still load with the additive v1.42 API", async () => {
  const { moduleApiSatisfies, moduleApiVerdict, MODULE_API_VERSION, MODULE_PACK_HOST_GLOBAL } = await import("@cutex-desktop/plugin-sdk");
  expect(MODULE_API_VERSION).toBe("1.42");
  expect(MODULE_PACK_HOST_GLOBAL).toBe("__CUTEX_MODULE_HOST__");
  expect(moduleApiSatisfies(`^${MODULE_API_VERSION}`, MODULE_API_VERSION)).toBe(true);
  expect(moduleApiSatisfies("^1.16", MODULE_API_VERSION)).toBe(true);
  expect(moduleApiSatisfies("^1.41", MODULE_API_VERSION)).toBe(true);
  expect(moduleApiVerdict("^1.43", MODULE_API_VERSION)).toBe("needsNewerApp");
  expect(moduleApiVerdict("~1.15", MODULE_API_VERSION)).toBe("needsNewerModule");
});

function compileContract(ctx: ModuleContext) {
  ctx.contribute("main.page", { id: "probe.page", Page: () => null, useTitle: () => [] });
  ctx.contribute("timeline.received", { id: "probe.received", schemas: ["probe.v1"], Row: () => null });
  ctx.contribute("timeline.tool", { id: "probe.tool", match: () => true, Row: () => null });
  ctx.services.ui.openPage("probe.page", { mode: "compact" });
  ctx.services.ui.closePage();
  // @ts-expect-error Page params remain string-only, even though the host is slot-generic.
  ctx.services.ui.openPage("probe.page", { count: 4 });
  // @ts-expect-error A page must provide its breadcrumb hook.
  ctx.contribute("main.page", { id: "probe.page", Page: () => null });
  // @ts-expect-error A received renderer dispatches by schemas, not a tool predicate.
  ctx.contribute("timeline.received", { id: "probe.received", match: () => true, Row: () => null });
  // @ts-expect-error Slot names are the application's exact closed map.
  ctx.contribute("arbitrary.slot", { id: "probe.item" });
  // @ts-expect-error SDK generics must preserve the application's exact translation keys.
  ctx.t("nonexistent-sdk-translation");
  // v1.2: fixed surface ids only; overlays report their space.
  ctx.contribute("conversation.statusSurface", { id: "probe.surface", surface: "capsule", intents: ["view"] });
  // @ts-expect-error No arbitrary status surface ids (no general layout system).
  ctx.contribute("conversation.statusSurface", { id: "probe.surface", surface: "sidebar", intents: ["view"] });
  ctx.contribute("conversation.overlay", { id: "probe.overlay", Overlay: ({ reserve }) => (reserve({ anchor: "top", overColumn: true }), null) });
  // v1.4 (§18): right-side components with declared placement.
  const side = {
    id: "probe.side",
    titleKey: "side.column",
    icon: () => null,
    instances: "multi",
    defaultBinding: "agent",
    placement: { home: "workspace", prefer: [{ containing: "probe.other" }, { group: "workspace" }, "active"], otherwise: "active-page", order: 300, share: 0.3 },
    parseParams: (p: SDK.Json) => (typeof p === "string" ? { path: p } : null),
    dedupeKey: (p: { path: string }) => p.path,
    init: (p: { path: string }) => ({ path: p.path }),
    useTab: ({ instance }: { instance: { state: { path: string } } }) => ({ title: instance.state.path }),
    Body: () => null,
  } as const;
  ctx.contribute("side.component", side);
  ctx.services.side.open("probe.side", "a.ts", { target: "maximised", pin: true });
  ctx.services.side.reveal({ instanceId: "i1" });
  // v1.9 (§18.13): a keepAlive "hidden" component holds its instance mounted while something live needs it.
  const HoldingBody = ({ keepMounted, held }: SideBodyProps<{ path: string }>) => {
    const accepted: boolean = keepMounted(true);
    const isHeld: boolean = held;
    void [accepted, isHeld, keepMounted(false)];
    // @ts-expect-error keepMounted takes hold / release, not a predicate.
    keepMounted(() => true);
    return null;
  };
  ctx.contribute("side.component", { ...side, keepAlive: "hidden", Body: HoldingBody });
  expectTypeOf<SideBodyProps<null>["keepMounted"]>().toEqualTypeOf<(hold: boolean) => boolean>();
  expectTypeOf<SideBodyProps<null>["held"]>().toEqualTypeOf<boolean>();
  // v1.11 (§18.2): a preview promotes itself to a kept tab once it holds work.
  expectTypeOf<SideBodyProps<null>["keep"]>().toEqualTypeOf<() => void>();
  // v1.10 (§18.14): a background card created and held in one call; the locator only drops that pre-hold.
  const bg = ctx.services.side.openHeld("probe.side", "a.ts", { binding: { kind: "agent", hostId: "local", sessionId: "s2" }, hostEpoch: "e1" });
  if (bg.status === "opened") {
    const released: boolean = ctx.services.side.releaseHold(bg.hold, { discard: true });
    void [released, ctx.services.side.releaseHold(bg.hold)];
  } else if (bg.status === "unavailable") {
    const code: "hold-limit" | "not-holdable" | "scope-invalid" | "scope-unsupported" | "module-off" | "host-offline" | "unknown-kind" | "capability" | "agent-feature" | "bad-params" | "no-agent" = bg.reason;
    void code;
  }
  // v1.11 (§18.3): launchers pin to the title bar by default or never; multi kinds may give new-instance params.
  ctx.contribute("side.component", { ...side, launcher: { order: 100, pin: "default", params: () => "a.ts", newParams: () => "b.ts" } });
  ctx.contribute("side.component", { ...side, launcher: { order: 100, pin: "never", params: () => null } });
  ctx.contribute("side.component", { ...side, launcher: { order: 100, params: () => "a.ts" } });
  // v1.25: optional presentation grouping; old launchers remain valid.
  ctx.contribute("side.component", { ...side, launcher: { order: 100, category: "content", params: () => "a.ts" } });
  ctx.contribute("side.component", { ...side, launcher: { order: 100, category: "tool", params: () => "a.ts" } });
  // @ts-expect-error Launcher category is a closed presentation union.
  ctx.contribute("side.component", { ...side, launcher: { order: 100, category: "other", params: () => "a.ts" } });
  // @ts-expect-error Pinning is "default" or "never" (omitted = not pinned until the owner pins it).
  ctx.contribute("side.component", { ...side, launcher: { order: 100, pin: "always", params: () => null } });
  // @ts-expect-error v1.11 replaced the app-internal launcher.button with launcher.pin.
  ctx.contribute("side.component", { ...side, launcher: { order: 100, button: true, params: () => null } });
  // v1.11 (§18.8): a background open keeps the card's shown tab (Ctrl/⌘ + click).
  ctx.services.side.open("probe.side", "b.ts", { pin: true, background: true });
  // @ts-expect-error openHeld never reveals or focuses: those options do not exist on it.
  ctx.services.side.openHeld("probe.side", "a.ts", { reveal: true });
  // @ts-expect-error A plain open has no hold option (v1.10 uses openHeld).
  ctx.services.side.open("probe.side", "a.ts", { hold: true });
  void ctx.services.side.close("i1");
  ctx.services.side.closePeek();
  ctx.services.side.list("probe.side");
  void ctx.services.timeline.focusTurn("local", "s1", "t1");
  void ctx.services.refs.open({ hostId: "local", kind: "turn", key: "k", title: "t", params: {} }, { how: "peek" });
  ctx.services.refs.parse({});
  ctx.services.refs.here();
  // @ts-expect-error A side component must declare its placement.
  ctx.contribute("side.component", { ...side, placement: undefined });
  // @ts-expect-error A side component must have a Body.
  ctx.contribute("side.component", { ...side, Body: undefined });
  // @ts-expect-error Params from other modules are validated: parseParams is required.
  ctx.contribute("side.component", { ...side, parseParams: undefined });
  // @ts-expect-error The right side has no "left" fallback (the gutter is §19).
  ctx.contribute("side.component", { ...side, placement: { home: "workspace", otherwise: "left" } });
  // @ts-expect-error v3 removed placement.stack (one kind per card).
  ctx.contribute("side.component", { ...side, placement: { home: "workspace", stack: "own" } });
  // v1.4 (§19): two sides and refs (declared; hosts pending).
  ctx.contribute("conversation.gutter", { id: "probe.gutter", side: "left", order: 1, titleKey: "side.column", icon: () => null, Body: () => null, dockMinWidth: 320 });
  // v1.8: stable top entry (full-width/narrow layouts keep it out of the composer).
  ctx.contribute("conversation.gutter", { id: "probe.top", side: "left", anchor: "top", order: 1, titleKey: "side.column", icon: () => null });
  // @ts-expect-error Only top and composer are supported trigger anchors.
  ctx.contribute("conversation.gutter", { id: "probe.top", side: "left", anchor: "bottom", order: 1, titleKey: "side.column", icon: () => null });
  // @ts-expect-error Gutters are left / right only.
  ctx.contribute("conversation.gutter", { id: "probe.gutter", side: "top", order: 1, titleKey: "side.column", icon: () => null });
  ctx.contribute("timeline.turnAttachment", { id: "probe.attach", margin: { side: "right", minWidth: 200 }, Attachment: () => null });
  ctx.contribute("ref.action", { id: "probe.action", kinds: ["turn"], icon: () => null, titleKey: "side.column", run: () => {} });
  // @ts-expect-error A ref action must run.
  ctx.contribute("ref.action", { id: "probe.action", icon: () => null, titleKey: "side.column" });
  ctx.contribute("ref.target", { id: "probe.target", kind: "probe.note", role: "content", open: () => ({ status: "opened", where: "card" }) });
  // @ts-expect-error A ref target names its kind.
  ctx.contribute("ref.target", { id: "probe.target", role: "content", open: () => ({ status: "opened", where: "card" }) });
  // v1.7 (§19.6): `cutex:<kind>/<key>` link chips and image thumbnails come from the kind's provider.
  ctx.contribute("ref.target", {
    id: "probe.target",
    kind: "probe.note",
    role: "content",
    open: () => ({ status: "opened", where: "card" }),
    useLink: (ref) => ({ tooltip: ref.title, badge: "v2", tone: "warn", icon: () => null }),
    thumbnail: async (_ref, maxBytes) => ({ mime: "image/png", encoding: "base64", content: "", size: Math.min(1, maxBytes), truncated: false }),
  });
  // @ts-expect-error A chip's tone is one of the three.
  ctx.contribute("ref.target", { id: "probe.target", kind: "probe.note", role: "content", open: () => ({ status: "opened", where: "card" }), useLink: () => ({ tone: "loud" }) });
  // StatusItem v1.4 fields: an icon and the right-side component adapter.
  ctx.contribute("conversation.status", { id: "probe.status", titleKey: "side.column", defaultPlace: "capsule", useStatus: () => null, Body: () => null, icon: () => null, side: { order: 650 } });
  // v1.6 (§20): an action beside a module-owned profile field.
  ctx.contribute("profile.fieldAction", { id: "probe.fieldAction", field: "claudeAccount", Action: ({ pick }) => (void pick("ca-probe"), null) });
  // @ts-expect-error Only fields of both the profile PATCH and the create body.
  ctx.contribute("profile.fieldAction", { id: "probe.fieldAction", field: "apiKey", Action: () => null });
  // v1.12 (§21): a tab of the 项目 page, with an optional count phrase for the overview.
  ctx.contribute("project.tab", { id: "probe.projectTab", tab: "probe", order: 350, titleKey: "side.column", Body: ({ hostId, projectId }) => (hostId && projectId ? null : null), useSummary: ({ projectId }) => projectId });
  // @ts-expect-error A project tab needs its deep-link name.
  ctx.contribute("project.tab", { id: "probe.projectTab", order: 350, titleKey: "side.column", Body: () => null });
  // v1.35 (§32): a project page and an 概览 card; their components get the public summary only.
  ctx.contribute("project.page", { id: "probe.projectPage", page: "probe", order: 100, titleKey: "side.column", Body: ({ name, memberCount, openPage }) => (name && memberCount ? (openPage("overview"), null) : null) });
  ctx.contribute("project.overviewCard", { id: "probe.projectCard", order: 100, titleKey: "side.column", link: { page: "probe" }, Body: ({ directorName, narrow }) => (directorName && narrow ? null : null) });
  // @ts-expect-error A project page needs its deep-link name.
  ctx.contribute("project.page", { id: "probe.projectPage", order: 100, titleKey: "side.column", Body: () => null });
  // @ts-expect-error No host call reaches a project slot component: its props have no api.
  ctx.contribute("project.overviewCard", { id: "probe.projectCard", order: 100, titleKey: "side.column", Body: ({ api }) => (api ? null : null) });
  // v1.13 (§19.3): the session's opening above its first turn (read-only props, one per session).
  ctx.contribute("timeline.intro", { id: "probe.intro", order: 100, when: (p) => !!p.agentName, render: (p) => (p.sessionId ? null : null) });
  // @ts-expect-error An intro item must render.
  ctx.contribute("timeline.intro", { id: "probe.intro", render: undefined });
  // v1.14 (§22): an action in a reply's code-block toolbar, picked per block by a pure match.
  ctx.contribute("timeline.codeBlockAction", { id: "probe.codeRun", order: 100, match: ({ language, platform, hostId }) => language === "bash" && platform !== "windows" && !!hostId, Action: ({ code, sessionId, incomplete }) => (code && sessionId && !incomplete ? null : null) });
  // @ts-expect-error A code-block action needs its match.
  ctx.contribute("timeline.codeBlockAction", { id: "probe.codeRun", Action: () => null });
  // @ts-expect-error The platform is the host list's HostPlatform, not a Node platform name.
  ctx.contribute("timeline.codeBlockAction", { id: "probe.codeRun", match: ({ platform }) => platform === "win32", Action: () => null });
  // v1.17 (§24): a pane kind — single / multi, its binding mode, a title hook and its Body (SideBodyProps).
  ctx.contribute("pane.kind", {
    id: "probe.pane",
    titleKey: "side.column",
    icon: () => null,
    instances: "single",
    binding: "follow",
    parseParams: (p) => (typeof p === "string" ? p : null),
    init: (p) => p,
    useTitle: ({ instance }) => ({ title: String(instance.state), attention: 1 }),
    Body: ({ instance, setState, visible }) => (visible ? (setState(instance.state), null) : null),
    minSize: { w: 320, h: 160 },
    tile: true,
    dock: null,
    popOut: false,
  });
  // @ts-expect-error A pane kind's binding is agent / host / follow / none (no side `workspace` binding).
  ctx.contribute("pane.kind", { id: "probe.pane", titleKey: "side.column", icon: () => null, instances: "single", binding: "workspace", parseParams: () => null, init: () => null, useTitle: () => ({ title: "" }), Body: () => null });
  // @ts-expect-error instances is single / multi (not the side slot's singleton).
  ctx.contribute("pane.kind", { id: "probe.pane", titleKey: "side.column", icon: () => null, instances: "singleton", binding: "none", parseParams: () => null, init: () => null, useTitle: () => ({ title: "" }), Body: () => null });
  // v1.18 (§25): the desktop layer behind the panes; lead / conditional / active sidebar entries.
  ctx.contribute("pane.desktop", { id: "probe.desk", Desktop: ({ reason, hostId }) => (void [reason, hostId], null), useShowWhenEmpty: () => true });
  // @ts-expect-error The desktop layer gets the reason as "empty" | "desktop".
  ctx.contribute("pane.desktop", { id: "probe.desk", Desktop: ({ reason }: { reason: number }) => (void reason, null) });
  ctx.contribute("nav.primary", { id: "probe.lead", icon: () => null, titleKey: "side.column", target: { run: () => {} }, lead: true, useShown: () => true, useActive: () => false });
  // v1.20 (§25.3): the tray's dock on the desktop layer; the layer stays mounted behind panes ("covered").
  ctx.contribute("pane.desktop", {
    id: "probe.dock",
    Desktop: ({ reason, tray }) => (void [reason === "covered", tray], null),
    Dock: ({ placement, onUsed }) => (void [placement === "overlay", onUsed], null),
    useDockCount: () => 0,
  });
  // @ts-expect-error The dock is placed "desktop" | "overlay".
  ctx.contribute("pane.desktop", { id: "probe.dock", Desktop: () => null, Dock: ({ placement }: { placement: number; onUsed(): void }) => (void placement, null) });
  // v1.19 (§26): the window bar's search field.
  ctx.contribute("window.search", { id: "probe.search", placeholderKey: "side.column", keys: () => "Ctrl K", open: () => {} });
  // @ts-expect-error A search field says what it searches (placeholderKey) and what a click does (open).
  ctx.contribute("window.search", { id: "probe.search", keys: () => "Ctrl K" });
  // v1.22 (§27, design 032): a desktop widget kind — sizes in grid steps, a shape, a settings schema, the component.
  ctx.contribute("desktop.widget", {
    id: "probe.widget",
    titleKey: "side.column",
    icon: () => null,
    size: { min: [10, 10], max: [40, 40], default: [20, 12], presets: { s: [12, 12] } },
    shape: "round",
    multiple: true,
    refresh: "minute",
    settings: [
      { key: "name", type: "text", labelKey: "side.column", maxLength: 24 },
      { key: "rows", type: "list", labelKey: "side.column", max: 4, addLabelKey: "side.column", itemDefaults: { tz: "UTC" }, fields: [{ key: "tz", type: "timezone", labelKey: "side.column" }] },
    ],
    defaults: (locale) => ({ name: locale }),
    Widget: ({ width, height, settings, now, arranging, actions, source }) => (void [width + height, settings.name, now, arranging, actions.openPage, source.kind], null),
  });
  // @ts-expect-error A widget kind declares its sizes (min / max / default in grid steps).
  ctx.contribute("desktop.widget", { id: "probe.widget", titleKey: "side.column", icon: () => null, Widget: () => null });
  // @ts-expect-error The shell draws only these shapes.
  ctx.contribute("desktop.widget", { id: "probe.widget", titleKey: "side.column", icon: () => null, size: { min: [1, 1], max: [2, 2], default: [1, 1] }, shape: "hexagon", Widget: () => null });
  // v1.17 (§24.5): open any pane kind; side.open stays (its alias for tool kinds).
  const opened = ctx.services.panes.open("core.conversation", { sessionId: "s2", hostId: "local" }, { beside: true });
  if (opened.status === "opened") void [opened.kind, opened.paneId, opened.instanceId];
  ctx.services.panes.open("page:probe.page", { mode: "compact" }, { focus: true });
  ctx.services.panes.open("probe.side", "a.ts", { background: true });
  // @ts-expect-error No pane open option for the side's placement targets.
  ctx.services.panes.open("probe.side", "a.ts", { target: "maximised" });
}

void compileContract;


it("pins the declared slot defaults and placement choices", () => {
  expect(Object.fromEntries(Object.entries(SLOT_SPECS).map(([slot, spec]) => [slot, {
    unavailable: spec.unavailable,
    ...(spec.placement ? { placement: { values: spec.placement.values, default: spec.placement.default({ id: "probe.item", defaultPlace: "bar" } as SDK.SlotItemBase) } } : {}),
  }]))).toEqual({
    "settings.page": { unavailable: "hide" },
    "settings.section": { unavailable: "hide" },
    // v1.27 (§29): module entries in the tray and the identity menu.
    "tray.entry": { unavailable: "hide" },
    "identity.menu": { unavailable: "hide" },
    // Renderer-internal (not in the SDK): 在主界面调整 panels.
    "customize.region": { unavailable: "hide" },
    // Renderer-internal (§28.1): blocks at the top of the sidebar (开始使用's bubble).
    "sidebar.banner": { unavailable: "hide" },
    // v1.41, renderer-internal (§18.15): the 「{{agent}}」 page's layout for an agent a module owns.
    "agent.layout": { unavailable: "hide" },
    // v1.36 (§33), renderer-internal: a skin for chat bubbles, and module cards on a personal assistant's 设置 tab.
    "timeline.bubbleSkin": { unavailable: "hide" },
    "timeline.workingIndicator": { unavailable: "hide" },
    "assistant.settingsCard": { unavailable: "hide" },
    "conversation.status": { unavailable: "hide", placement: { values: ["bar", "capsule", "both", "off"], default: "bar" } },
    // v1.2 (§16): status surface providers and the trusted conversation overlay.
    "conversation.statusSurface": { unavailable: "hide" },
    "conversation.overlay": { unavailable: "hide" },
    "nav.primary": { unavailable: "disable" },
    "main.page": { unavailable: "hide" },
    "timeline.received": { unavailable: "hide" },
    "timeline.tool": { unavailable: "hide" },
    // v1.3 (§17): device-side notification methods.
    "notify.method": { unavailable: "hide" },
    // v1.4 (§18, §19): the right side, the two gutters, turn attachments, refs.
    "side.component": { unavailable: "hide" },
    "conversation.gutter": { unavailable: "hide" },
    "timeline.turnAttachment": { unavailable: "hide" },
    "ref.action": { unavailable: "hide" },
    "ref.target": { unavailable: "hide" },
    // v1.6 (§20): actions beside module-owned profile fields.
    "profile.fieldAction": { unavailable: "hide" },
    // v1.12 (§21): tabs of the 项目 page.
    "project.tab": { unavailable: "hide" },
    // v1.35 (§32): a project's extra pages and 概览 cards.
    "project.page": { unavailable: "hide" },
    "project.overviewCard": { unavailable: "hide" },
    "delegation.context": { unavailable: "hide" },
    "approval.routingField": { unavailable: "hide" },
    // v1.13 (§19.3): the session's opening above its first turn.
    "timeline.intro": { unavailable: "hide" },
    // v1.14 (§22): actions in a reply's code-block toolbar.
    "timeline.codeBlockAction": { unavailable: "hide" },
    // v1.32 (§31): actions in the conversation's input box.
    "composer.action": { unavailable: "hide" },
    // v1.17 (§24): pane kinds (side.component / main.page items derive theirs).
    "pane.kind": { unavailable: "hide" },
    // v1.18 (§25): the desktop layer behind the panes.
    "pane.desktop": { unavailable: "hide" },
    // v1.19 (§26): the window bar's search field.
    "window.search": { unavailable: "hide" },
    "desktop.widget": { unavailable: "hide" },
  });
});
