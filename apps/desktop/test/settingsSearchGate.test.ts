// Settings search lands where Settings renders (review UI-03): the index (lib/settingsSearchView
// settingsSearchDocs) and SettingsSections (modules/Outlet) share lib/settingsGate. Built from the real
// module declarations and catalogs, for zh-CN and en, owner / member / pending, modern and legacy hosts.
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));

const { MODULES } = await import("../src/renderer/src/modules/registry");
const { zhCN } = await import("../src/renderer/src/i18n/zh-CN");
const { en } = await import("../src/renderer/src/i18n/en");
const { cleanText, searchSettings } = await import("../src/renderer/src/lib/settingsSearch");
const { settingsSearchDocs } = await import("../src/renderer/src/lib/settingsSearchView");
const { isSettingsHostPage, settingsCardGate, settingsPageAccess, settingsPageHasHostPicker, settingsSectionGate } = await import("../src/renderer/src/lib/settingsGate");
const { entryCapabilities } = await import("../src/renderer/src/lib/hostGating");
const { USERS_FEATURE } = await import("../src/shared/users");
const { hiddenSettingsCards, unsupportedSettingsCards } = await import("../src/renderer/src/lib/settingsCardsShown");
const { PEERS_FEATURE } = await import("../src/shared/peers");

type Target = import("../src/renderer/src/lib/settingsGate").SettingsGateTarget;
type MessageKey = import("../src/renderer/src/i18n").MessageKey;

const show = <T,>(moduleId: string, item: T) => ({ item, moduleId, mode: "show" as const, missing: [] as string[], waiting: false });
const PAGES = MODULES.flatMap((m) => (m.contributes?.["settings.page"] ?? []).map((item) => show(m.id, item)));
const SECTIONS = MODULES.flatMap((m) => (m.contributes?.["settings.section"] ?? []).map((item) => show(m.id, item)));
const capabilitiesOf = (moduleId: string, item?: { requires?: { capabilities?: readonly string[] } }) =>
  entryCapabilities(MODULES.find((m) => m.id === moduleId), item);

/** Every capability any built-in page, card or module asks for: a current host. */
const MODERN = new Set<string>([
  ...MODULES.flatMap((m) => m.requires?.capabilities ?? []),
  ...PAGES.flatMap((e) => (e.item.sections ?? []).flatMap((s) => s.requires?.capabilities ?? [])),
  ...SECTIONS.flatMap((e) => [...(e.item.requires?.capabilities ?? []), ...(e.item.sections ?? []).flatMap((s) => s.requires?.capabilities ?? [])]),
]);
const host = (features: Iterable<string>) => ({ features: new Set(features), featuresKnown: true });
const OWNER = { isOwner: true, pending: false };
const MEMBER = { isOwner: false, pending: false };
const PENDING = { isOwner: false, pending: true };

it("the page header picks a host only for host pages and pages with a host part", () => {
  const pages = PAGES.filter((entry) => settingsPageHasHostPicker(entry.item)).map((entry) => entry.item.page).sort();
  expect(pages).toEqual([
    "access", "archive", "backend", "browser", "chat-bubbles", "collab", "defaults", "hooks", "input-refinement-detail", "instructions", "mcp", "mention-grants", "nci",
    "notifications", "owner-variables", "plugins", "profiles", "proxy", "registered-mcp", "runtime", "service-notifications", "skills", "storage", "usage",
  ]);
  for (const page of ["general", "appearance", "sidebar", "conversation", "sides", "tray", "desktop", "me", "hosts", "modules", "shortcuts", "whats-new", "updates", "about", "help"]) {
    expect(PAGES.some((entry) => entry.item.page === page), page).toBe(true);
    expect(pages, page).not.toContain(page);
  }
});

/** The default 用语 in a catalog string ({{owner}} → 主人 / owner), as the app shows it. */
const TERMS: Record<string, [string, string]> = { owner: ["主人", "owner"], Owner: ["主人", "Owner"], assistant: ["助理", "assistant"], agent: ["智能体", "agent"] };
const withTerms = (cat: Record<string, string>, zh: boolean) => new Proxy(cat, { get: (c, k: string) => (typeof c[k] === "string" ? c[k].replace(/\{\{(\w+)\}\}/g, (m, w: string) => (TERMS[w] ? TERMS[w][zh ? 0 : 1] : m)) : c[k]) });

function docs(locale: "zh-CN" | "en", hostTarget: Omit<Target, "hostId">, appFeatures: Iterable<string> = MODERN, terms = false, hiddenCards?: ReadonlySet<string>, unsupportedCards?: ReadonlyMap<string, MessageKey>) {
  const [rawCur, rawOther] = locale === "en" ? [en, zhCN] : [zhCN, en];
  const [cur, other] = terms ? [withTerms(rawCur as Record<string, string>, locale !== "en"), withTerms(rawOther as Record<string, string>, locale === "en")] as [typeof en, typeof en] : [rawCur, rawOther];
  const fill = (s: string, vars?: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(vars?.[k] ?? `{${k}}`));
  return settingsSearchDocs({
    pages: PAGES,
    sections: SECTIONS,
    text: (key: MessageKey) => ({ current: cleanText(cur[key]), other: cleanText(other[key]) }),
    t: (key: MessageKey, vars) => fill(cur[key], vars),
    hostTarget: { hostId: "host-a", ...hostTarget },
    appTarget: { hostId: null, host: host(appFeatures), access: null },
    hostLabel: "host-a",
    capabilitiesOf,
    hiddenCards,
    unsupportedCards,
  });
}

/** First result group, and its first available section anchor. */
function top(all: ReturnType<typeof docs>, query: string) {
  const groups = searchSettings(all, query);
  const g = groups[0];
  return { page: g?.page, anchor: g?.sections.find((h) => !h.doc.disabled)?.doc.anchor ?? null, groups };
}

const anchors = (all: ReturnType<typeof docs>) => all.filter((d) => d.anchor && !d.disabled).map((d) => `${d.page}#${d.anchor}`);

it.each(["zh-CN", "en"] as const)("%s: 固定出口 is greyed with the reason on a desktop app without it, and only that card", (locale) => {
  const modern = { host: host(MODERN), access: OWNER };
  const reasons = (browserEgress: boolean) => docs(locale, modern, MODERN, false, undefined, unsupportedSettingsCards({ browserEgress })).filter((d) => d.disabled).map((d) => [d.page, d.anchor, d.disabled]);
  expect(reasons(true)).toEqual([]);
  expect(reasons(false)).toEqual([["browser", "browser-egress", (locale === "en" ? en : zhCN)["browser.egress.exits.unsupported"]]]);
});

it.each(["zh-CN", "en"] as const)("%s: 遥测 / telemetry find the runtime cards, which show 遥测与错误上报", (locale) => {
  const all = docs(locale, { host: host(MODERN), access: OWNER });
  for (const q of ["遥测", "telemetry"]) expect(searchSettings(all, q).find((g) => g.page === "runtime")?.sections.map((h) => h.doc.anchor), q).toContain("runtimes.installed");
});

describe("settings search: model accounts, devices and peers (owner, current host)", () => {
  const modern = { host: host(MODERN), access: OWNER };

  it.each(["zh-CN", "en"] as const)("%s: the MCP row and the former overview take priority over the module switch", (locale) => {
    const all = docs(locale, modern);
    const modules = all.find(d => d.page === "modules" && !d.anchor)!;
    const moduleName = { current: "MCP 与技能", other: "MCP & skills" };
    all.push({ ...modules, sectionTitle: moduleName, anchor: "module-codex-config", keywords: [moduleName] });
    for (const q of ["MCP", "MCP 与技能", "MCP & skills", "运行时配置", "Runtime configuration"]) {
      expect(top(all, q).page, q).toBe("mcp");
    }
    expect(top(all, "MCP 与技能").groups.some(g => g.page === "modules")).toBe(true);
    expect(top(all, "外部服务与授权").page).toBe("registered-mcp");
  });

  it.each(["zh-CN", "en"] as const)("%s: API key / 密钥 / 登录 / login find Profiles first", (locale) => {
    const all = docs(locale, modern);
    for (const q of ["API key", "密钥", "登录", "login"]) expect(top(all, q).page, q).toBe("profiles");
    // The identity key is still found (under 你), just after the model account.
    expect(searchSettings(all, "密钥").map((g) => g.page)).toContain("me");
  });

  // 连接 D plan (2026-10-19): 用户 holds users and signed-in devices; 主机 holds 主机互联 (and which user each linked host belongs to).
  const onPage = (page: string) => (all: ReturnType<typeof docs>, q: string) => searchSettings(all, q, 500).find((g) => g.page === page)?.sections.filter((h) => !h.doc.disabled).map((h) => h.doc.anchor) ?? [];
  const onAccess = onPage("access");
  const onUsers = onAccess;
  // 跨主机 (owner 2026-12-16): the cross-host records are on 协作; their old names still find them there.
  const onCollab = onPage("collab");
  it.each(["zh-CN", "en"] as const)("%s: 设备 / devices find 用户 › 已登录设备; 互联 / linked hosts and the old names find 协作 › 跨主机", (locale) => {
    const all = docs(locale, modern);
    for (const q of ["设备", "devices"]) expect(onUsers(all, q), q).toContain("users-devices");
    for (const q of ["互联", "linked hosts", "互联主机", "跨机协作", "主机互联", "对端主机"]) expect(onCollab(all, q), q).toContain("peers-mine");
    for (const q of ["互联", "linked hosts"]) expect(onAccess(all, q), q).not.toContain("users-peers");
    // "peers" finds the cross-host settings (the former 互联 page) on 协作.
    expect(onCollab(all, "peers")).toContain("peers-settings");
    // The current names find their own cards (Astra review 2026-12-16 §4): the part and the sub-page.
    for (const q of ["跨主机设置", "Cross-host settings"]) expect(onCollab(all, q), q).toEqual(expect.arrayContaining(["peers-settings", "peers-pair", "peers-list"]));
    for (const q of ["跨主机", "Across hosts"]) expect(onCollab(all, q), q).toContain("peers-mine");
    // An assistant's 联络 is 协作 › 个人助理, not the host list.
    for (const q of ["助理联络", "联络设置", "assistant contacts"]) {
      const found = onCollab(all, q);
      expect(found, q).toContain("assistant-contacts");
      expect(found, q).not.toContain("peers-mine");
    }
    // The same-owner pairing's words (orca-skeptic, on main as 我的其他主机) find 我的主机 first (Astra review of 1cf90b351 §3).
    const owned = docs(locale, modern, MODERN, true);
    for (const q of ["这两台都是我的", "同一主人", "我的其他主机", "Both are mine", "Same owner"]) expect(`${top(owned, q).page}#${top(owned, q).anchor}`, q).toBe("collab#peers-mine");
    // 协作 › 个人助理 only while the Settings host has an assistant: the card's own test (Astra review of 1cf90b351 §4).
    const pa = (n: number) => ({ assistants: Array.from({ length: n }, (_, i) => ({ id: `pa-${i}` })) }) as never;
    const withPa = (byHost: Record<string, never>) => docs(locale, modern, MODERN, false, hiddenSettingsCards(byHost, "host-a"));
    for (const q of ["助理联络", "联络设置", "assistant contacts"]) {
      expect(onCollab(withPa({ "host-a": pa(1) }), q), q).toContain("assistant-contacts");
      expect(onCollab(withPa({ "host-a": pa(0) }), q), q).not.toContain("assistant-contacts");
      expect(onCollab(withPa({}), q), q).not.toContain("assistant-contacts");
      // Another host's assistants do not count for the Settings host.
      expect(onCollab(withPa({ "host-b": pa(2) }), q), q).not.toContain("assistant-contacts");
    }
    // The users module's section is found by its cards, not as one more 「用户」 result.
    expect(anchors(all)).not.toContain("access#users.people");
    expect(anchors(all)).not.toContain("access#users-own-devices");
  });
});

describe("settings search follows the connection's role on the settings host", () => {
  it.each(["zh-CN", "en"] as const)("%s member: own devices instead of the owner's lists; host pages greyed with the reason", (locale) => {
    const all = docs(locale, { host: host(MODERN), access: MEMBER });
    for (const q of ["设备", "devices"]) expect(searchSettings(all, q).find((g) => g.page === "access")?.sections.map((h) => h.doc.anchor), q).toContain("users-own-devices");
    for (const a of ["access#users-devices", "access#users-peers", "access#users-list"]) expect(anchors(all)).not.toContain(a);
    const profiles = all.find((d) => d.page === "profiles" && d.anchor === null)!;
    expect(profiles.disabled).toContain("host-a");
    // Nothing under a host page other than 主机 / 用户 can be opened.
    expect(all.filter((d) => d.page !== "access" && d.disabled === null && ["profiles", "defaults", "runtime", "collab"].includes(d.page))).toEqual([]);
  });

  it("pending: neither own devices nor the owner's lists", () => {
    const all = docs("zh-CN", { host: host(MODERN), access: PENDING });
    expect(anchors(all).filter((a) => a.startsWith("access#"))).toEqual(["access#hostConnection", "access#users-me", "access#projectRoot", "access#hostInfo", "access#hostRights", "access#diagnostics"]); // 主机 → 本地桌面应用连接 is this desktop's, for every role; 新项目 is shown read-only to every role
    expect(all.find((d) => d.page === "profiles" && d.anchor === null)!.disabled).toBeTruthy();
  });
});

describe("settings search on a legacy settings host (a current focus host in the scope)", () => {
  it.each(["zh-CN", "en"] as const)("%s: no result leads to a card the page leaves out", (locale) => {
    const all = docs(locale, { host: host([]), access: OWNER });
    // The users module needs `users`: its cards are gone, not a dead link.
    for (const a of ["access#users-devices", "access#users-peers", "access#users-list", "access#users.people"]) expect(all.some((d) => `${d.page}#${d.anchor}` === a)).toBe(false);
    // Every enabled host-page card passes the same gate SettingsSections / the page applies.
    for (const d of all.filter((x) => x.anchor && !x.disabled)) {
      const section = SECTIONS.find((e) => e.item.page === d.page && e.item.id === d.anchor);
      const page = PAGES.find((e) => e.item.page === d.page)!;
      const onHost = isSettingsHostPage(page.item) ? { hostId: "host-a", host: host([]), access: OWNER } : null;
      if (section) expect(settingsSectionGate(section, capabilitiesOf(section.moduleId, section.item), onHost).kind, d.anchor!).toBe("show");
    }
    // Profiles stays usable (its account keywords too).
    expect(top(all, "API key").page).toBe("profiles");
  });

  it("users without peers-v2: devices yes, linked hosts no", () => {
    const all = docs("en", { host: host([...MODERN].filter((c) => c !== PEERS_FEATURE)), access: OWNER });
    expect(anchors(all)).toContain("access#users-devices");
    expect(anchors(all)).not.toContain("access#users-peers");
  });

  it("capabilities still loading: the host's gated cards wait (left out)", () => {
    const all = docs("en", { host: { features: new Set(), featuresKnown: false }, access: OWNER });
    expect(anchors(all)).not.toContain("access#users-devices");
    expect(all.some((d) => d.page === "access" && d.anchor === null)).toBe(true);
  });
});

describe("mixed pages: the host part follows the Settings target, not the focus host", () => {
  it("notifications: the target's capabilities and owner decide the host cards; 本设备 stays", () => {
    const legacy = docs("en", { host: host([]), access: OWNER }, MODERN);
    const levels = legacy.find((d) => d.page === "notifications" && d.anchor === "levels");
    expect(levels?.disabled).toBeTruthy(); // the page shows 「需要升级 cutex」 there
    expect(anchors(legacy)).toContain("notifications#device");
    // 新智能体的提醒 left the page (owner 2026-10-19).
    expect(anchors(legacy)).not.toContain("notifications#newAgentLevel");
    const member = docs("en", { host: host(MODERN), access: MEMBER }, MODERN);
    for (const a of ["notifications#levels", "notifications#newAgentLevel", "notifications#mute"]) expect(member.some((d) => `${d.page}#${d.anchor}` === a), a).toBe(false);
    expect(anchors(member)).toContain("notifications#device");
    // Its settings.section items (owner-notify) render in the host part: gone for a member.
    expect(member.some((d) => d.page === "notifications" && d.anchor === "owner-notify.settings")).toBe(false);
    const modern = docs("en", { host: host(MODERN), access: OWNER }, []);
    expect(anchors(modern)).toContain("notifications#levels");
    expect(anchors(modern)).toContain("notifications#owner-notify.settings");
  });

  it("an offline / unread target keeps its pages findable (they open showing the host's state)", () => {
    const all = docs("zh-CN", { host: null, access: OWNER });
    expect(all.find((d) => d.page === "profiles" && d.anchor === null)?.disabled).toBeNull();
    expect(top(all, "API key").page).toBe("profiles");
    expect(anchors(all)).not.toContain("access#users-devices");
  });
});

describe("lib/settingsGate", () => {
  const entry = (unavailable?: "hide" | "notice") => ({ mode: "show" as const, missing: [], waiting: false, item: { unavailable, titleKey: "users.list" as MessageKey } });
  const target = (features: string[] | null, access = OWNER): Target => ({ hostId: "h", host: features ? host(features) : null, access });

  it("settingsSectionGate: target capabilities, notice vs hide, loading, owner only, app pages", () => {
    expect(settingsSectionGate(entry(), [USERS_FEATURE], target([USERS_FEATURE]))).toEqual({ kind: "show" });
    expect(settingsSectionGate(entry(), [USERS_FEATURE], target([]))).toEqual({ kind: "hidden" });
    expect(settingsSectionGate(entry("notice"), [USERS_FEATURE], target([]))).toEqual({ kind: "notice", missing: [USERS_FEATURE] });
    expect(settingsSectionGate(entry("notice"), [USERS_FEATURE], target(null))).toEqual({ kind: "hidden" });
    expect(settingsSectionGate(entry(), [USERS_FEATURE], target([USERS_FEATURE], MEMBER))).toEqual({ kind: "hidden" });
    expect(settingsSectionGate(entry(), [USERS_FEATURE], null)).toEqual({ kind: "show" });
    expect(settingsSectionGate({ ...entry("notice"), mode: "notice", missing: ["x"] }, ["x"], null)).toEqual({ kind: "notice", missing: ["x"] });
    expect(settingsSectionGate({ ...entry("notice"), mode: "notice", missing: [], waiting: true }, ["x"], null)).toEqual({ kind: "hidden" });
  });

  it("settingsCardGate: access, hiddenWith, requires", () => {
    const t = { host: host(["a"]), access: OWNER };
    expect(settingsCardGate({ access: "member" }, t).kind).toBe("hidden");
    expect(settingsCardGate({ access: "member" }, { ...t, access: MEMBER }).kind).toBe("show");
    expect(settingsCardGate({ access: "member" }, { ...t, access: PENDING }).kind).toBe("hidden");
    expect(settingsCardGate({ access: "owner" }, { ...t, access: MEMBER }).kind).toBe("hidden");
    expect(settingsCardGate({ access: "owner" }, { ...t, access: null }).kind).toBe("show");
    expect(settingsCardGate({ hiddenWith: { capabilities: ["a"] } }, t).kind).toBe("hidden");
    expect(settingsCardGate({ requires: { capabilities: ["b"] } }, t)).toEqual({ kind: "notice", missing: ["b"] });
  });

  it("settingsPageAccess: host pages are the owner's, 用户 is everyone's, app pages always", () => {
    expect(settingsPageAccess({ page: "profiles", source: "host" }, MEMBER)).toBe("notOwner");
    expect(settingsPageAccess({ page: "profiles", source: "host" }, PENDING)).toBe("pending");
    expect(settingsPageAccess({ page: "access", source: "host" }, MEMBER)).toBe("ok");
    expect(settingsPageAccess({ page: "general", source: "local" }, MEMBER)).toBe("ok");
    expect(settingsPageAccess({ page: "profiles", source: "host" }, null)).toBe("ok");
  });
});

// Review 5e8bb1fa5 P2-5: 已配对的设备和客户端 › 全部 is the old pairing list; a host with user management draws nothing
// there (its devices are under 用户), so search offers it only for an old host's owner.
describe("已配对的设备和客户端 › 全部 follows the host's user management", () => {
  const paired = (all: ReturnType<typeof docs>) => anchors(all).includes("access#remote-access.pairing-all");
  it("an old host (pairing, no users): its owner finds it", () => {
    expect(paired(docs("zh-CN", { host: host([...MODERN].filter((c) => c !== USERS_FEATURE)), access: OWNER }))).toBe(true);
  });
  it("a host with users: not for its owner, not for a member", () => {
    expect(MODERN.has(USERS_FEATURE)).toBe(true);
    expect(paired(docs("zh-CN", { host: host(MODERN), access: OWNER }))).toBe(false);
    const member = docs("zh-CN", { host: host(MODERN), access: MEMBER });
    expect(paired(member)).toBe(false);
    expect(anchors(member)).toContain("access#users-own-devices-all");
  });
});
