// The example's card and page. They use only their props (the public ProjectSlotProps) and their own strings — what a
// third-party module built on @cutex-desktop/module-api has too.
import { useI18n } from "../../i18n";
import type { ProjectSlotProps } from "../slots";
import { k } from "./messages";
import { EXAMPLE_PAGE, OVERVIEW_PAGE } from "./ids";

/** 概览's card: the member line, the Director, and a link to the example page. */
export function ExampleCard(p: ProjectSlotProps) {
  const { t } = useI18n();
  return (
    <div className="flex min-w-0 flex-col gap-1 text-sm" data-project-addon-example="card">
      <span>{t(k("project-addon-example.members"), { n: p.memberCount, online: p.online })}</span>
      <span className="text-xs text-subtle">{p.directorName ? t(k("project-addon-example.director"), { name: p.directorName }) : t(k("project-addon-example.noDirector"))}</span>
      <button onClick={() => p.openPage(EXAMPLE_PAGE)} className="press self-start rounded-sm text-xs text-accent hover:underline" data-project-addon-example-open="">
        {t(k("project-addon-example.openPage"))}
      </button>
    </div>
  );
}

/** The example page: every field of the summary, as the module sees it. */
export function ExamplePage(p: ProjectSlotProps) {
  const { t } = useI18n();
  const rows: [string, string][] = [
    [t(k("project-addon-example.field.name")), p.name],
    [t(k("project-addon-example.field.badge")), p.badge],
    [t(k("project-addon-example.field.color")), p.color],
    [t(k("project-addon-example.field.members")), t(k("project-addon-example.members"), { n: p.memberCount, online: p.online })],
    [t(k("project-addon-example.field.director")), p.directorName ?? t(k("project-addon-example.noDirector"))],
    [t(k("project-addon-example.field.host")), p.hostId],
    [t(k("project-addon-example.field.layout")), t(k(p.narrow ? "project-addon-example.layout.narrow" : "project-addon-example.layout.wide"))],
  ];
  return (
    <div className="flex max-w-xl flex-col gap-3" data-project-addon-example="page">
      <div>
        <h3 className="text-sm font-semibold">{t(k("project-addon-example.pageTitle"))}</h3>
        <p className="text-xs text-subtle">{t(k("project-addon-example.pageHint"))}</p>
      </div>
      <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1.5 rounded-xl border border-border bg-surface px-3 py-2 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-subtle">{label}</dt>
            <dd className="min-w-0 truncate">{value}</dd>
          </div>
        ))}
      </dl>
      <button onClick={() => p.openPage(OVERVIEW_PAGE)} className="press self-start rounded-sm text-xs text-accent hover:underline">
        {t(k("project-addon-example.backToOverview"))}
      </button>
    </div>
  );
}
