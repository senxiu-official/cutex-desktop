import { useI18n } from "../../i18n";
import { useSlot } from "../../modules/react";
import { useApp } from "../../store";
import { TextLink } from "./Form";

// The profile list keeps the requested section until an account is chosen.
const destinations = {
  account: { page: "profiles", anchor: "proxy", label: "proxy.profile.title" },
  host: { page: "proxy", anchor: "hostProxy", label: "proxy.profile.openHost" },
  desktop: { page: "proxy", anchor: "updateProxy", label: "proxy.update.title" },
  browser: { page: "browser", anchor: "browser-egress", label: "proxy.routes.browser" },
} as const;

type Destination = keyof typeof destinations;

export function ProxyLink({ to }: { to: Destination }) {
  const { t } = useI18n();
  const { page, anchor, label } = destinations[to];
  const available = useSlot("settings.page").some(e => e.item.page === page && e.mode === "show");
  if (!available) return null;
  return <TextLink onClick={() => useApp.getState().openSettings(page, { anchor })}>{t(label)}</TextLink>;
}

export function ProxyLinks({ from }: { from: Destination }) {
  return <div className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1">
    {(["account", "host", "desktop", "browser"] as const).filter(to => to !== from).map(to => <ProxyLink key={to} to={to} />)}
  </div>;
}
