import { useI18n } from "../../i18n";
import { shelfLauncherSections } from "../../lib/emptyShelfLaunchers";
import { preloadPage } from "../../lib/lazyPage";
import { SHELF_ACTION_PREFIX, useShelfActions } from "../../lib/shelfActions";
import { useSideRegistry } from "../../lib/sideComponents";
import { launch, launchable } from "../../lib/sideMenus";
import { useUiPrefs } from "../../lib/prefs";
import { isTileHidden, setTileHidden, showTiles } from "../../lib/shelfTiles";
import { contextMenu, openMenuFrom } from "../../lib/contextMenu";
import { InfoTip } from "../settings/Form";
import "./emptyShelf.css";

/** A Shelf's own launch target is retained even when another workspace takes focus. The modules' Shelf actions
 *  (lib/shelfActions: WhatsApp's owner tab) are launchers too; a page limited to some kinds offers only those.
 *  No 状态 section (owner 2026-12-03: 「真的还有这样做的必要吗？」): the conversation's status panels (闹钟, 后台终端,
 *  委托, 目标, 作业, 计划, Maidling) open from their chips over the input when there is something, and from the Shelf's
 *  ＋ menu / the header's Shelf button otherwise; together they are the one 智能体动态 tile under 工具
 *  (modules/conversation/agentViewItem). Their modules' pages stay under 页面.
 *  Trimmed (owner 2026-12-04): some tiles start hidden and any can be hidden (right-click); 「已隐藏 N 个 · 管理」
 *  brings them back (lib/shelfTiles). Hidden ones stay in the ＋ menu, Ctrl+T and ⌘K. */
export function EmptyShelfLaunchers({ pageId, kinds }: { pageId: string | null; kinds?: readonly string[] }) {
  const { t } = useI18n();
  const registry = useSideRegistry();
  const choices = useUiPrefs().shelfTilesHidden;
  useShelfActions((s) => s.actions);
  const all = launchable(true, { status: false }).filter((item) => !kinds || kinds.includes(item.kind));
  const hidden = all.filter((item) => item.group !== "status" && isTileHidden(item.kind, choices));
  const sections = shelfLauncherSections(all.filter((item) => !isTileHidden(item.kind, choices)));
  const manage = (el: HTMLElement) =>
    openMenuFrom(el, [
      ...hidden.map((item) => ({ label: item.label, icon: item.icon, hint: t("side.launcher.show"), onSelect: () => setTileHidden(item.kind, false) })),
      hidden.length > 1 && "separator",
      hidden.length > 1 && { label: t("side.launcher.showAll"), onSelect: () => showTiles(hidden.map((item) => item.kind)) },
    ]);
  if (!sections.length && !hidden.length) return <p className="text-xs text-subtle">{t("side.launcher.none")}</p>;
  return <div className="empty-shelf-launchers" data-empty-shelf-launchers>
    {sections.map(({ section, entries }) => <section key={section} aria-label={t(`side.launcher.${section}`)}>
      <h4>{t(`side.launcher.${section}`)}</h4>
      <div className="empty-shelf-grid">
        {entries.map(({ kind, label, Icon, params }) => <button type="button" key={kind}
          onPointerEnter={() => void preloadPage(registry.get(kind)?.item.Body)}
          onFocus={() => void preloadPage(registry.get(kind)?.item.Body)}
          data-shelf-action={kind.startsWith(SHELF_ACTION_PREFIX) ? kind.slice(SHELF_ACTION_PREFIX.length) : undefined}
          data-shelf-tile={kind}
          onContextMenu={contextMenu(() => [{ label: t("side.launcher.hide"), onSelect: () => setTileHidden(kind, true) }])}
          className="empty-shelf-tile" onClick={() => launch(kind, params, pageId)}>
          <Icon size={22} aria-hidden="true" /><span>{label}</span>
        </button>)}
      </div>
    </section>)}
    {hidden.length > 0 && <div className="empty-shelf-hidden" data-shelf-hidden={hidden.length}>
      <button type="button" onClick={(e) => manage(e.currentTarget)}>{t("side.launcher.hidden", { n: hidden.length })}</button>
      <InfoTip>{t("side.launcher.hiddenHint")}</InfoTip>
    </div>}
  </div>;
}
