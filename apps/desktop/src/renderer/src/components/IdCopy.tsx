// A stable ID shown muted with a copy button (owner 2026-12-06: a renamed project keeps its ID and agents name it by the
// ID; the owner had no way to see which project 「cutex-desktop-side」 was).
import { useEffect, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";
import { copyQuietly } from "../lib/copyFeedback";

export function IdCopy({ id, attr, wrap }: { id: string; attr?: string; wrap?: boolean }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <span className="inline-flex min-w-0 items-center gap-1 text-ui text-muted" {...(attr ? { [attr]: id } : {})}>
      <code className={`min-w-0 font-mono text-caption select-all ${wrap ? "[overflow-wrap:anywhere]" : "truncate"}`}>{id}</code>
      <button
        type="button"
        data-tip={copied ? t("idCopy.copied") : t("idCopy.copy")}
        aria-label={t("idCopy.copy")}
        onClick={() => void copyQuietly(id).then(() => setCopied(true), () => {})}
        className="press-icon shrink-0 rounded p-0.5 text-subtle hover:bg-hover hover:text-foreground"
      >
        <Icon name={copied ? "checked" : "copy"} size="xs" />
      </button>
    </span>
  );
}
