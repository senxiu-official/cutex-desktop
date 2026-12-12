// The bubble choice shared by 我的聊天气泡 (Settings › 外观), its assistant rows and an assistant's 气泡 card: one compact
// row per selection (a small preview, the name, 更换…), whatever the library's size (owner 2026-12-09). 更换… opens the
// picker: a dialog with a search box and a scrolling grid of thumbnails (默认, then the host's library), each drawn by
// the same layers as the timeline (components/SkinnedBubble).
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { BubbleSkinBox } from "../../components/SkinnedBubble";
import { isImeComposing } from "../../lib/ime";
import { useOverlayRoot } from "../../lib/ownerContext";
import { useTrackOverlay } from "../../lib/openOverlays";
import { bubbleEntryName, type BubbleLibraryEntry, type BubbleNewer, type BubbleRef } from "../../../../shared/chatBubbles";
import { Button, TextInput } from "../../components/settings/Form";
import { ensureHost, useBubbles } from "./store";
import { usePackSkin } from "./skin";

type T = ReturnType<typeof useI18n>["t"];

/** The built-in look of a sample bubble on `side` (the timeline's classes). */
const PLAIN = { right: "rounded-2xl border border-border bg-bubble px-4 py-2", left: "rounded-2xl rounded-tl-md border border-border bg-surface px-3.5 py-2" } as const;

export function SampleBubble({ hostId, sha, side, text, mode, narrow, nowrap }: { hostId: string; sha: string | null; side: "left" | "right"; text: string; mode?: "light" | "dark"; narrow?: boolean; nowrap?: boolean }) {
  const { skin } = usePackSkin(hostId, sha, side, { mode, narrow });
  return (
    <BubbleSkinBox skin={skin} className={`w-fit max-w-full text-ui ${nowrap ? "whitespace-nowrap" : "whitespace-pre-wrap"} ${skin ? "" : PLAIN[side]}`}>
      {text}
    </BubbleSkinBox>
  );
}

/** A small fixed-size preview of a pack (or the default look): the thumbnails of the choice rows, the picker and the library. */
export function Thumb({ hostId, sha, side, className = "h-16" }: { hostId: string; sha: string | null; side: "left" | "right"; className?: string }) {
  const { t } = useI18n();
  return (
    <span className={`pointer-events-none flex w-full items-center overflow-hidden rounded-md bg-background px-2 ${side === "right" ? "justify-end" : "justify-start"} ${className}`}>
      <SampleBubble hostId={hostId} sha={sha} side={side} text={t("chat-bubbles.sample.short")} nowrap />
    </span>
  );
}

export function entryMeta(e: BubbleLibraryEntry, t: T): string {
  // No visibility badge (owner 2026-12-07: packs have no per-pack visibility; the manifest's `private` is ignored here).
  return [t(e.animated ? "chat-bubbles.animated" : "chat-bubbles.static"), e.version ? t("chat-bubbles.version", { version: e.version }) : null].filter(Boolean).join(" · ");
}

/**
 * One selection, compact: its preview, its name and 更换… (the picker). 有新版本 and a pack this device cannot read show
 * under it. `label`: whose selection (an assistant's row on 我的聊天气泡); none on a card that is already its own.
 */
export function BubbleChoice({ hostId, side, value, onPick, disabled, label, title, hostNote }: { hostId: string; side: "left" | "right"; value: BubbleRef | null; onPick(ref: BubbleRef | null): void; disabled?: boolean; label?: ReactNode; /** The picker's heading. */ title?: string; /** Under the heading: whose library the picker lists (an assistant's: fixed to its host). */ hostNote?: string }) {
  const { t, locale } = useI18n();
  useEffect(() => ensureHost(hostId), [hostId]);
  const library = useBubbles((s) => s.hosts[hostId]?.library) ?? [];
  const libraryError = useBubbles((s) => s.hosts[hostId]?.libraryError ?? null);
  const [open, setOpen] = useState(false);
  const entry = value ? library.find((e) => e.sha256 === value.sha256) : undefined;
  const name = !value ? t("chat-bubbles.default") : entry ? bubbleEntryName(entry.name, locale) : value.id;
  const meta = !value ? t("chat-bubbles.defaultHint") : entry ? entryMeta(entry, t) : value.sha256.slice(0, 8);
  return (
    <div className="py-2" data-bubble-choice={value?.sha256 ?? "default"}>
      {libraryError && <p className="mb-2 text-xs text-warn">{t("chat-bubbles.libraryError", { code: libraryError })}</p>}
      {label && <div className="mb-1.5 truncate text-ui text-foreground">{label}</div>}
      <div className="flex min-w-0 items-center gap-3">
        <span className="w-32 shrink-0 rounded-md border border-border"><Thumb hostId={hostId} sha={value?.sha256 ?? null} side={side} className="h-12" /></span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-ui font-medium text-foreground">{name}</span>
          <span className="block truncate text-xs text-subtle">{meta}</span>
        </span>
        <Button disabled={disabled} onClick={() => setOpen(true)}>{t("chat-bubbles.change")}</Button>
      </div>
      {value && !disabled && <NewerVersion newer={entry?.newerVersion} onUpdate={(n) => onPick({ id: value.id, sha256: n.sha256 })} />}
      {value && <PackProblem hostId={hostId} value={value} />}
      {open && <BubblePickerDialog hostId={hostId} side={side} value={value} title={title ?? t("chat-bubbles.pick")} hostNote={hostNote} onPick={onPick} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** Does `e` match the search `q` (lower-cased): any of its names or its id. */
function matches(e: BubbleLibraryEntry, q: string): boolean {
  const names = typeof e.name === "string" ? [e.name] : Object.values(e.name);
  return [...names, e.id].some((n) => n.toLowerCase().includes(q));
}

/** The picker: a search box over a scrolling grid of thumbnails (fixed height); a pick saves and closes. */
export function BubblePickerDialog({ hostId, side, value, title, hostNote, onPick, onClose }: { hostId: string; side: "left" | "right"; value: BubbleRef | null; title: string; hostNote?: string; onPick(ref: BubbleRef | null): void; onClose(): void }) {
  const { t, locale } = useI18n();
  const root = useOverlayRoot();
  const titleId = useId();
  useTrackOverlay(true);
  const library = useBubbles((s) => s.hosts[hostId]?.library) ?? [];
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = useMemo(() => (q ? library.filter((e) => matches(e, q)) : library), [library, q]);
  // A selection the library does not list (another series, or not visible here) still shows, as chosen.
  const chosenMissing = value && !library.some((e) => e.sha256 === value.sha256);
  const pick = (ref: BubbleRef | null) => {
    onPick(ref);
    onClose();
  };
  const showDefault = !q || t("chat-bubbles.default").toLowerCase().includes(q);
  return createPortal(
    <div className="fixed inset-0 z-[151] flex items-start justify-center bg-black/30 pt-[8vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-bubble-picker-dialog=""
        className="flex max-h-[80vh] w-[44rem] max-w-[calc(100vw-2rem)] flex-col gap-3 rounded-xl border border-border bg-surface p-4 shadow-2xl"
        onKeyDown={(e) => !isImeComposing(e) && e.key === "Escape" && (e.stopPropagation(), onClose())}
      >
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1">
            <span id={titleId} className="block truncate text-sm font-medium text-foreground">{title}</span>
            {hostNote && <span className="block truncate text-xs text-subtle" data-bubble-picker-host="">{hostNote}</span>}
          </span>
          <div role="search" className="contents"><TextInput search autoFocus value={query} onChange={setQuery} width="w-56" label={t("chat-bubbles.search")} placeholder={t("chat-bubbles.search")} /></div>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-muted hover:bg-surface-2" aria-label={t("chat-bubbles.batch.close")}>
            <Icon name="close" size="sm" />
          </button>
        </div>
        <div role="radiogroup" aria-labelledby={titleId} className="grid min-h-0 grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] content-start gap-2 overflow-y-auto pr-1" data-bubble-picker="">
          {showDefault && (
            <Tile selected={!value} onPick={() => pick(null)} name={t("chat-bubbles.default")} meta={t("chat-bubbles.defaultHint")}>
              <Thumb hostId={hostId} sha={null} side={side} />
            </Tile>
          )}
          {shown.map((e) => (
            <Tile key={e.sha256} selected={value?.sha256 === e.sha256} onPick={() => pick({ id: e.id, sha256: e.sha256 })} name={bubbleEntryName(e.name, locale)} meta={entryMeta(e, t)}>
              <Thumb hostId={hostId} sha={e.sha256} side={side} />
            </Tile>
          ))}
          {chosenMissing && !q && (
            <Tile selected onPick={onClose} name={value.id} meta={value.sha256.slice(0, 8)}>
              <Thumb hostId={hostId} sha={value.sha256} side={side} />
            </Tile>
          )}
        </div>
        {q && !shown.length && !showDefault && <p className="py-4 text-center text-xs text-subtle">{t("chat-bubbles.noMatch")}</p>}
      </div>
    </div>,
    root,
  );
}

/**
 * 有新版本: the selection points to a pack whose series has a later one on the host (the host moves only the uploader's
 * own selections, and the owner's assistants on an owner upload). 更新 switches this selection to it.
 */
export function NewerVersion({ newer, onUpdate }: { newer: BubbleNewer | undefined; onUpdate(newer: BubbleNewer): Promise<void> | void }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  if (!newer) return null;
  return (
    <div className="mt-2 flex items-center justify-between gap-3" data-bubble-newer={newer.sha256}>
      <span className="text-xs text-subtle">{t("chat-bubbles.newer", { version: newer.version })}</span>
      <Button disabled={busy} onClick={() => { setBusy(true); void Promise.resolve(onUpdate(newer)).finally(() => setBusy(false)); }}>{t("chat-bubbles.update")}</Button>
    </div>
  );
}

/** The chosen pack cannot be read on this device: say which and why (the code stays visible). */
function PackProblem({ hostId, value }: { hostId: string; value: BubbleRef }) {
  const { t } = useI18n();
  const { state, textOk } = usePackSkin(hostId, value.sha256, "right");
  if (state?.state === "error") return <p className="mt-2 text-xs text-warn" data-bubble-problem="">{t("chat-bubbles.packMissing", { id: value.id, code: state.code })}</p>;
  if (state?.state === "ready" && !textOk) return <p className="mt-2 text-xs text-subtle">{t("chat-bubbles.lowContrast")}</p>;
  return null;
}

/** A thumbnail tile: a radio in the picker; a plain button (`role` none) in the library grid. */
export function Tile({ selected, onPick, name, meta, children, radio = true, badge, ...data }: { selected: boolean; onPick(): void; name: string; meta: string; children: ReactNode; radio?: boolean; badge?: ReactNode } & { [attr: `data-${string}`]: string | undefined }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      {...(radio ? { role: "radio", "aria-checked": selected } : {})}
      onClick={onPick}
      {...data}
      className={`flex min-w-0 flex-col gap-1.5 rounded-lg border bg-background p-2 text-left transition-colors ${selected ? "border-accent ring-2 ring-accent/25" : "border-border hover:bg-surface-2/60"}`}
    >
      {children}
      <span className="min-w-0 px-0.5">
        <span className="flex items-center gap-1 text-ui font-medium text-foreground">
          <span className="truncate">{name}</span>
          {selected && radio && <Icon name="checked" size="xs" className="shrink-0 text-accent" label={t("chat-bubbles.selected")} />}
          {badge}
        </span>
        <span className="block truncate text-xs text-subtle">{meta}</span>
      </span>
    </button>
  );
}
