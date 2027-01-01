// The sidebar's 只看这个工作目录 field (harness C3, cutex r295 session-search-v1; state in lib/sessionSearchStore), shown in
// the 筛选 popover (components/SidebarSearchFilters). The sidebar no longer searches message history itself (owner
// 2026-12-14, search entries design A): 消息搜索 does, a page of its own. Only hosts with the capability get the field.
import { useEffect, useId, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";
import { useApp } from "../store";
import { setDirFilter, useSessionSearch } from "../lib/sessionSearchStore";
import { hostEpoch } from "../../../shared/hosts";
import type { SessionSearchHosts } from "../lib/useSessionSearchHosts";

/**
 * The directory filter in the 筛选 panel (its group names it): one field — which host as its prefix (several in scope),
 * the path (typed, or one of that host's agents' directories), × inside it while one is set.
 */
export function DirFilterRow({ hosts, cwdsOf, focus }: { hosts: SessionSearchHosts; cwdsOf: (hostId: string) => string[]; focus: string }) {
  const { t } = useI18n();
  const dir = useSessionSearch((s) => s.dir);
  const result = useSessionSearch((s) => s.dirResult);
  const listId = useId();
  const firstCapable = hosts.capable.find((h) => h.id === focus)?.id ?? hosts.capable[0]?.id ?? focus;
  const [hostId, setHostId] = useState(dir?.hostId ?? firstCapable);
  const [path, setPath] = useState(dir?.path ?? "");
  // The filter was cleared / changed elsewhere (another layout's row): follow it.
  useEffect(() => {
    if (dir) {
      setHostId(dir.hostId);
      setPath(dir.path);
    }
  }, [dir]);
  const available = hosts.capable.some((h) => h.id === hostId);
  // No filter set and the picked host left (scope / offline): the picker falls back to one that can filter.
  useEffect(() => {
    if (!dir && !available && hosts.capable.length) setHostId(firstCapable);
  }, [dir, available, firstCapable, hosts.capable.length]);
  const apply = (nextHost = hostId, nextPath = path) => {
    // Only a host in scope, online and capable is asked (a suspended filter's host is not, on blur either).
    if (!hosts.capable.some((h) => h.id === nextHost)) return;
    const p = nextPath.trim();
    if (p === (dir?.path ?? "") && nextHost === (dir?.hostId ?? nextHost)) return;
    void setDirFilter(p ? { hostId: nextHost, path: p } : null, hostEpoch(useApp.getState().hosts, nextHost));
  };
  const clear = () => {
    setPath("");
    void setDirFilter(null);
  };
  const hostLabel = (id: string) => hosts.capable.find((h) => h.id === id)?.label ?? id;
  const status = !dir ? null : !available ? t("sidebar.sessionSearch.dirUnavailable") : result?.error ? t("sidebar.sessionSearch.dirFailed", { error: result.error }) : result && !result.ids ? t("sidebar.sessionSearch.dirLoading") : result?.incomplete ? t("sidebar.sessionSearch.dirIncomplete") : null;
  return (
    <div data-sidebar-dir-filter="" className="flex min-w-0 flex-col gap-1">
      {/* One field (owner 2026-12-05): the host is the path's prefix (several hosts in scope), × inside while set. */}
      <div data-sidebar-dir-field="" className="flex h-6 min-w-0 items-center overflow-hidden rounded-ctl border border-border bg-background focus-within:border-accent">
        {hosts.multi && (
          hosts.capable.length > 1 ? (
            <select
              data-sidebar-dir-host=""
              aria-label={t("sidebar.sessionSearch.dirHost")}
              data-tip={t("sidebar.sessionSearch.dirHost")}
              value={hostId}
              onChange={(e) => {
                setHostId(e.target.value);
                if (path.trim()) apply(e.target.value, path);
              }}
              className="h-full max-w-[45%] shrink-0 cursor-pointer truncate border-0 border-r border-border bg-surface pr-0.5 pl-1.5 text-caption text-muted outline-none hover:text-foreground focus-visible:text-accent"
            >
              {hosts.capable.map((h) => <option key={h.id} value={h.id}>{h.label}</option>)}
            </select>
          ) : (
            <span data-sidebar-dir-host="" className="flex h-full max-w-[45%] shrink-0 items-center truncate border-r border-border bg-surface px-1.5 text-caption text-subtle">{hostLabel(hostId)}</span>
          )
        )}
        <input
          data-sidebar-dir-path=""
          list={listId}
          value={path}
          spellCheck={false}
          placeholder={t(hosts.multi ? "searchX.pathShort" : "sidebar.sessionSearch.dirPlaceholder")}
          aria-label={t("sidebar.sessionSearch.dirLabel")}
          onChange={(e) => {
            setPath(e.target.value);
            // Picked from the list: applied at once.
            if ((e.nativeEvent as InputEvent).inputType === "insertReplacementText") apply(hostId, e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") apply();
            if (e.key === "Escape" && path) {
              e.stopPropagation();
              e.preventDefault();
              clear();
            }
          }}
          onBlur={() => apply()}
          className="h-full min-w-0 flex-1 bg-transparent px-1.5 font-mono text-caption outline-none placeholder:font-sans placeholder:text-subtle"
        />
        {dir && <button type="button" aria-label={t("sidebar.sessionSearch.dirClear")} data-tip={t("sidebar.sessionSearch.dirClear")} onClick={clear} className="mr-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-ctl text-subtle hover:bg-hover hover:text-foreground">
          <Icon name="close" size="xs" />
        </button>}
      </div>
      <datalist id={listId}>{cwdsOf(hostId).map((c) => <option key={c} value={c} />)}</datalist>
      {status && <p data-sidebar-dir-status="" className="text-caption text-subtle">{status}</p>}
    </div>
  );
}
