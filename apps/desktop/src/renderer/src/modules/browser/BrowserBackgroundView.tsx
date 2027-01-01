import { useEffect, useRef, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { watchCarrierPreview } from "./carrierPreview";
import { useBrowserThumbnail } from "./thumbnails";
import { btn } from "../../components/Button";
import { BROWSER_NATIVE_THUMBNAIL_RENEW_MS, type BrowserNativeDesk, type BrowserNativeRequest } from "../../../../shared/browserNativeTabs";

/**
 * A background agent tab (main's offscreen carrier): its live thumbnail and the one control to bring
 * it to the front. The picture is display only (a bounded JPEG from main); input never goes through
 * it. A native tab keeps its page; the legacy carrier reopens in the webview.
 * While an agent holds the tab (PA dr-9212239), only the 显示到前台 button brings it to the front: a click on the picture
 * reloaded the page in front and the agent's next keystroke carried it back (a second reload), losing the page's state.
 */
export function BrowserBackgroundView(props: { hostId: string; tabKey: string; title: string; url?: string; handover: boolean; operating: boolean; agentName?: string;
  native?: boolean; guestId?: string; pageGeneration?: number; thumbnailDesk?: BrowserNativeDesk; requestNative?(request: BrowserNativeRequest): Promise<unknown>; onFront(): void }) {
  const { t } = useI18n();
  const root = useRef<HTMLDivElement>(null);
  const { hostId, tabKey, thumbnailDesk, requestNative, native, guestId, pageGeneration } = props;
  const carrier = !native && !!guestId && pageGeneration !== undefined;
  const thumbnail = useBrowserThumbnail(carrier ? null : hostId, tabKey);
  const [frame, setFrame] = useState<string>();
  const image = (carrier || native) && thumbnailDesk === undefined ? undefined : carrier ? frame : thumbnail;
  useEffect(() => {
    const node = root.current;
    const win = node?.ownerDocument.defaultView;
    if (thumbnailDesk === undefined || !requestNative || !node || !win?.IntersectionObserver) return;
    if (!native) {
      if (!guestId || pageGeneration === undefined) return;
      return watchCarrierPreview(node, { hostId, tabKey, guestId, pageGeneration, desk: thumbnailDesk }, requestNative, setFrame);
    }
    let inView = false, requested = false;
    const request = (visible: boolean) => {
      void requestNative({ op: "thumbnail", hostId, tabKey, desk: thumbnailDesk, visible }).catch(() => {});
      requested = visible;
    };
    const renew = () => {
      const visible = inView && node.ownerDocument.visibilityState === "visible";
      if (visible || requested) request(visible);
    };
    const observer = new win.IntersectionObserver(([entry]) => {
      inView = !!entry && entry.intersectionRect.width > 0 && entry.intersectionRect.height > 0;
      renew();
    });
    observer.observe(node);
    node.ownerDocument.addEventListener("visibilitychange", renew);
    const timer = win.setInterval(renew, BROWSER_NATIVE_THUMBNAIL_RENEW_MS);
    return () => {
      observer.disconnect();
      node.ownerDocument.removeEventListener("visibilitychange", renew);
      win.clearInterval(timer);
      if (requested) request(false);
    };
  }, [hostId, tabKey, thumbnailDesk, requestNative, native, guestId, pageGeneration]);
  const picture = image
    ? <img src={image} alt={t("browser.background.thumbnailAlt", { title: props.title })} className="h-full w-full object-contain object-top" draggable={false} />
    : <span className="flex h-full items-center justify-center text-xs text-subtle">{t("browser.background.noThumbnail")}</span>;
  const liveStatus = props.agentName
    ? t("browser.background.liveAgent", { name: props.agentName, url: props.url ?? props.title })
    : t("browser.background.live", { url: props.url ?? props.title });
  if (props.native && !image) return (
    <div ref={root} className="absolute inset-0 flex items-start bg-background" data-browser-background>
      <button type="button" data-browser-front className="flex min-w-0 items-center gap-2 px-3 py-2 text-xs"
        onClick={props.onFront} disabled={props.handover} aria-label={t("browser.background.front")} title={liveStatus}>
        <Icon name="show" className="shrink-0" /><span className="truncate">{liveStatus}</span>
      </button>
    </div>
  );
  return (
    <div ref={root} className="absolute inset-0 flex flex-col bg-background" data-browser-background>
      {props.agentName
        ? <div className="relative min-h-0 flex-1 overflow-hidden" data-browser-background-picture="">{picture}</div>
        : <button type="button" className="relative min-h-0 flex-1 overflow-hidden disabled:cursor-wait" disabled={props.handover} onClick={props.onFront}
            data-browser-background-picture="" title={t("browser.background.front")} aria-label={t("browser.background.front")}>
            {picture}
          </button>}
      <div className="flex shrink-0 items-center gap-2 border-t border-border px-3 py-2 text-xs">
        {(props.handover || props.operating) && <Icon name="loading" className="shrink-0 animate-spin text-subtle" />}
        <p role="status" className="min-w-0 flex-1 text-subtle">
          {props.native ? liveStatus : props.handover ? t("browser.background.handover") : props.agentName ? t("browser.background.statusAgent", { name: props.agentName }) : t("browser.background.status")}
        </p>
        <button type="button" data-browser-front disabled={props.handover} onClick={props.onFront}
          className={`${btn()} shrink-0`}>
          <Icon name="show" />{t("browser.background.front")}
        </button>
      </div>
    </div>
  );
}
