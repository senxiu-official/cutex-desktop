import { useEffect, useRef, useState } from "react";
import { bridge } from "../bridge";
import { useI18n } from "../i18n";

export function useAppearanceSelection() {
  const { t } = useI18n();
  const revision = useRef(0);
  const [state, setState] = useState<"loading" | "failed" | null>(null);
  useEffect(() => () => { revision.current++; }, []);
  const choose = (id: string | null, apply: () => void) => {
    const current = ++revision.current;
    if (!id || !bridge?.shell?.ensureAppearance) {
      setState(null);
      apply();
      return;
    }
    setState("loading");
    void bridge.shell.ensureAppearance(id).then(() => {
      if (current !== revision.current) return;
      setState(null);
      apply();
    }, () => {
      if (current === revision.current) setState("failed");
    });
  };
  const status = state === "loading" ? t("appearance.assetLoading") : state === "failed" ? t("appearance.assetFailed") : null;
  return { choose, status };
}
