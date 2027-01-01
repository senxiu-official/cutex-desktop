import { useState } from "react";
import { Button } from "../../components/settings/Form";
import { useI18n } from "../../i18n";
import { paErrorCode, STALE_CODES } from "../../lib/personalAssistants";
import { refreshAssistant } from "../../lib/personalAssistantStore";
import { paErrorText } from "./paHooks";

type Notice = { tone: "ok" | "warn" | "error"; text: string };

/** A stale write is over. Retry only the detail read, never the edit or its confirmation steps. */
export function useAssistantSave(hostId: string, assistantId: string) {
  const { t } = useI18n();
  const [pending, setPending] = useState(false);
  const [note, setNote] = useState<Notice | null>(null);
  const [readError, setReadError] = useState<string | null>(null);

  const reload = async () => {
    setPending(true);
    try {
      await refreshAssistant(hostId, assistantId);
      setReadError(null);
      setNote({ tone: "warn", text: t("personal-assistants.form.stale") });
    } catch (error) {
      setReadError(paErrorText(error, t));
    } finally {
      setPending(false);
    }
  };

  const busy = pending || readError !== null;
  const run = async (write: () => Promise<unknown>, done?: string, refusal?: (error: unknown) => string) => {
    if (busy) return;
    setPending(true);
    setNote(null);
    try {
      await write();
      if (done) setNote({ tone: "ok", text: done });
    } catch (error) {
      if (STALE_CODES.has(paErrorCode(error) ?? "")) await reload();
      else setNote({ tone: "error", text: refusal ? refusal(error) : paErrorText(error, t) });
    } finally {
      setPending(false);
    }
  };

  const failure = readError === null ? null : {
    tone: "error" as const,
    text: (
      <span className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 break-words">{t("personal-assistants.form.reloadFailed", { error: readError })}</span>
        <Button size="sm" disabled={pending} onClick={() => void reload()}>{t("personal-assistants.refresh")}</Button>
      </span>
    ),
  };
  return { busy, run, note: failure ?? note, setNote };
}
