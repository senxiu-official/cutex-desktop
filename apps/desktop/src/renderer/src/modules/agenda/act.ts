// Runs one agenda action from a view; a refusal is a toast with a readable reason for the codes this version knows
// (agenda-api v4) and the host's raw code always beside it (an unknown code: the host's message).
import { useI18n, type MessageKey } from "../../i18n";
import { showShelfToast } from "../../lib/shelves";
import { withCode } from "../../lib/unknownCode";
import type { AgendaAction } from "../../../../shared/agendas";
import { agendaAct } from "./store";
import { refusalKey } from "../../lib/agendaCodes";

export function useAct(hostId: string, projectId: string) {
  const { t } = useI18n();
  return async (action: AgendaAction) => {
    const r = await agendaAct(hostId, projectId, action);
    if (!r.ok) {
      const key: MessageKey | null = refusalKey(r.code);
      showShelfToast(t("agenda.actionFailed", { message: withCode(t, key ? t(key) : r.message, r.code) }));
    }
    return r;
  };
}
