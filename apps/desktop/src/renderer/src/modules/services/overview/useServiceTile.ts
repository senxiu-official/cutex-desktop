// A pinned card's tile (title / badge; perf audit 2026-11-24 #4, moved here from the retired card view): a static tile
// comes with the list; other tiles are asked for once the card nears the viewport, a few at a time per host
// (../serviceTiles).
import { useEffect, useMemo, useState, type RefObject } from "react";
import type { ServiceView } from "../../../../../shared/ipc";
import { readServiceTile } from "../../../../../shared/home";
import { apiFor } from "../../../bridge";
import { intersectionObserverFor } from "../../../lib/ownerWindow";
import { listedTile, queuedTileRead } from "../serviceTiles";

export function useServiceTile(hostId: string, item: ServiceView | undefined, enabled: boolean, ref: RefObject<HTMLElement | null>) {
  const [fetched, setFetched] = useState<ReturnType<typeof readServiceTile>>(null);
  const raw = item as (ServiceView & { tile?: unknown; tilePath?: unknown }) | undefined;
  const listed = useMemo(() => (item ? listedTile(item) : undefined), [raw?.tile, raw?.tilePath, item?.runtime]); // eslint-disable-line react-hooks/exhaustive-deps
  const on = !!item && enabled && !item.archived;
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (near || listed || !on) return;
    const el = ref.current;
    const observer = intersectionObserverFor(el, (entries) => { if (entries.some((entry) => entry.isIntersecting)) setNear(true); }, { rootMargin: "200px" });
    if (!el || !observer) { setNear(true); return; }
    observer.observe(el);
    return () => observer.disconnect();
  }, [near, listed, on, ref]);
  const slug = item?.slug;
  useEffect(() => {
    let active = true;
    if (!on || listed || !near || !slug) return;
    void queuedTileRead(hostId, () => active, () => apiFor(hostId).serviceTile(slug))
      .then((answer) => { if (active && answer !== undefined) setFetched(readServiceTile(answer?.tile)); }).catch(() => {});
    return () => { active = false; };
  }, [hostId, slug, on, listed, near]);
  return on ? (listed ? listed.tile : fetched) : null;
}
