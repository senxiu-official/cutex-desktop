// timeline.tool for `artifact_publish`: a card 「发布了 regression.md v3 →」 that opens that pinned
// version (reference card / right side); 「有更新 v4」 once a newer version exists. Running: one live
// line; refused / failed: the error text like other tool rows.
import { LoaderCircle, X } from "lucide-react";
import { EVENT_ICONS } from "../../lib/eventIcons";
import { useI18n } from "../../i18n";
import { contextMenu } from "../../lib/contextMenu";
import { openInZoneEntry } from "../../lib/publicZone";
import { refActionEntries } from "../../lib/refActions";
import { toolErrorText } from "../../lib/taskRows";
import type { RawItem } from "../../lib/timeline";
import { useConvHost } from "../../lib/conversationScope";
import { services } from "../app";
import { artifactCutexRef, explainOpen } from "./actions";
import { artifactRef, parseArtifactRef } from "../../../../shared/artifactStore";
import { useResolved } from "./store";
import { publishCallOf } from "./model";
import { useArtifactLink } from "./refTarget";
import { Tag } from "../../components/Tag";
import { Icon } from "@cutex-desktop/ui-icons";

function Published({ name, refKey, newVersion, version }: { name: string; refKey: string; newVersion: boolean | null; version: number | null }) {
  const { t } = useI18n();
  const hostId = useConvHost();
  const label = version ? `${name} v${version}` : name;
  const cref = { ...artifactCutexRef(refKey, label), hostId };
  const view = useArtifactLink(cref);
  const Glyph = view?.icon ?? EVENT_ICONS.artifact;
  const open = (how: "auto" | "peek" | "page") => void services.refs.open(cref, { how }).then(explainOpen);
  // A newer version exists (owner 2026-12-11): 「打开最新版」 beside the card opens the artifact following latest.
  const parts = parseArtifactRef(refKey);
  const item = useResolved(hostId, parts ? refKey : null);
  const latest = parts && parts.version !== "latest" && item?.ok && item.latestVersion > item.version ? item.latestVersion : null;
  const openLatest = () => parts && void services.refs.open({ ...artifactCutexRef(artifactRef(parts.artifactId, "latest"), name), hostId }, { how: "page" }).then(explainOpen);
  return (
    <div className="my-1 flex max-w-full flex-wrap items-center gap-1.5">
      <button
        onClick={() => open("page")}
        onContextMenu={contextMenu(() => [
          // 公共区 (owner 2026-12-05).
          openInZoneEntry(() => open("page")),
          { label: t("gutter.openLeft"), onSelect: () => open("peek") },
          { label: t("gutter.openRight"), onSelect: () => open("page") },
          ...refActionEntries(cref),
        ])}
        title={view?.tooltip ?? label}
        className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border bg-surface px-2 py-1 text-xs hover:bg-hover"
      >
        <Glyph size={13} className="shrink-0 text-accent" />
        <span className="shrink-0 text-muted">{t("artifacts.tool.published")}</span>
        <span className="min-w-0 truncate font-medium text-foreground">{label}</span>
        {newVersion === false && <Tag>{t("artifacts.tool.unchanged")}</Tag>}
        {view?.badge && <span className={`shrink-0 rounded bg-surface-2 px-1 text-caption/[inherit] ${view.tone === "warn" ? "text-warn" : "text-subtle"}`}>{view.badge}</span>}
        <Icon name="go" size="xs" className="text-accent" />
      </button>
      {latest !== null && (
        <button onClick={openLatest} title={t("artifacts.link.newerHint", { n: item?.ok ? item.version : 0, latest })} className="press shrink-0 rounded-sm text-xs text-accent hover:underline" data-artifact-open-latest="">
          {t("artifacts.openLatestN", { n: latest })}
        </button>
      )}
    </div>
  );
}

export function PublishToolRow({ item }: { item: RawItem; sessionId: string }) {
  const { t } = useI18n();
  const call = publishCallOf(item);
  if (!call) return null;
  if (call.status === "done" && call.ref) return <Published name={call.name} refKey={call.ref} newVersion={call.newVersion} version={call.version} />;
  if (call.status === "running")
    return (
      <div className="my-0.5 flex items-center gap-1.5 text-xs text-muted">
        <LoaderCircle size={13} className="animate-spin text-accent" />
        <span className="min-w-0 truncate">{t("artifacts.tool.publishing", { path: call.path ?? call.name })}</span>
      </div>
    );
  const error = toolErrorText(item);
  return (
    <div className="my-0.5 text-xs">
      <div className="flex items-center gap-1.5 text-danger">
        <X size={13} />
        <span className="font-medium">{t("artifacts.tool.failed")}</span>
        {call.path && <code className="min-w-0 truncate font-mono text-subtle">{call.path}</code>}
      </div>
      {error && <pre className="mt-0.5 ml-5 max-h-40 overflow-auto font-mono text-caption/[inherit] whitespace-pre-wrap text-danger opacity-80">{error}</pre>}
    </div>
  );
}

