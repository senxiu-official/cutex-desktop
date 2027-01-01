// `ref.target` kind `artifact` (docs/desktop-modules.md §19.6, contract 1.7): `cutex:artifact/<ref>`
// links open artifacts.view (reference card or right side); the chip shows name · version · type, and
// a badge when a pinned link has a newer version or the artifact is gone; image links get thumbnails.
import { FileBox } from "lucide-react";
import { ICONS } from "@cutex-desktop/ui-icons";
import { ARTIFACT_CONTENT_MAX, parseArtifactRef, type ArtifactKind } from "../../../../shared/artifactStore";
import { useI18n } from "../../i18n";
import { services } from "../app";
import type { CutexRef, Icon, RefImage, RefLinkView, RefOpenResult } from "../slots";
import { previewKind, VIEW } from "./model";
import { imageMimeFor, isGenericMime } from "../../lib/fileKinds";
import { loadContent, resolveNow, useArtifactCache, useResolved } from "./store";

export const KIND_ICON: Record<ArtifactKind, Icon> = {
  report: ICONS.artifact,
  figure: ICONS.artifactFigure,
  table: ICONS.artifactTable,
  data: ICONS.artifactData,
  plan: ICONS.request,
  handoff: ICONS.artifactHandoff,
  other: FileBox,
};

/** The artifacts.view ref of an `artifact` ref (same host, key = the artifact ref). */
export function viewRef(ref: CutexRef): CutexRef {
  return { hostId: ref.hostId, kind: VIEW, key: ref.key, title: ref.title, params: { ref: ref.key } };
}

export function openArtifactRef(ref: CutexRef, how: "auto" | "peek" | "page"): RefOpenResult | Promise<RefOpenResult> {
  if (!parseArtifactRef(ref.key)) return { status: "unavailable", reason: "bad-ref" };
  const known = useArtifactCache.getState().resolved[`${ref.hostId}|${ref.key}`];
  if (known && !known.ok) return { status: "unavailable", reason: "gone" };
  // An artifact is a document: a plain click opens it on the right side (owner 2026-10-12), the
  // reference card only on request (「在左侧打开」).
  return services.refs.open(viewRef(ref), { how: how === "auto" ? "page" : how });
}

/** The chip's look (a hook; resolves are batched and cached per host). */
export function useArtifactLink(ref: CutexRef): RefLinkView | null {
  const { t } = useI18n();
  const parts = parseArtifactRef(ref.key);
  const item = useResolved(ref.hostId, parts ? ref.key : null);
  if (!parts) return { tone: "muted", tooltip: ref.key };
  if (!item) return { icon: FileBox, tooltip: ref.key };
  if (!item.ok) return { icon: FileBox, tone: "muted", badge: t(item.error === "forbidden" ? "artifacts.link.forbidden" : "artifacts.link.deleted"), tooltip: ref.key };
  const newer = parts.version !== "latest" && item.latestVersion > item.version;
  // A pinned link behind the latest (owner 2026-12-11): 「这是 v1，最新是 v3」 on hover; the opened view offers 打开最新版.
  const tooltip = [t("artifacts.link.tooltip", { name: item.name, n: item.version, kind: t(`artifacts.kind.${item.kind}`) }), newer ? t("artifacts.link.newerHint", { n: item.version, latest: item.latestVersion }) : null].filter(Boolean).join("\n");
  const badge = newer ? t("artifacts.link.newer", { n: item.latestVersion }) : item.archived ? t("artifacts.link.archived") : undefined;
  return { icon: KIND_ICON[item.kind] ?? FileBox, tooltip, ...(badge ? { badge } : {}), ...(newer ? { tone: "warn" as const } : {}) };
}

/** An image link's bytes: resolve, then the (immutable) version's content when it is an image. */
export async function artifactThumbnail(ref: CutexRef, maxBytes: number): Promise<RefImage | null> {
  const parts = parseArtifactRef(ref.key);
  if (!parts) return null;
  const item = await resolveNow(ref.hostId, ref.key);
  // A figure stored with a generic type (older cutex, a label name without an extension) is tried
  // too: thumbnailSrc reads the image signature of its bytes.
  if (!item?.ok || (previewKind(item.mediaType, item.name) !== "image" && !(item.kind === "figure" && isGenericMime(item.mediaType)))) return null;
  const content = await loadContent(ref.hostId, item.artifactId, item.version, Math.min(maxBytes, ARTIFACT_CONTENT_MAX));
  if (!content || content.truncated) return null;
  return { mime: imageMimeFor(content.mediaType || item.mediaType, item.name), encoding: content.encoding, content: content.content, size: content.totalBytes, truncated: content.truncated };
}
