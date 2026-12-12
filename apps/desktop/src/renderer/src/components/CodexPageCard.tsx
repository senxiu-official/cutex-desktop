// A Codex page (ChatGPT Space page) named in an agent reply (lib/codexPagesMarkdown): a title card. Only the title and
// the source show — never the page's summary or body — and nothing is fetched to draw it. A click opens the page on
// the ChatGPT Shelf page; ⋯ / right-click offers the built-in browser and 复制链接 (lib/codexPageOpen).
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";
import { codexPageAddress, openCodexPage } from "../lib/codexPageOpen";
import { useCodexPageTitle } from "../lib/codexPagesMarkdown";
import { contextMenu, openMenuFrom, type MenuEntry } from "../lib/contextMenu";
import { copyText } from "../lib/menus";

export function CodexPageCard({ pageId }: { pageId: string }) {
  const { t } = useI18n();
  const title = useCodexPageTitle(pageId);
  const url = codexPageAddress(pageId);
  // Not an address the ChatGPT site admits: the marker stays as written.
  if (!url) return <p>{`::page-preview{page_id="${pageId}"}`}</p>;
  const menu = (): MenuEntry[] => [
    { label: t("codexPage.openChatgpt"), onSelect: () => void openCodexPage(pageId, "chatgpt") },
    { label: t("codexPage.openBrowser"), onSelect: () => void openCodexPage(pageId, "browser") },
    "separator",
    { label: t("menu.copyLink"), onSelect: () => copyText(url) },
  ];
  return (
    <div
      data-codex-page={pageId}
      className="my-2 flex w-full max-w-[26rem] items-stretch overflow-hidden rounded-lg border border-border bg-surface text-sm leading-snug"
      onContextMenu={contextMenu(menu)}
    >
      <button
        type="button"
        data-codex-page-open=""
        title={t("codexPage.openHint")}
        className="flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2 text-left hover:bg-hover focus-visible:bg-hover focus-visible:outline-none"
        onClick={() => void openCodexPage(pageId, "chatgpt")}
      >
        <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-md border border-border bg-background text-foreground">
          <Icon name="chatgpt" size="sm" />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium text-foreground" data-codex-page-title="">{title ?? t("codexPage.untitled")}</span>
          <span className="truncate text-xs text-subtle" data-codex-page-source="">{title ? t("codexPage.source") : pageId}</span>
        </span>
      </button>
      <button
        type="button"
        aria-label={t("codexPage.more")}
        title={t("codexPage.more")}
        className="flex w-8 shrink-0 items-center justify-center border-l border-border text-subtle hover:bg-hover hover:text-foreground focus-visible:bg-hover focus-visible:outline-none"
        onClick={(e) => openMenuFrom(e.currentTarget, menu())}
      >
        <Icon name="more" size="sm" />
      </button>
    </div>
  );
}
