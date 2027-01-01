// 这些词是什么意思 (feature inventory 2026-12-18, D; owner: at the bottom of 开始使用 and on 帮助, never a first-launch
// popup): eleven words a newcomer meets, one sentence each. 在哪 points at the place with what already exists — an anchored
// tip or a panel guide (lib/guides) when its place is on screen, else the page that holds it (./conceptPlaces). A tip
// whose anchor is not on screen offers no 在哪 rather than a button that does nothing.
import { useState } from "react";
import { PERSONAL_ASSISTANTS_FEATURE } from "../../../../shared/personalAssistants";
import { useI18n } from "../../i18n";
import { activeAppDocument } from "../../lib/appWindowSet";
import { useApp } from "../../store";
import { CONCEPTS, goToConcept, whereAvailable } from "./conceptPlaces";

/** The list itself: term, one sentence, 在哪. */
export function ConceptList() {
  const { t } = useI18n();
  const assistants = useApp((s) => s.features.has(PERSONAL_ASSISTANTS_FEATURE));
  // Read once per mount (the list mounts when shown): which anchored tips have their place on screen.
  const [doc] = useState(() => (typeof document === "undefined" ? null : activeAppDocument()));
  return (
    <dl className="m-0 grid grid-cols-[auto_1fr_auto] items-baseline gap-x-3 gap-y-1.5 text-meta" data-concepts="">
      {CONCEPTS.filter((c) => c.id !== "assistant" || assistants).map((c) => (
        <div key={c.id} className="contents" data-concept={c.id}>
          <dt className="font-medium text-foreground">{t(c.term)}</dt>
          <dd className="m-0 text-muted">{t(c.text)}</dd>
          <dd className="m-0">
            {whereAvailable(c.where, doc) && (
              <button type="button" data-concept-where={c.id} onClick={() => goToConcept(c.where)} className="rounded-ctl text-accent hover:underline focus-visible:outline-2 focus-visible:outline-accent">
                {t("start.concepts.where")}
              </button>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** At the bottom of the 开始使用 card: folded, opened by the owner. */
export function ConceptsFold() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <details className="mt-2 border-t border-border pt-2" data-concepts-fold="" onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary className="cursor-pointer rounded-ctl text-meta text-accent focus-visible:outline-2 focus-visible:outline-accent">{t("start.concepts.title")}</summary>
      {open && <div className="mt-2"><ConceptList /></div>}
    </details>
  );
}
