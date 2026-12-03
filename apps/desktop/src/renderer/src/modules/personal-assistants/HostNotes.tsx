// What the former 个人助理 page said in its footer, now in 全部's header line: hosts that could not be read, connected
// hosts whose cutex has no assistants yet, and when the lists were read (a click reads them again).
import { useI18n } from "../../i18n";
import { refreshHost, usePa } from "../../lib/personalAssistantStore";
import { formatAbsolute } from "../../lib/time";
import type { PaHost } from "./paHooks";

export function HostNotes({ hosts }: { hosts: readonly PaHost[] }) {
  const { t } = useI18n();
  const byHost = usePa((s) => s.byHost);
  const supported = hosts.filter((h) => h.supported && h.online);
  const failed = supported.filter((h) => byHost[h.hostId]?.error);
  const off = hosts.filter((h) => h.online && !h.supported);
  const readAt = Math.min(...supported.map((h) => byHost[h.hostId]?.loadedAt ?? Infinity));
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5" data-pa-host-notes="">
      {failed.map((h) => (
        <span key={h.hostId} className="text-warn" data-tip={byHost[h.hostId]?.error ?? undefined}>· {t("personal-assistants.rail.hostFailed", { host: h.label })}</span>
      ))}
      {off.map((h) => (
        <span key={h.hostId}>· {t("personal-assistants.rail.offHost", { host: h.label })}</span>
      ))}
      {Number.isFinite(readAt) && (
        <button type="button" className="press rounded-sm hover:text-foreground" data-tip={t("personal-assistants.refresh")} onClick={() => supported.forEach((h) => void refreshHost(h.hostId))} data-pa-refresh="">
          · {t("personal-assistants.refreshed", { at: formatAbsolute(Math.floor(readAt / 1000)) })}
        </button>
      )}
    </span>
  );
}
