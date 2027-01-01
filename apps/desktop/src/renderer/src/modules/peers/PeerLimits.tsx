import { useEffect, useMemo, useState } from "react";
import { CROSS_HOST_TELL_WAKE_FEATURE, PEER_LIMITS, peerTellWakeOf, type PeerUsage, type PeerUsagePage, type PeerView } from "../../../../shared/peers";
import { Button, NumberField, RefreshButton, Section, Segmented, Select, SettingRow } from "../../components/settings/Form";
import { useI18n } from "../../i18n";
import { validUsage } from "../../lib/peerLimits";
import { LIMIT_PRESETS, customLimitsKey, limitPreset, readCustomLimits, type PeerLimitsPair } from "./limitPresets";
import { useTargetApi, useTargetFeatures, useTargetHostId } from "../../lib/targetHost";

/** A linked sender may be outside the first page, or no longer have any traffic. */
function useUsage(peerId: string, sender?: string) {
  const api = useTargetApi();
  const [pages, setPages] = useState<string[]>([]);
  const cursor = pages.at(-1);
  const [selected, select] = useState(sender);
  const [page, setPage] = useState<PeerUsagePage | null>(null);
  const [direct, setDirect] = useState<PeerUsage | null>(null);
  const [refresh, reload] = useState(0);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      if (!api.peerTellUsage) return;
      setLoading(true);
      try {
        const [list, one] = await Promise.all([
          api.peerTellUsage(peerId, cursor ? { cursor } : undefined),
          sender && !cursor ? api.peerTellUsage(peerId, { senderSessionId: sender }) : null,
        ]);
        if (!active) return;
        const rows = list && "rateLimits" in list && Array.isArray(list.rateLimits) ? list : null;
        const single = sender && one && "rateLimit" in one && validUsage(one.rateLimit, "asksPerHour", peerId, sender) ? one : null;
        setDirect(single);
        setPage(rows && { ...rows, rateLimits: rows.rateLimits.filter(row =>
          row && validUsage(row.rateLimit, "asksPerHour", peerId, row.senderSessionId)) });
        setFailed(false);
        if (rows || single) timer = setTimeout(load, 30_000);
      } catch {
        if (active) { setPage(null); setDirect(null); setFailed(true); }
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; clearTimeout(timer); };
  }, [api, peerId, sender, cursor, refresh]);
  const rows = page?.rateLimits ?? [];
  const names = rows.map(({ senderName, senderSessionId: value }) => {
    const name = typeof senderName === "string" ? senderName.trim() : "";
    const label = name && name.toLowerCase() !== value.toLowerCase() ? `${name} · ${value.slice(-8)}` : name || value;
    return { value, label };
  });
  if (direct && sender && !rows.some(row => row.senderSessionId === sender)) names.unshift({ value: sender, label: sender });
  const current = (selected === sender && direct) || rows.find(row => row.senderSessionId === selected) || rows[0] || direct;
  const id = current?.rateLimit.senderSessionId;
  const empty = page && !current && !cursor ? 0 : undefined;
  const move = (next: string[]) => { setPage(null); setDirect(null); select(undefined); setPages(next); };
  return {
    available: !!(page || direct || failed || cursor), loading, names, id, select,
    messages: current?.rateLimit.count ?? empty,
    wakes: current && id && validUsage(current.wakeRateLimit, "tellWakesPerHour", peerId, id) ? current.wakeRateLimit.count : empty,
    refresh: () => reload(n => n + 1),
    prev: cursor ? () => move(pages.slice(0, -1)) : null,
    next: page?.truncated && page.nextCursor ? () => move([...pages, page.nextCursor!]) : null,
  };
}

export function PeerLimits({ peer, disabled, sender, save, anchor }: {
  peer: PeerView; disabled: boolean; sender?: string; anchor: string;
  save(limits: { asksPerHour?: number; tellWakesPerHour?: number }): void;
}) {
  const { t } = useI18n();
  const usage = useUsage(peer.id, sender);
  const wake = useTargetFeatures().has(CROSS_HOST_TELL_WAKE_FEATURE);
  // Some stored policies predate the 100000 cap. PATCH validates the merged object,
  // so repair an out-of-range sibling in the same edit without replacing a valid one.
  const { asksPerHour, tellWakesPerHour } = peer.policy.inbound;
  const messages = Math.min(asksPerHour, PEER_LIMITS.asksPerHour[1]);
  const wakes = tellWakesPerHour !== undefined && tellWakesPerHour > PEER_LIMITS.tellWakesPerHour[1]
    ? PEER_LIMITS.tellWakesPerHour[1] : peerTellWakeOf(peer.policy).tellWakesPerHour;
  const repairs = {
    ...(messages !== asksPerHour ? { asksPerHour: messages } : {}),
    ...(wake && tellWakesPerHour !== undefined && wakes !== tellWakesPerHour ? { tellWakesPerHour: wakes } : {}),
  };
  const preset = limitPreset(messages, wakes, wake);
  const key = customLimitsKey(useTargetHostId(), peer.id, wake);
  const previous = useMemo(() => readCustomLimits(key), [key]);
  const [recent, setRecent] = useState<{ key: string; pair: PeerLimitsPair }>();
  const custom = preset === "custom" ? { asksPerHour: messages, tellWakesPerHour: wakes } : recent?.key === key ? recent.pair : previous;
  const selectPreset = (choice: typeof preset) => {
    if (choice === preset) return;
    const pair = choice === "custom" ? custom : LIMIT_PRESETS[choice];
    if (!pair) return;
    if (preset === "custom" && custom) {
      setRecent({ key, pair: custom });
      try { localStorage.setItem(key, JSON.stringify(custom)); } catch { /* Keep the in-page recall. */ }
    }
    save({ asksPerHour: pair.asksPerHour, ...(wake ? { tellWakesPerHour: pair.tellWakesPerHour } : {}) });
  };
  const used = (count?: number) => usage.available && <span className="text-xs tabular-nums text-muted">{t("peers.limits.used", { n: count ?? "—" })}</span>;
  return (
    <Section id={anchor} title={t("peers.limits.title")} actions={usage.available && <RefreshButton onClick={usage.refresh} pending={usage.loading} />}>
      <SettingRow agents="access" source="host" label={t("peers.limits.preset")} info={t("peers.limits.maximum", {
        n: LIMIT_PRESETS.unlimited.asksPerHour, default: LIMIT_PRESETS.default.asksPerHour, relaxed: LIMIT_PRESETS.relaxed.asksPerHour,
      })}>
        <Segmented wrap value={preset} disabled={disabled} label={t("peers.limits.preset")} onChange={selectPreset} options={[
          { value: "default", label: t("peers.limits.default") },
          { value: "relaxed", label: t("peers.limits.relaxed") },
          { value: "unlimited", label: t("peers.limits.unlimited") },
          ...(custom ? [{ value: "custom" as const, label: t("peers.limits.custom") }] : []),
        ]} />
      </SettingRow>
      {usage.available && (usage.id || usage.prev || usage.next) && (
        <SettingRow agents="none" source="host" label={t("peers.limits.sender", { host: peer.label })}>
          {usage.prev && <Button onClick={usage.prev}>{t("peers.limits.prev")}</Button>}
          {usage.id && <Select value={usage.id} options={usage.names} label={t("peers.limits.sender", { host: peer.label })} onChange={usage.select} />}
          {usage.next && <Button onClick={usage.next}>{t("peers.limits.next")}</Button>}
        </SettingRow>
      )}
      <SettingRow agents="access" source="host" label={t("peers.policy.asksPerHour")} info={t("peers.limits.messagesHint")}>
        {used(usage.messages)}
        <NumberField value={messages} range={PEER_LIMITS.asksPerHour} disabled={disabled} label={t("peers.policy.asksPerHour")} onCommit={v => v !== null && save({ ...repairs, asksPerHour: v })} />
      </SettingRow>
      {wake && (
        <SettingRow agents="access" source="host" label={t("peers.policy.tellWakesPerHour")} info={t("peers.policy.tellWakesPerHourHint")}>
          {used(usage.wakes)}
          <NumberField value={wakes} range={PEER_LIMITS.tellWakesPerHour} disabled={disabled} label={t("peers.policy.tellWakesPerHour")} onCommit={v => v !== null && save({ ...repairs, tellWakesPerHour: v })} />
        </SettingRow>
      )}
    </Section>
  );
}
