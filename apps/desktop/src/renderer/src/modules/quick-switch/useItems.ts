// The palette's item list (hooks only): built from what the app already holds, once per data change.
// The only fetch is the artifact lists, started when the palette opens (artifacts.ts caches them).
import { useCallback, useEffect, useMemo, useState } from "react";
import { ARTIFACTS_FEATURE } from "../../../../shared/artifactStore";
import { useI18n } from "../../i18n";
import { preloadPage } from "../../lib/lazyPage";
import { hostData, resolveHostScope, type HostLook } from "../../lib/hostScope";
import { useScopedAttention, useScopedSidebar } from "../../lib/scopedSidebarView";
import { featuresOf, useApp } from "../../store";
import { services } from "../app";
import { useSlot } from "../react";
import { cachedArtifacts, loadArtifacts, type ProjectRef } from "./artifacts";
import { agentItems, artifactItems, frontPageItem, newShelfPageItem, pageItems, projectItems, serviceItems, shelfPageItems, type ArtifactSource, type HostState, type ServiceSource } from "./items";
import type { QsItem } from "./model";
import type { DirectHost, ResolveArtifact } from "./direct";
import { loadPinyin, pinyinNow, withPinyin } from "./pinyin";
import { useSide } from "../../lib/sideLayoutStore";
import { readShelfPages } from "./shelfPages";
import { paHostKeys, usePaAgentsVersion } from "../../lib/paNames";
import { hasProjectComms, projectPageTabs } from "../../lib/projectPages";
import { projectTabsNow } from "../../lib/projectTabsView";
import { projectAddonPagesNow } from "../../lib/projectAddonsView";
import { newPage } from "../../lib/sideActions";
import { openPaSurface } from "../../lib/paOpen";

export interface PaletteData {
  items: QsItem[];
  /** There are Shelf pages (the 「Shelf 页」 chip shows). */
  shelves: boolean;
  /** Artifact lists still loading (none cached yet). */
  loadingArtifacts: boolean;
  /** Connected hosts with artifacts, in or out of the view scope: where a whole artifact ID is looked up (direct.ts). */
  artifactHosts: DirectHost[];
  /** Resolves one artifact ref on a host (direct.ts). */
  resolveArtifact: ResolveArtifact;
  /** Host look by id, for the host chips; null = no chips (one-host scope without marks). */
  hostLook(hostId: string | undefined): HostLook | null;
  preloadMainPage(id: string): void;
}

export function usePaletteItems(): PaletteData {
  const { t, locale } = useI18n();
  const scoped = useScopedSidebar();
  const attention = useScopedAttention(scoped.model, scoped.scope);
  const servicesFocus = useApp((s) => s.services);
  const byHost = useApp((s) => s.byHost);
  const nav = useSlot("nav.primary");
  const pages = useSlot("main.page");
  const preloadMainPage = useCallback((id: string) => {
    void preloadPage(pages.find((entry) => entry.mode === "show" && entry.item.id === id)?.item.Page);
  }, [pages]);

  // 成果: per project of each host with `artifacts` (sidebar order), fetched once per open.
  const projects = useMemo<ProjectRef[]>(() => {
    const state = useApp.getState();
    return scoped.model.groups.flatMap((g) => {
      const hostId = g.hostId ?? scoped.scope.focus;
      if (g.kind !== "project" || scoped.stateOf(hostId) !== "live" || !featuresOf(state, hostId).has(ARTIFACTS_FEATURE)) return [];
      return [{ hostId, projectId: g.id, name: g.name }];
    });
    // Project identity only: the rows' activity changes must not refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scoped.model.groups.map((g) => `${g.hostId}|${g.id}`).join(",")]);
  const [artifacts, setArtifacts] = useState<ArtifactSource[]>(() => cachedArtifacts(projects));
  const [loading, setLoading] = useState(projects.length > 0);
  useEffect(() => {
    let live = true;
    setLoading(true);
    void loadArtifacts(projects, (hostId, query) => services.daemonFor(hostId).artifactStoreList(query)).then((lists) => {
      if (!live) return;
      setArtifacts(lists);
      setLoading(false);
    });
    return () => {
      live = false;
    };
  }, [projects]);

  // Read once per open: the palette is modal, the Shelves do not change under it.
  const [shelfPages] = useState(readShelfPages);
  const shelfScope = useSide(s => s.scope);

  const agentList = useMemo(
    () => agentItems({ groups: scoped.model.groups, chats: scoped.model.chats, signals: attention.signals, stateOf: scoped.stateOf, focus: scoped.scope.focus }, t),
    [scoped, attention.signals, t],
  );
  const serviceList = useMemo(() => {
    const state = useApp.getState();
    const hosts: ServiceSource[] = scoped.hosts.map(({ look, state: hostState }) => ({
      hostId: look.id,
      services: (look.connected ? hostData(state, look.id)?.services : null) ?? [],
      state: hostState as HostState,
    }));
    return serviceItems(hosts, t);
    // servicesFocus / byHost: the lists themselves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scoped.hosts, servicesFocus, byHost, t]);
  const artifactList = useMemo(() => artifactItems(artifacts, t), [artifacts, t]);
  const paVersion = usePaAgentsVersion((s) => s.version);
  const pageList = useMemo(() => {
    const top = nav.filter((e) => (e.item.area ?? "top") === "top");
    const footer = nav.filter((e) => e.item.area === "footer");
    const pa = pages.some((e) => e.item.id === "personal-assistants.page" && e.mode === "show");
    return [...pageItems([...top, ...footer].map((e) => ({ item: e.item, disabled: e.mode !== "show" })), t), ...projectItems(scoped.model.groups, scoped.scope.focus, t, paHostKeys().projects, (h) => projectPageTabs(projectTabsNow(h), projectAddonPagesNow(h), hasProjectComms(h, featuresOf(useApp.getState(), h)))), ...(pa ? [frontPageItem(t, locale, () => openPaSurface("main", { tab: "today" }))] : [])];
    // paVersion: the hosts' PA lists (coordination projects).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nav, pages, scoped, t, locale, paVersion]);
  const shelfList = useMemo(() => [...shelfPageItems(shelfPages, t, shelfScope), newShelfPageItem(t, () => void newPage(), shelfPages.length)], [shelfPages, t, shelfScope]);

  // Pinyin (pinyin.ts): loaded on the first open (a separate chunk), the titles' readings computed per list change.
  const [pinyin, setPinyin] = useState(pinyinNow);
  useEffect(() => {
    if (pinyin) return;
    let live = true;
    void loadPinyin().then((lib) => live && setPinyin(lib));
    return () => {
      live = false;
    };
  }, [pinyin]);

  const items = useMemo(() => withPinyin([...agentList, ...serviceList, ...artifactList, ...pageList, ...shelfList], pinyin), [agentList, serviceList, artifactList, pageList, shelfList, pinyin]);
  const hostLook = useMemo(() => {
    const looks = new Map(scoped.scope.hosts.map((h) => [h.id, h]));
    const marks = scoped.scope.showHostMarks;
    return (hostId: string | undefined) => (marks && hostId ? (looks.get(hostId) ?? null) : null);
  }, [scoped.scope]);
  // Every connected host with artifacts, whatever the view scope and whether its sidebar arrived (review 0005c0c1 P2·3).
  const hostViews = useApp((s) => s.hosts);
  const focusDaemon = useApp((s) => s.daemon);
  const focusFeatures = useApp((s) => s.features);
  const artifactHosts = useMemo<DirectHost[]>(() => {
    const state = useApp.getState();
    // Online now (a host retrying its connection keeps its features but cannot answer: review 0810850a P3).
    return resolveHostScope(state).hosts.filter((h) => h.connected && h.indicator.status === "online" && featuresOf(state, h.id).has(ARTIFACTS_FEATURE)).map((h) => ({ id: h.id, label: h.label }));
    // byHost / features: the hosts' features; hostViews: connections.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostViews, byHost, focusFeatures, focusDaemon]);
  const resolveArtifact = useCallback<ResolveArtifact>((hostId, ref) => services.daemonFor(hostId).artifactStoreResolve([ref]), []);
  // The Shelf pages scope is always there: 新建空页 makes the first page too.
  return { items, shelves: true, loadingArtifacts: loading && artifacts.length === 0, artifactHosts, resolveArtifact, hostLook, preloadMainPage };
}
