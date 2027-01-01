// A native page hidden because an app overlay is over it (nativeViewport.ts): say what covers it and offer to close it.
// Owner 2026-12-28: a blank card with 「关闭浮层后继续浏览」 and nothing visible on screen was unreadable.
import { useEffect, useState } from "react";
import { useI18n, type MessageKey } from "../../i18n";
import { closeNativeCover, type NativeCover, type NativeCoverKind } from "./nativeViewport";

const LINE: Record<NativeCoverKind, MessageKey> = {
  menu: "browser.native.cover.menu",
  popover: "browser.native.cover.popover",
  dialog: "browser.native.cover.dialog",
  notice: "browser.native.cover.notice",
  panel: "browser.native.cover.panel",
};

/** Over the frozen picture an ordinary menu the owner just opened needs no words; the line appears if it stays. */
const FRAMED_DELAY_MS = 2000;

export function NativeCoverNotice({ cover, framed }: { cover: NativeCover; framed: boolean }) {
  const { t } = useI18n();
  const [late, setLate] = useState(!framed);
  useEffect(() => {
    if (!framed) { setLate(true); return; }
    setLate(false);
    const timer = setTimeout(() => setLate(true), FRAMED_DELAY_MS);
    return () => clearTimeout(timer);
  }, [framed, cover.node]);
  if (!late) return null;
  const line = (
    <p role="status" className="flex items-center gap-2 text-xs text-foreground" data-browser-native-cover={cover.kind}>
      <span>{t(LINE[cover.kind])}</span>
      <button type="button" className="rounded-md px-2 py-0.5 font-medium text-accent hover:bg-hover" data-browser-native-cover-close=""
        onClick={() => closeNativeCover(cover)}>{t(cover.kind === "dialog" ? "browser.native.cover.toDialog" : "browser.native.cover.close")}</button>
    </p>
  );
  return framed
    ? <div className="absolute inset-x-0 bottom-4 flex justify-center"><div className="float px-3 py-1.5 shadow-e2">{line}</div></div>
    : line;
}
