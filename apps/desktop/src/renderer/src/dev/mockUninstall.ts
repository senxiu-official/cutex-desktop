// Mock 卸载 cutex (docs/deploy/UNINSTALL.md): canned preview and execute — never removes or launches anything.
//   ?uninstall=1                 open the dialog at start (as Windows 「设置 → 应用 → 卸载」 does)
//   ?uninstallBackend=none       no local backend the desktop may remove (backendUnavailable, 只卸载桌面)
//   ?uninstallIssue=<code>       one blocking issue with that code (backend area unless the code is desktop-only)
//   ?uninstallResult=<status|code> execute answers blocked/failed with that code (installationChanged, an unknown code…)
//   ?uninstallBackendReceipt=1  a failed execute also carries backendReceiptPath (backend scheduled, desktop cleaner did not start)
import type { UninstallBridge, UninstallIssue, UninstallPreview, UninstallResult } from "../../../shared/uninstall";

const DESKTOP_ONLY = new Set(["notPortable", "unsupportedPlatform", "alreadyRunning", "cleanupLaunchFailed"]);

function params(): URLSearchParams {
  return new URLSearchParams(typeof location === "undefined" ? "" : location.search);
}

export function mockUninstall(platform: NodeJS.Platform): UninstallBridge {
  let n = 0;
  const win = platform === "win32";
  const home = win ? "C:\\Users\\sam" : "/home/sam";
  const p = (...parts: string[]) => (win ? [home, ...parts].join("\\") : [home, ...parts].join("/"));
  return {
    async preview(): Promise<UninstallPreview> {
      await new Promise((r) => setTimeout(r, 500));
      const q = params();
      const backend = q.get("uninstallBackend") !== "none";
      const issues: UninstallIssue[] = [];
      if (platform === "darwin") issues.push({ code: "unsupportedPlatform", area: "desktop", blocking: true });
      if (!backend) issues.push({ code: "backendUnavailable", area: "backend", blocking: false });
      const code = q.get("uninstallIssue");
      // Any code, also one this build does not know (shown raw): the contract keeps codes as sent.
      if (code) issues.push({ code: code as UninstallIssue["code"], area: DESKTOP_ONLY.has(code) ? "desktop" : "backend", blocking: true, detail: code === "serviceBusy" ? "cutex.service: 3 running turns" : undefined });
      return {
        schema: "cutex/uninstall/v1",
        previewId: `mock-preview-${++n}`,
        scope: "local",
        remoteHostsAffected: false,
        services: backend ? [{ id: win ? "cutex (Task Scheduler)" : "cutex.service (systemd --user)", disposition: "stopAndRemove", option: "removeBackend" }] : [],
        paths: [
          { kind: "desktopInstall", path: win ? p("AppData", "Local", "Programs", "cutex") : p(".local", "share", "cutex-desktop"), bytes: 412_000_000, disposition: "remove" },
          { kind: "shortcut", path: win ? p("AppData", "Roaming", "Microsoft", "Windows", "Start Menu", "Programs", "Cutex.lnk") : p(".local", "share", "applications", "cutex.desktop"), bytes: 2_048, disposition: "remove" },
          ...(backend ? [{ kind: "backendInstall" as const, path: win ? p(".cutex", "bin") : p(".local", "lib", "cutex"), bytes: 96_500_000, disposition: "remove" as const, option: "removeBackend" as const }] : []),
          { kind: "desktopData", path: win ? p("AppData", "Roaming", "cutex-desktop") : p(".config", "cutex-desktop"), bytes: 38_200_000, disposition: "optional", option: "removeDesktopData" },
          ...(backend ? [{ kind: "backendData" as const, path: p(".cutex"), bytes: null, disposition: "optional" as const, option: "removeBackendData" as const }] : []),
          { kind: "project", path: win ? "D:\\Apps\\cutex-desktop" : p("src", "cutex-desktop"), bytes: null, disposition: "keep" },
          { kind: "project", path: win ? "D:\\Research\\demo" : p("research", "demo"), bytes: null, disposition: "keep" },
        ],
        issues,
        defaults: { removeBackend: backend, removeDesktopData: false, removeBackendData: false },
      };
    },
    async execute(selection): Promise<UninstallResult> {
      await new Promise((r) => setTimeout(r, 700));
      console.info("[mock] uninstall execute (nothing is removed)", selection);
      const asked = params().get("uninstallResult");
      const receiptPath = win ? p("AppData", "Local", "cutex-uninstall", "receipt-20261209-1904.json") : p(".local", "state", "cutex-uninstall", "receipt-20261209-1904.json");
      if (!asked || asked === "scheduled") return { status: "scheduled", receiptPath };
      const blocked = asked === "installationChanged" || asked === "serviceBusy" || asked === "alreadyRunning";
      return { status: blocked ? "blocked" : "failed", issues: [{ code: asked as UninstallIssue["code"], area: asked.startsWith("service") ? "backend" : "desktop", blocking: true }], ...(blocked ? {} : { receiptPath }), ...(params().get("uninstallBackendReceipt") === "1" ? { backendReceiptPath: receiptPath.replace("receipt-", "backend-receipt-") } : {}) };
    },
  };
}
