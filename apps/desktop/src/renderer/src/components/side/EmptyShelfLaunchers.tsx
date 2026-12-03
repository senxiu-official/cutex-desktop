import { useI18n } from "../../i18n";
import { shelfLauncherSections } from "../../lib/emptyShelfLaunchers";
import { preloadPage } from "../../lib/lazyPage";
import { SHELF_ACTION_PREFIX, useShelfActions } from "../../lib/shelfActions";
import { useSideRegistry } from "../../lib/sideComponents";
import { launch, launchable } from "../../lib/sideMenus";
import "./emptyShelf.css";

/** A Shelf's own launch target is retained even when another workspace takes focus. The modules' Shelf actions
 *  (lib/shelfActions: WhatsApp's owner tab) are launchers too; a page limited to some kinds offers only those.
 *  No 状态 section (owner 2026-12-03: 「真的还有这样做的必要吗？」): the conversation's status panels (闹钟, 后台终端,
 *  委托, 目标, 作业, 计划, Maidling) open from their chips over the input when there is something, and from the Shelf's
 *  ＋ menu / the header's Shelf button otherwise; together they are the one 智能体视图 tile under 工具
 *  (modules/conversation/agentViewItem). Their modules' pages stay under 页面. */
export function EmptyShelfLaunchers({ pageId, kinds }: { pageId: string | null; kinds?: readonly string[] }) {
  const { t } = useI18n();
  const registry = useSideRegistry();
  useShelfActions((s) => s.actions);
  const sections = shelfLauncherSections(launchable(true, { status: false }).filter((item) => !kinds || kinds.includes(item.kind)));
  if (!sections.length) return <p className="text-xs text-subtle">{t("side.launcher.none")}</p>;
  return <div className="empty-shelf-launchers" data-empty-shelf-launchers>
    {sections.map(({ section, entries }) => <section key={section} aria-label={t(`side.launcher.${section}`)}>
      <h4>{t(`side.launcher.${section}`)}</h4>
      <div className="empty-shelf-grid">
        {entries.map(({ kind, label, Icon, params }) => <button type="button" key={kind}
          onPointerEnter={() => void preloadPage(registry.get(kind)?.item.Body)}
          onFocus={() => void preloadPage(registry.get(kind)?.item.Body)}
          data-shelf-action={kind.startsWith(SHELF_ACTION_PREFIX) ? kind.slice(SHELF_ACTION_PREFIX.length) : undefined}
          className="empty-shelf-tile" onClick={() => launch(kind, params, pageId)}>
          <Icon size={22} aria-hidden="true" /><span>{label}</span>
        </button>)}
      </div>
    </section>)}
  </div>;
}
