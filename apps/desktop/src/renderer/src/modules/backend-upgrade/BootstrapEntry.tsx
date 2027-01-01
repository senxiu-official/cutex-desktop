// 签名引导安装器 (Everflow U4 fallback): an older public host (no host-upgrade-v1) or a hand-deployed install gets the
// platform's signed bootstrap launcher instead of a fake one-click (chief-rush everflow/signed-bootstrap,
// docs/everflow-bootstrap.md). The download opens in the owner's browser (main's http(s)-only openExternal); the
// launcher runs on the host itself, verifies the release manifest, and takes no arguments.
// On an older managed host it is the secondary way (review P2-6): folded under the 更新 card unless that update cannot
// be used or the last one failed. 0.3.1 launchers carry the minisign signature only (no Windows code signing, owner
// decision): the page says to check the `.minisig` and how SmartScreen lets a first run through, as the release notes do.
import { useState } from "react";
import { api } from "../../bridge";
import { LOCAL_HOST_ID } from "../../../../shared/hosts";
import { BOOTSTRAP_ASSETS, BOOTSTRAP_RELEASE, bootstrapArch, bootstrapLinks, bootstrapPlatform, type BootstrapPlatform } from "../../../../shared/hostUpgrade";
import { Button, Section } from "../../components/settings/Form";
import { useI18n } from "../../i18n";
import { settingsAnchorId } from "../../lib/settingsNav";
import { useHostData } from "../../lib/useHostScope";
import { CommandLine } from "./RunView";

export const BOOTSTRAP_ANCHOR = "bootstrap";

function verifyCommand(name: string): string {
  return `minisign -V -p cutex-release.pub -m ${name}`;
}

function PlatformRow({ platform, remote }: { platform: BootstrapPlatform; remote: boolean }) {
  const { t } = useI18n();
  const links = bootstrapLinks(platform, BOOTSTRAP_RELEASE);
  const name = t(platform === "windows" ? "backend-upgrade.host.platform.windows" : "backend-upgrade.host.platform.linux");
  const file = BOOTSTRAP_ASSETS[platform];
  return (
    <div className="space-y-1.5 border-t border-border/60 pt-2.5 first:border-t-0 first:pt-0" data-bootstrap-platform={platform}>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => void api.openExternal(links.asset ?? links.page)} data-bootstrap-download={platform}>
          {t(links.asset ? "backend-upgrade.host.bootstrap.download" : "backend-upgrade.host.bootstrap.openPage", { platform: name })}
        </Button>
        {links.signature && (
          <button type="button" className="text-xs text-accent hover:underline" onClick={() => void api.openExternal(links.signature!)} data-bootstrap-signature={platform}>
            {t("backend-upgrade.host.bootstrap.signature")}
          </button>
        )}
        <code className="font-mono text-caption text-subtle select-text">{links.name}</code>
      </div>
      {!links.asset && <p className="text-caption text-subtle">{t("backend-upgrade.host.bootstrap.pendingRelease", { name: links.name })}</p>}
      {platform === "windows" ? (
        <>
          <p className="text-caption text-subtle">{t("backend-upgrade.host.bootstrap.windowsVerify")}</p>
          <CommandLine text={verifyCommand(file)} />
          <p className="text-caption text-subtle" data-bootstrap-smartscreen="">{t("backend-upgrade.host.bootstrap.smartScreen")}</p>
        </>
      ) : (
        <>
          <p className="text-caption text-subtle">{t(remote && links.asset ? "backend-upgrade.host.bootstrap.linuxOnHost" : "backend-upgrade.host.bootstrap.linuxVerify")}</p>
          <CommandLine
            text={
              remote && links.asset
                ? `curl -fLO ${links.asset} && curl -fLO ${links.signature} && ${verifyCommand(file)} && chmod +x ${file} && ./${file}`
                : `${verifyCommand(file)} && chmod +x ${file} && ./${file}`
            }
          />
        </>
      )}
    </div>
  );
}

/**
 * `kind`: old = a managed install without host-upgrade-v1 (secondary: folded unless `open`); unmanaged = a
 * hand-deployed one (the only way there, always open).
 */
export function BootstrapEntry({ hostId, kind, open = kind === "unmanaged" }: { hostId: string; kind: "old" | "unmanaged"; open?: boolean }) {
  const { t } = useI18n();
  const [shown, setShown] = useState(false);
  const daemon = useHostData(hostId)?.daemon;
  const connected = daemon?.kind === "connected" ? daemon : null;
  const raw = connected?.platform ?? null;
  const arch = bootstrapArch(connected?.arch);
  const platform = bootstrapPlatform(raw);
  // Unknown platform / arch (older host): both launchers, labelled x64, with a line to pick the host's. A known
  // platform or arch without a launcher (macOS, arm64): no download is recommended, only the note.
  const unsupported = (!!raw && !platform) || arch === "other";
  const platforms: BootstrapPlatform[] = unsupported ? [] : platform ? [platform] : ["windows", "linux"];
  // The download lands on this computer; a host elsewhere needs the file copied there (or fetched on it: Linux line).
  const remote = hostId !== LOCAL_HOST_ID;
  const expanded = shown || open;
  return (
    <Section id={settingsAnchorId(BOOTSTRAP_ANCHOR)} title={t("backend-upgrade.host.bootstrap.title")}>
      <div className="space-y-2.5 py-2.5" data-bootstrap-entry={kind} data-bootstrap-unsupported={unsupported ? "" : undefined} data-bootstrap-open={expanded ? "" : undefined}>
        <p className="text-sm">{t(kind === "old" ? "backend-upgrade.host.bootstrap.old" : "backend-upgrade.host.bootstrap.unmanaged")}</p>
        {!expanded ? (
          <button type="button" className="text-xs text-accent hover:underline" aria-expanded={false} onClick={() => setShown(true)} data-bootstrap-show="">
            {t("backend-upgrade.host.bootstrap.show")}
          </button>
        ) : (
          <>
            <p className="text-xs text-subtle">{t("backend-upgrade.host.bootstrap.run")}</p>
            {remote && <p className="text-xs text-subtle" data-bootstrap-remote="">{t("backend-upgrade.host.bootstrap.remote")}</p>}
            {unsupported && <p className="text-xs text-warn-text">{t("backend-upgrade.host.bootstrap.noPlatform")}</p>}
            {!unsupported && !platform && <p className="text-xs text-subtle" data-bootstrap-pick="">{t("backend-upgrade.host.bootstrap.pickPlatform")}</p>}
            {platforms.map((p) => (
              <PlatformRow key={p} platform={p} remote={remote} />
            ))}
          </>
        )}
      </div>
    </Section>
  );
}
