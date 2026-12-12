// cutex's own mark for small chips that name cutex as the source (owner 2026-12-04: 「右上那个cutex为啥不用cutex
// 图标？」 — the approval cards' source chip showed a generic chip icon). The logo's silhouette in the text colour: the
// default 应用图标 style's picture (the two butterflies, lib/appIconLooks) as a CSS mask over `currentColor`, so it
// reads as one line icon next to the chip's text in light and dark. Always the default style (the brand mark),
// whichever style the owner picked for the window icon.
import { appIconLook } from "../lib/appIconLooks";
import { DEFAULT_APP_ICON } from "../../../shared/appIcons";

export function CutexMark({ size = 12, className = "" }: { size?: number; className?: string }) {
  // The hand-made small pictures (thicker lines) at chip sizes; 48 for anything larger or a dense screen.
  const url = appIconLook(DEFAULT_APP_ICON).url(size <= 12 ? 24 : 48);
  const mask = `url("${url}") center / contain no-repeat`;
  return <span aria-hidden data-cutex-mark="" className={`inline-block shrink-0 bg-current ${className}`} style={{ width: size, height: size, mask, WebkitMask: mask }} />;
}
