// A 浏览器身份's round mark: its picture, icon or initial on its colour (the default identity until coloured: neutral).
// Drawn by the core BrowserIdentityMark (also used by 个人助理 → 浏览器身份); this adds the module's built-in names.
import type { BrowserIdentityView } from "../../../../shared/browserIdentity";
import { useI18n } from "../../i18n";
import { BrowserIdentityMark } from "../../components/BrowserIdentityMark";
import { identityDisplayInitial } from "./identityLabel";

export function IdentityBadge({ view, size = 18 }: { view: (Pick<BrowserIdentityView, "color" | "initial" | "name" | "look"> & { id?: string }) | undefined; size?: number }) {
  const { t } = useI18n();
  return <BrowserIdentityMark color={view?.color} look={view?.look} initial={view ? identityDisplayInitial(view, t) : "·"} size={size} />;
}
