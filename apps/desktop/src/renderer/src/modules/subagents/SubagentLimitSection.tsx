// 账号 → Codex 子智能体: the most sub-agents one Codex agent runs at once (owner 2026-12-30). The shared CODEX_HOME
// config.toml through cutex's codex config route (main → daemon → config app-server), never a file write here.
// The owner types the real count; lib/subagentLimit maps it onto v1 / v2's keys. Codex agents read it when they start.
import { useCallback, useEffect, useState } from "react";
import type { ConfigWriteResponse } from "@cutex-desktop/protocol/codex/v2";
import { ErrorNote, Loading, Notice, NumberField, ResetButton, Section, SettingRow } from "../../components/settings/Form";
import { useI18n } from "../../i18n";
import { readSubagentLimit, subagentLimitEdits, SUBAGENT_LIMIT_DEFAULT, SUBAGENT_LIMIT_RANGE, SUBAGENT_LIMIT_V2_DEFAULT, type SubagentLimit } from "../../lib/subagentLimit";
import { useTargetApi, useTargetHostId } from "../../lib/targetHost";
import { uiFailure } from "../../lib/uiFailure";

export function SubagentLimitSection() {
  const { t } = useI18n();
  const api = useTargetApi();
  const hostId = useTargetHostId();
  const [limit, setLimit] = useState<SubagentLimit | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [overridden, setOverridden] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    setError(null);
    api.codexRequest("config/read", { includeLayers: false }).then(
      (r) => setLimit(readSubagentLimit((r as { config?: unknown } | null)?.config)),
      (e: unknown) => setError(uiFailure(t, e, "hostAction.readFailed")),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostId]);
  useEffect(() => {
    setLimit(null);
    setOverridden(false);
    load();
  }, [load]);

  const save = async (value: number | null) => {
    if (!limit || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = (await api.codexRequest("config/batchWrite", { edits: subagentLimitEdits(limit, value) })) as Partial<ConfigWriteResponse> | null;
      setOverridden(r?.status === "okOverridden");
      setLimit({ ...limit, value });
    } catch (e) {
      setError(uiFailure(t, e, "hostAction.saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title={t("subagents.limit.section")}>
      {error && <ErrorNote onRetry={load}>{error}</ErrorNote>}
      {overridden && <Notice tone="info">{t("subagents.limit.overriddenPlain")}</Notice>}
      {!limit && !error ? (
        <Loading rows={1} />
      ) : (
        <SettingRow
          agents="next"
          source="codex"
          label={t("subagents.limit.label")}
          info={t("subagents.limit.info", { v1: SUBAGENT_LIMIT_DEFAULT, v2: SUBAGENT_LIMIT_V2_DEFAULT })}
          reset={<ResetButton disabled={!limit || limit.value === null || busy} title={t("subagents.limit.reset")} onClick={() => void save(null)} />}
        >
          <NumberField
            label={t("subagents.limit.label")}
            value={limit?.value ?? null}
            range={SUBAGENT_LIMIT_RANGE}
            placeholder={t("subagents.limit.default")}
            disabled={!limit || busy}
            onCommit={(v) => void save(v)}
          />
        </SettingRow>
      )}
    </Section>
  );
}
