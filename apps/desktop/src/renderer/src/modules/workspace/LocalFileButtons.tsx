import { useEffect, useState } from "react";
import { bridge } from "../../bridge";
import { useI18n } from "../../i18n";
import { canRevealLocal, performFilePathAction, revealFileLabel } from "../../lib/fileActions";
import { useApp } from "../../store";

/** Only mounted in an opened preview. Main checks the actual local target before a system open. */
export function LocalFileButtons({ hostId, path }: { hostId: string; path: string }) {
  const { t } = useI18n();
  const local = canRevealLocal({ hostId, path });
  const [openable, setOpenable] = useState<string | null>(null);
  useEffect(() => {
    if (!local || !bridge.shell?.filePathInfo) return;
    let live = true;
    void bridge.shell.filePathInfo(hostId, path).then(info => {
      if (live) setOpenable(info.canOpen ? path : null);
    }, () => {});
    return () => { live = false; };
  }, [local, hostId, path]);
  if (!local) return null;
  const act = (action: "open" | "reveal") => void performFilePathAction(hostId, path, action).catch(e => {
    useApp.getState().notify(t("pathMenu.cannotCheck", { path, reason: e instanceof Error ? e.message : String(e) }), "error");
  });
  const style = "rounded-md border border-border px-2 py-1 text-xs text-foreground hover:bg-hover";
  return <div className="mt-2 flex flex-wrap gap-2">
    {openable === path && <button className={style} data-file-system-open="" type="button" onClick={() => act("open")}>{t("workspace.openSystem")}</button>}
    <button className={style} data-file-reveal="" type="button" onClick={() => act("reveal")}>{revealFileLabel(t)}</button>
  </div>;
}
