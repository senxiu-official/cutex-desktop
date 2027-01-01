// 置顶 (owner 2026-12-06): the owner's pinned services above everything, as compact cards with no outline (a surface tint,
// a hover tint): mark + name (the tile's title and badge where the service has a tile); state · project; 打开. 2 per row
// narrow, 3–4 wide; more than two rows fold behind 展开. Hidden when nothing is pinned (it appears as a drop target while
// a row is dragged). Filters never hide a pinned card. A gone service (unregistered or archived) stays as 已不存在 with
// 取消置顶. Reorder by drag; ⋯ has 取消置顶.
import { useRef, useState, type DragEvent } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../../i18n";
import { openMenuFrom } from "../../../lib/contextMenu";
import { DROP_TINT, dropTint } from "../../../lib/dropTint";
import { ProjectBadge } from "../../../components/ProjectBadge";
import { projectIcon } from "../../../lib/projectIcons";
import { useProjectIcons } from "../../../lib/projectIconSync";
import type { ServicePin } from "../../../lib/servicePinList";
import { isWorker } from "../../../lib/serviceWorker";
import { bucketOf } from "../overview";
import { PIN_DRAG, type OverviewApi, type Row } from "./api";
import { HostChip, StateWord, KindTag, StatusMark } from "./parts";
import { useServiceTile } from "./useServiceTile";
import { ReasonButton } from "../../../components/ReasonButton";
import { serviceBlock } from "./reasons";

type Hint = string | null;

function PinCard({ pin, row, ov, hint, setHint, moving, drop }: { pin: ServicePin; row: Row | undefined; ov: OverviewApi; hint: Hint; setHint(h: Hint): void; moving: { current: string | null }; drop(e: DragEvent, target: string, after: boolean): void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const gone = !row || !!row.item.archived;
  const s = row?.item;
  const tile = useServiceTile(row?.hostId ?? "", s, !!row && ov.tileEnabled(row), ref);
  const project = row ? ov.projectOf(row) : null;
  const icons = useProjectIcons();
  const host = row && ov.marks ? ov.hostLook(row.hostId) : undefined;
  const asleep = !!s && bucketOf(s) === "idle";
  const name = tile?.title || s?.displayName || s?.slug || pin.name || pin.key;
  const badge = tile?.badge || (row ? ov.badgeOf(row) : null);
  return (
    <div ref={ref} data-service-pin={pin.key} data-gone={gone || undefined} data-asleep={asleep || undefined} draggable
      onDragStart={(e) => { moving.current = pin.key; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData(PIN_DRAG, pin.key); }}
      onDragEnd={() => { moving.current = null; setHint(null); }}
      onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); setHint(`${pin.key}:${e.clientX > r.left + r.width / 2 ? "after" : "before"}`); }}
      onDrop={(e) => { e.stopPropagation(); drop(e, pin.key, hint === `${pin.key}:after`); }}
      onContextMenu={(e) => { if (!row || gone) return; e.preventDefault(); openMenuFrom(e.currentTarget, ov.menu(row)); }}
      className={`group relative flex min-w-0 flex-col gap-0.5 rounded-md border-x-2 border-transparent bg-surface-2/50 px-2.5 py-1.5 hover:bg-surface-2 ${hint?.startsWith(`${pin.key}:`) ? (hint.endsWith("after") ? "border-r-accent" : "border-l-accent") : ""}`}>
      <span className="flex min-w-0 items-center gap-1.5 pr-5">
        {s ? <StatusMark s={s} dim={asleep || gone} /> : <span className="inline-flex size-4 shrink-0 items-center justify-center text-subtle"><Icon name="unpin" size="md" /></span>}
        <span data-service-pin-title="" className={`min-w-0 truncate text-sm font-medium ${gone || asleep ? "text-muted" : ""}`} title={name}>{name}</span>
        {host && <HostChip host={host} />}
        {s && <KindTag s={s} />}{badge && <span className="max-w-24 shrink-0 truncate rounded bg-accent/10 px-1 text-caption text-accent" title={badge}>{badge}</span>}
      </span>
      <span className="flex min-w-0 items-center gap-1.5 text-caption text-subtle">
        {gone ? <span data-service-pin-gone="" title={t("services.ov.pinned.gone.hint")}>{t("services.ov.pinned.gone")}</span> : <StateWord s={s!} className="text-caption" />}
        {project && <><span aria-hidden>·</span><span className="inline-flex min-w-0 items-center gap-1"><span className="inline-flex shrink-0"><ProjectBadge icon={projectIcon(icons, project.hostId, project.id)} badge={project.badge || project.name.slice(0, 1)} color={project.color} size="sm" fit /></span><span className="truncate">{project.name}</span></span></>}
        <span className="ml-auto shrink-0">
          {gone
            ? <button type="button" data-service-unpin="" onClick={() => ov.unpin(pin.key)} className="rounded px-1.5 py-0.5 text-xs text-muted hover:bg-surface hover:text-foreground">{t("services.ov.unpin")}</button>
            : isWorker(s!)
              ? <button type="button" onClick={() => ov.toggleLogs(row!)} className="rounded px-1.5 py-0.5 text-xs text-accent hover:bg-surface">{t("services.logs")}</button>
              : <ReasonButton data-service-pin-open="" reason={serviceBlock(t, ov.stale(row!))} onClick={() => ov.open(row!)} className="rounded px-1.5 py-0.5 text-xs text-accent hover:bg-surface aria-disabled:cursor-default aria-disabled:text-subtle aria-disabled:hover:bg-transparent">{t("services.open")}</ReasonButton>}
        </span>
      </span>
      {!gone && <button type="button" aria-label={t("services.more")} onClick={(e) => openMenuFrom(e.currentTarget, ov.menu(row!))}
        className="absolute top-1 right-1 rounded p-0.5 text-subtle opacity-0 group-hover:opacity-100 focus-visible:opacity-100 group-focus-within:opacity-100 hover:bg-surface hover:text-foreground"><Icon name="more" size="xs" /></button>}
    </div>
  );
}

export function PinnedStrip({ rows, ov, dragging }: { rows: ReadonlyMap<string, Row>; ov: OverviewApi; dragging: string | null }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [hint, setHint] = useState<Hint>(null);
  const moving = useRef<string | null>(null);
  if (!ov.pins.length && !dragging) return null;
  const tinted = hint === "area" || (!!dragging && !ov.pins.length);
  const cap = ov.pinColumns * 2;
  const shown = open ? ov.pins : ov.pins.slice(0, cap);
  const drop = (e: DragEvent, target: string | null, after: boolean) => {
    e.preventDefault();
    setHint(null);
    const pinKey = moving.current ?? e.dataTransfer.getData(PIN_DRAG);
    moving.current = null;
    if (!pinKey) return;
    if (ov.pinned.has(pinKey)) { if (target) ov.movePin(pinKey, target, after); return; }
    const row = rows.get(pinKey);
    if (row) ov.pin(row, target ? { key: target, after } : undefined);
  };
  return (
    <section data-service-pins={ov.pins.length} aria-label={t("services.ov.pinned")}
      onDragOver={(e) => { if (moving.current || e.dataTransfer.types.includes(PIN_DRAG)) { e.preventDefault(); setHint(hint ?? "area"); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHint(null); }}
      onDrop={(e) => drop(e, null, false)}
      style={tinted ? dropTint("var(--accent)", 5) : undefined}
      className={`rounded-lg transition-colors ${tinted ? `${DROP_TINT}` : ""}`}>
      <h2 className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted"><Icon name="pin" size="xs" />{t("services.ov.pinned")}{!ov.pins.length && <span className="font-normal text-subtle">{t("services.ov.pinned.drop")}</span>}</h2>
      {ov.pins.length > 0 && (
        <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${ov.pinColumns}, minmax(0, 1fr))` }}>
          {shown.map((pin) => <PinCard key={pin.key} pin={pin} row={rows.get(pin.key)} ov={ov} hint={hint} setHint={setHint} moving={moving} drop={drop} />)}
        </div>
      )}
      {ov.pins.length > cap && <button type="button" data-service-pins-more="" onClick={() => setOpen(!open)} className="mt-1 text-xs text-muted hover:text-foreground">{open ? t("services.ov.pinned.less") : t("services.ov.pinned.more", { n: ov.pins.length - cap })}</button>}
    </section>
  );
}
