// 「你唤醒了{{agent}}处理留言」 (owner 2026-12-06): the owner's notes wake (lib/busWake) as a compact system line instead of a
// message bubble; the text cutex sent is the tooltip. A wake still settling keeps its input status under the line.
import type { ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";

export function BusWakeLine({ text, status }: { text: string; status?: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="my-2 flex min-w-0 flex-col items-center gap-1" data-bus-wake="">
      <p role="status" title={text} className="flex min-w-0 items-center gap-1.5 text-meta/[inherit] text-subtle">
        <Icon name="messageNote" size="xs" />
        <span className="min-w-0 truncate">{t("timeline.busWake")}</span>
      </p>
      {status}
    </div>
  );
}
