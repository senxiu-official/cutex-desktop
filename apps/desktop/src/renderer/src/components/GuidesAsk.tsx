import { useCallback, useRef } from "react";
import { useOnboardingInteraction } from "../lib/onboardingInteraction";
// 「要看引导和提示吗？」 (owner 2026-10-24, lib/guides): asked once per device, the first time any guide would show.
// 看 = go on (the guide that was about to show does); 全部跳过 = every live guide counts as seen (a second device). Used
// before the automatic onboarding (components/OnboardingDialog) and inside the first tip (components/FirstUseTips).
import { useI18n } from "../i18n";
import { answerGuides, skipAllGuides, useHostSkippedBefore } from "../lib/guides";
import { useTrackOverlay } from "../lib/openOverlays";
import { Button } from "./settings/Form";
import { LanguageStep } from "./LanguageChoice";
import { dialogPanel, dialogScrim } from "../lib/dialogShell";

/** Also cover a queued skip while this host is offline or hasn't advertised sync yet. */
export function GuideSkipScope() {
  const { t } = useI18n();
  return <p className="mt-1 text-meta text-muted">{t("onboarding.guide.skipScope")}</p>;
}

/** The question's two buttons (inline: inside a tip). */
export function GuidesAskButtons({ version, onSkip }: { version: string | null; onSkip?: () => void }) {
  const { t } = useI18n();
  // Skipped on another device before (cutex guides.preferences): 全部跳过 is the preselected answer.
  const skipFirst = useHostSkippedBefore();
  return (
    <div className="flex items-center gap-2" data-guides-preselected={skipFirst ? "skip" : "see"}>
      <span data-guides-answer="see">
        <Button primary={!skipFirst} onClick={answerGuides}>
          {t("onboarding.guide.ask.see")}
        </Button>
      </span>
      <span data-guides-answer="skip">
      <Button
        primary={skipFirst}
        onClick={() => {
          skipAllGuides(version);
          onSkip?.();
        }}
      >
        {t("onboarding.guide.ask.skipAll")}
      </Button>
      </span>
    </div>
  );
}

/**
 * Before the first automatic onboarding: a small card, not the flow, with the UI language (onboarding v3, owner
 * 2026-11-26: the first run keeps the question and the language; the rest is 开始使用 and 自定义桌面).
 */
export function GuidesAsk({ version }: { version: string | null }) {
  const { t } = useI18n();
  useTrackOverlay(true);
  const box = useRef<HTMLDivElement>(null);
  const skip = useCallback(() => skipAllGuides(version), [version]);
  useOnboardingInteraction(box, skip);
  return (
    <div {...dialogScrim()}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal aria-label={t("onboarding.guide.ask.title")} data-guides-ask="" className={dialogPanel({ width: null, className: "flex w-[34rem] flex-col p-6" })}>
        <h2 className="text-display text-foreground">{t("onboarding.guide.ask.title")}</h2>
        <p className="mt-2 whitespace-pre-line text-ui text-muted">{t("onboarding.guide.ask.body")}</p>
        <div className="mt-4 flex flex-col" data-guides-language="">
          <h3 className="text-ui font-semibold text-foreground">{t("onboarding.language.title")}</h3>
          <LanguageStep />
        </div>
        <GuideSkipScope />
        <div className="mt-5 flex justify-end">
          <GuidesAskButtons version={version} />
        </div>
      </div>
    </div>
  );
}
