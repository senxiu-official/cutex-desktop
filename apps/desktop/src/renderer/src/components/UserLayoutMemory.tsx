import { useEffect, useRef, useState } from "react";
import { useOwnerDocument } from "../lib/ownerContext";
import { useI18n } from "../i18n";
import { layoutStore } from "../lib/userLayout";
import { useLayoutView } from "../lib/userLayoutSync";
import { LAYOUT_PENDING_NOTICE_MS, layoutStatusKey } from "../lib/userLayoutView";
import { useHostScope } from "../lib/useHostScope";
import { lastKnownSidebar } from "../lib/scopedSidebarView";
import { refId, type LayoutRef } from "../lib/userLayoutModel";
import { noticeDialog } from "../lib/contextMenu";
import { Button } from "./settings/Form";
import { dialogPanel, dialogScrim } from "../lib/dialogShell";

/** On a cold offline start only the layout references are known. Show those without inventing
 * session/project resources; once a real sidebar snapshot arrives its normal rows take over. */
export function UserLayoutOfflineItems() {
  const { t } = useI18n(); const s = useLayoutView(); const scope = useHostScope();
  if (!s.doc) return null;
  const absent = s.hosts.filter(h => !h.online && scope.hostsInScope.some(v => v.id === h.id) && !lastKnownSidebar(h.id));
  const visible = (r: LayoutRef) => absent.find(h => h.instanceId === r.host);
  const refs = [...s.doc.sections.flatMap(section => section.members.map(ref => ({ ref, section: section.name }))), ...s.doc.projectOrder.map(ref => ({ ref, section: "" })), ...s.doc.starredProjects.map(ref => ({ ref, section: "" })), ...s.doc.pinned.map(ref => ({ ref, section: "" }))];
  const seen = new Set<string>();
  return <div className="max-h-48 overflow-y-auto px-2 text-xs text-muted">
    {refs.filter(({ ref }) => { const id = refId(ref); if (!visible(ref) || seen.has(id)) return false; seen.add(id); return true; }).map(({ ref, section }) => {
      const h = visible(ref)!;
      return <button key={refId(ref)} className="block w-full truncate rounded px-2 py-1.5 text-left opacity-50 grayscale hover:bg-hover" title={t("sidebar.hostRowOffline", { host: h.label })} onClick={() => void noticeDialog(t("sidebar.hostRowOffline", { host: h.label }))}>
        {section ? `${section} · ` : ""}{ref.id} · {h.label}
      </button>;
    })}
  </div>;
}

export function UserLayoutStatus() {
  const { t } = useI18n();
  const s = useLayoutView();
  // Since when writes have been waiting; a re-render once they have waited long enough (lib/userLayoutView).
  const waiting = s.pending > 0;
  const [since, setSince] = useState<number | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!waiting) { setSince(null); return; }
    setSince((v) => v ?? Date.now());
    const timer = setTimeout(() => tick((n) => n + 1), LAYOUT_PENDING_NOTICE_MS + 50);
    return () => clearTimeout(timer);
  }, [waiting]);
  const open = () => import("../store").then(({ useApp }) => useApp.getState().openSettings("me", { anchor: "settings-sync" }));
  const key = layoutStatusKey(s, waiting && since !== null ? Date.now() - since : 0);
  if (!key || !s.memoryHost) return null;
  return <button className="block w-full px-3 py-1.5 text-left text-caption leading-snug text-muted hover:text-foreground" onClick={() => void open()} title={s.error ?? undefined}>{t(key, { host: s.memoryHost.label })}</button>;
}

/** Explicit first migration choice. Escape and the default action both keep the remote document. */
export function UserLayoutMigration() {
  const { t } = useI18n(); const s = useLayoutView();
  const doc = useOwnerDocument();
  const primary = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (s.migration) primary.current?.focus(); }, [s.migration]);
  if (!s.migration) return null;
  const resolve = async (merge: boolean) => { setBusy(true); try { await layoutStore()?.resolveMigration(merge); } finally { setBusy(false); } };
  return <div {...dialogScrim({ layer: 154 })} onKeyDown={e => {
    if (e.key === "Escape" && !busy) { e.preventDefault(); void resolve(false); }
    if (e.key === "Tab") {
      const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
      const at = buttons.indexOf(doc.activeElement as HTMLButtonElement);
      e.preventDefault(); buttons[(at + (e.shiftKey ? buttons.length - 1 : 1)) % buttons.length]?.focus();
    }
  }}>
    <div role="dialog" aria-modal="true" aria-labelledby="layout-migration-title" className={dialogPanel({ width: null, className: "w-[28rem] p-5" })}>
      <p id="layout-migration-title" className="mb-5 text-sm leading-relaxed">{t("layoutMemory.migrate", { host: s.memoryHost?.label ?? "" })}</p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button disabled={busy} onClick={() => void resolve(true)}>{t("layoutMemory.merge")}</Button>
        <button ref={primary} disabled={busy} onClick={() => void resolve(false)} className="rounded-md bg-accent px-3 py-1.5 text-xs text-on-accent">{t("layoutMemory.useRemote", { host: s.memoryHost?.label ?? "" })}</button>
      </div>
    </div>
  </div>;
}
