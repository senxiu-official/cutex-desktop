// The v1.35 project slots (docs/desktop-modules.md §32, owner 2026-12-03): a module's `project.page` body and its
// `project.overviewCard` cards on 概览. Each item renders in its own ItemBoundary (a crash shows one line, the rest of
// the page stays) and gets only the public summary (addonSummary.ts) — no host calls, no store.
import { useI18n } from "../../../i18n";
import { OverviewCard, OverviewHeading } from "../../../components/OverviewSection";
import type { ProjectPageEntry } from "../../../lib/projectPages";
import { useProjectOverviewCards, type OverviewCardPlace, type ProjectOverviewCardEntry } from "../../../lib/projectAddonsView";
import { ItemBoundary } from "../../Outlet";
import type { ProjectSlotProps } from "../../slots";

/** A `project.page` item's page. */
export function AddonPageBody({ entry, props }: { entry: ProjectPageEntry; props: ProjectSlotProps }) {
  const Body = entry.item.Body;
  return (
    <div data-project-addon-page={entry.item.page}>
      <ItemBoundary moduleId={entry.moduleId} resetKey={`${props.hostId}|${props.projectId}`}>
        <Body {...props} />
      </ItemBoundary>
    </div>
  );
}

/** One card: the title (and its link) over the card, as the core sections; the module draws only the inside. */
function AddonCard({ entry, props }: { entry: ProjectOverviewCardEntry; props: ProjectSlotProps }) {
  const { t } = useI18n();
  const { Body, link } = entry.item;
  // v1.37 (§34): a card may say it has nothing for this project; then neither its title nor its card shows.
  const shown = entry.item.useShown?.(props) ?? true;
  if (!shown) return null;
  return (
    <section data-overview-block="addon" data-overview-addon={entry.item.id}>
      <OverviewHeading title={t(entry.item.titleKey)} link={link ? t(link.titleKey ?? "projects.overview.addonOpen") : undefined} onLink={link ? () => props.openPage(link.page) : undefined} />
      <OverviewCard>
        <div className="px-2 py-1.5">
          <ItemBoundary moduleId={entry.moduleId} resetKey={`${props.hostId}|${props.projectId}`}>
            <Body {...props} />
          </ItemBoundary>
        </div>
      </OverviewCard>
    </section>
  );
}

/** The modules' 概览 cards for this project's host in `place` (lib/projectAddonsView), in order; nothing when there are none. */
export function AddonOverviewCards({ props, place = "rest" }: { props: ProjectSlotProps; place?: OverviewCardPlace }) {
  const cards = useProjectOverviewCards(props.hostId, place);
  return (
    <>
      {cards.map((entry) => (
        <AddonCard key={entry.item.id} entry={entry} props={props} />
      ))}
    </>
  );
}
