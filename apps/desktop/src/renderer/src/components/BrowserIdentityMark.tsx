// A 浏览器身份's round mark (owner 2026-12-02): its picture, its icon or its initial, on its colour (untinted: neutral).
// Theme variables only (lib/browserIdentityLook). The browser module's IdentityBadge and 个人助理 → 浏览器身份 both draw it.
import type { BrowserIdentityColor, BrowserIdentityLook } from "../../../shared/browserIdentity";
import { browserIdentityCss, browserIdentityIcon } from "../lib/browserIdentityLook";

export function BrowserIdentityMark({ color, look, initial, size = 18 }: { color: BrowserIdentityColor | null | undefined; look?: BrowserIdentityLook; initial: string; size?: number }) {
  const css = browserIdentityCss(color);
  const kind = look?.kind ?? "initial";
  const common = { "aria-hidden": true, "data-identity-badge": color ?? "none", "data-identity-look": kind } as const;
  if (look?.kind === "image") {
    return <img {...common} src={look.src} alt="" draggable={false} width={size} height={size}
      className="inline-block shrink-0 rounded-full object-cover ring-1 ring-border" style={{ width: size, height: size, ...(css ? { boxShadow: `0 0 0 1.5px ${css}` } : {}) }} />;
  }
  const Icon = look?.kind === "icon" ? browserIdentityIcon(look.icon) : null;
  return (
    <span {...common}
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold leading-none ${css ? "" : "bg-surface-2 text-muted"}`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.55), ...(css ? { background: `color-mix(in srgb, ${css} 22%, transparent)`, color: css } : {}) }}>
      {Icon ? <Icon size={Math.round(size * 0.62)} strokeWidth={2.2} /> : initial}
    </span>
  );
}
