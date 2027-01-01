// Ctrl+K by artifact ID (owner 2026-12-14): a whole ID typed or pasted — `cutex:artifact/af-…@4`, `af-…` with or
// without a version, the bare hex — is resolved on every connected host that has artifacts, whatever project or host
// scope it is in, and shown first under 成果 as 「打开这个成果」. When no host can open it the row says why (no access,
// not found everywhere, some hosts did not answer) instead of staying silent. The palette's lists only hold each
// project's newest artifacts; this is the path for everything else. Only in the 全部 / 成果 scopes; a query settles
// for DIRECT_DEBOUNCE_MS before the hosts are asked, and each host's definite answer for a ref is kept for the
// palette's life (typing a version digit by digit asks once per settled ref). The items are pure (tested); the hook
// resolves through the host API.
import { useEffect, useMemo, useRef, useState } from "react";
import type { ArtifactResolveItem } from "../../../../shared/artifactStore";
import type { MessageKey } from "../../i18n";
import { artifactIdQuery, type ArtifactIdQuery } from "../../lib/artifactIdQuery";
import { ARTIFACT_ICON } from "./items";
import type { QsItem, QsRow, QsScope, QsSection } from "./model";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** One host's answer: still asking, the resolve item, or the lookup's error (null = an empty answer). */
export type DirectLookup = { hostId: string; state: "pending" } | { hostId: string; state: "done"; item: ArtifactResolveItem } | { hostId: string; state: "error"; error: string | null };

/** A connected host with artifacts: where whole IDs are looked up. */
export interface DirectHost { id: string; label: string }

export const DIRECT_DEBOUNCE_MS = 250;
const DIRECT_ROW = "artifact-direct:";
const DIRECT_LOOKING = "artifact-looking:";

const short = (artifactId: string) => `${artifactId.slice(0, 11)}…`;
const listedId = (hostId: string, artifactId: string) => `artifact:${hostId}:${artifactId}`;

/** Whether the scope shows the direct rows (and so looks anything up). */
export const directScope = (scope: QsScope): boolean => scope === "all" || scope === "artifact";

/** The direct row of a ref still waiting for the hosts (Enter on it opens once found: Palette). */
export const isDirectPending = (item: QsItem): boolean => item.id.startsWith(DIRECT_LOOKING);

/** The rows for a whole-ID query: one per host that can open it, else one disabled row with the reason. */
export function directArtifactItems(query: ArtifactIdQuery, lookups: readonly DirectLookup[], t: T, label: (hostId: string) => string = (h) => h): QsItem[] {
  const found = lookups.flatMap((l) => (l.state === "done" && l.item.ok ? [{ hostId: l.hostId, item: l.item }] : []));
  if (found.length) {
    return found.map(({ hostId, item }) => ({
      id: listedId(hostId, item.artifactId),
      kind: "artifact",
      title: item.name,
      subtitle: t("quick-switch.direct.open", { n: item.version }),
      terms: [item.artifactId, query.ref],
      hostId,
      rank: -1,
      lead: { kind: "icon", icon: ARTIFACT_ICON[item.kind] ?? ARTIFACT_ICON.other, tone: "artifact" },
      target: { kind: "artifact", hostId, ref: query.ref, name: item.name },
    }));
  }
  const name = short(query.artifactId);
  const row = (title: string, subtitle: string, pending = false): QsItem => ({
    id: `${pending ? DIRECT_LOOKING : DIRECT_ROW}${query.ref}`, kind: "artifact", title, subtitle, terms: [query.artifactId, query.ref], rank: -1, disabled: true,
    lead: { kind: "icon", icon: ARTIFACT_ICON.other, tone: "artifact" }, target: { kind: "artifact", hostId: "", ref: query.ref, name },
  });
  if (!lookups.length) return [row(t("quick-switch.direct.notFound", { id: name }), t("quick-switch.direct.noHost"))];
  if (lookups.some((l) => l.state === "pending")) return [row(t("quick-switch.direct.looking", { id: name }), query.ref, true)];
  // It exists on a host that refuses it: the one definite answer besides found.
  if (lookups.some((l) => l.state === "done" && !l.item.ok && l.item.error === "forbidden")) return [row(t("quick-switch.direct.forbidden", { id: name }), t("quick-switch.direct.forbiddenSub"))];
  const failed = lookups.filter((l): l is Extract<DirectLookup, { state: "error" }> => l.state === "error");
  if (failed.length) {
    // Some hosts did not answer: not found where it was asked, unknown there (review 0005c0c1 P2·5).
    const reason = failed.find((l) => l.error)?.error ?? t("quick-switch.direct.noAnswer");
    return [row(t("quick-switch.direct.incomplete", { id: name }), t("quick-switch.direct.incompleteSub", { hosts: failed.map((l) => label(l.hostId)).join(", "), reason }))];
  }
  return [row(t("quick-switch.direct.notFound", { id: name }), t("quick-switch.direct.notFoundSub"))];
}

/** Listed rows of this ID on hosts that just answered it cannot be opened (cached names are not current access). */
export function directHidden(query: ArtifactIdQuery, lookups: readonly DirectLookup[]): ReadonlySet<string> {
  return new Set(lookups.flatMap((l) => (l.state === "done" && !l.item.ok ? [listedId(l.hostId, query.artifactId)] : [])));
}

/** The direct rows first in the 成果 section (which moves first); the same artifact listed below, or refused, is dropped. */
export function withDirectArtifacts(sections: readonly QsSection[], items: readonly QsItem[], scope: QsScope, hidden: ReadonlySet<string> = new Set()): QsSection[] {
  if (!items.length || !directScope(scope)) return [...sections];
  const direct: QsRow[] = items.map((item) => ({ item, ranges: [] }));
  const ids = new Set(items.map((i) => i.id));
  const current = sections.find((s) => s.id === "artifact");
  const rest = current ? current.rows.filter((r) => !ids.has(r.item.id) && !hidden.has(r.item.id)) : [];
  const section: QsSection = { id: "artifact", rows: [...direct, ...rest], total: direct.length + rest.length };
  return [section, ...sections.filter((s) => s.id !== "artifact")];
}

/** How a ref is resolved on a host (the palette data passes the host API's artifact resolve). */
export type ResolveArtifact = (hostId: string, ref: string) => Promise<readonly ArtifactResolveItem[] | null>;

export interface DirectResult {
  items: QsItem[];
  /** Listed rows to drop (directHidden). */
  hidden: ReadonlySet<string>;
  /** A host has not answered yet (a found row may still be joined by another host's). */
  pending: boolean;
}

const NONE: DirectResult = { items: [], hidden: new Set(), pending: false };

/** Resolves a whole-ID query on these hosts: in the direct scopes only, after the debounce, each host and ref once. */
export function useDirectArtifacts(query: string, hosts: readonly DirectHost[] | undefined, resolve: ResolveArtifact | undefined, t: T, scope: QsScope): DirectResult {
  const parsed = useMemo(() => (directScope(scope) ? artifactIdQuery(query) : null), [query, scope]);
  const ref = parsed?.ref ?? null;
  const hostKey = resolve ? (hosts ?? []).map((h) => h.id).join("\n") : "";
  const labels = useMemo(() => new Map((hosts ?? []).map((h) => [h.id, h.label] as const)), [hosts]);
  // Answers by `${hostId}\n${ref}` while the palette is open (errors are asked again on the next settle); asks in flight.
  const answers = useRef(new Map<string, DirectLookup>());
  const asking = useRef(new Set<string>());
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!ref || !hostKey) return;
    const want = hostKey.split("\n").filter((hostId) => {
      const key = `${hostId}\n${ref}`;
      return answers.current.get(key)?.state !== "done" && !asking.current.has(key);
    });
    if (!want.length) return;
    const timer = setTimeout(() => {
      for (const hostId of want) {
        const key = `${hostId}\n${ref}`;
        asking.current.add(key);
        setTick((n) => n + 1);
        void resolve!(hostId, ref).then(
          (items): DirectLookup => {
            const item = items?.find((i) => i.ref === ref);
            return item ? { hostId, state: "done", item } : { hostId, state: "error", error: null };
          },
          (error: unknown): DirectLookup => ({ hostId, state: "error", error: error instanceof Error ? error.message : String(error) }),
        ).then((answer) => {
          asking.current.delete(key);
          answers.current.set(key, answer);
          setTick((n) => n + 1);
        });
      }
    }, DIRECT_DEBOUNCE_MS);
    return () => clearTimeout(timer);
    // resolve: one function per palette (useItems); a new one does not re-ask.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, hostKey]);
  return useMemo(() => {
    if (!parsed) return NONE;
    const list: DirectLookup[] = hostKey
      ? hostKey.split("\n").map((hostId) => {
          const key = `${hostId}\n${parsed.ref}`;
          const answer = answers.current.get(key);
          return answer && !asking.current.has(key) ? answer : { hostId, state: "pending" };
        })
      : [];
    return { items: directArtifactItems(parsed, list, t, (h) => labels.get(h) ?? h), hidden: directHidden(parsed, list), pending: list.some((l) => l.state === "pending") };
    // tick: an ask started or an answer arrived (the maps are refs).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parsed, hostKey, labels, t, tick]);
}
