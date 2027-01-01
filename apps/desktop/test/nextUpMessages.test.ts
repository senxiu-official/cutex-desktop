// The Next Up registry's words as catalog entries (locale audit 2026-12-14): every registry text has a key, zh-CN / en
// carry the registry's words, Traditional Chinese comes from the generator, and other locales can override the messages.
import { describe, expect, it } from "vitest";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { en } from "../src/renderer/src/i18n/en";
import { zhHantTW } from "../src/renderer/src/i18n/zh-Hant-TW";
import { deDE } from "../src/renderer/src/i18n/de-DE";
import { esES } from "../src/renderer/src/i18n/es-ES";
import { frFR } from "../src/renderer/src/i18n/fr-FR";
import { jaJP } from "../src/renderer/src/i18n/ja-JP";
import { NEXT_UP_TOASTS, en as nextUpEn, nextUpKey, zhCN as nextUpZh } from "../src/renderer/src/lib/inputLedger/nextUpMessages";
import { REFUSAL_TEXT } from "../src/renderer/src/lib/inputLedger/actionResult";
import {
  DISABLED_REASONS, LOCAL_HIDE_FAILED, NEXT_UP_DETAILS, NEXT_UP_EFFECTS, NEXT_UP_PANEL_CONTROLS, NEXT_UP_STATES, type Text,
} from "../src/renderer/src/lib/inputLedger/nextUpRegistry";

const texts = (value: unknown): Text[] => {
  if (value && typeof value === "object" && typeof (value as Text).zh === "string" && typeof (value as Text).en === "string") return [value as Text];
  return value && typeof value === "object" ? Object.values(value).flatMap(texts) : [];
};

describe("Next Up words in the catalogs", () => {
  const all = texts([NEXT_UP_STATES, NEXT_UP_EFFECTS, NEXT_UP_PANEL_CONTROLS, NEXT_UP_DETAILS, DISABLED_REASONS, LOCAL_HIDE_FAILED, REFUSAL_TEXT, NEXT_UP_TOASTS]);

  it("every registry text has a key whose zh-CN / en entries are the registry's words", () => {
    expect(all.length).toBeGreaterThan(90);
    for (const text of all) {
      const key = nextUpKey(text)!;
      expect(key, text.en).toMatch(/^nextUp\.text\./);
      expect(zhCN[key]).toBe(text.zh);
      expect(en[key]).toBe(text.en);
    }
    expect(Object.keys(nextUpZh).sort()).toEqual(Object.keys(nextUpEn).sort());
  });

  it("keys are stable table paths", () => {
    expect(nextUpKey(NEXT_UP_EFFECTS.hold.label)).toBe("nextUp.text.effect.hold.label");
    expect(nextUpKey(NEXT_UP_STATES.afterWork.info)).toBe("nextUp.text.state.afterWork.info");
    expect(nextUpKey(NEXT_UP_PANEL_CONTROLS.legacyPausedQueue.buttons[1])).toBe("nextUp.text.panel.legacyPausedQueue.buttons.1");
    expect(nextUpKey(NEXT_UP_DETAILS.stalled)).toBe("nextUp.text.detail.stalled");
    expect(nextUpKey({ zh: "其他", en: "Other" })).toBeUndefined();
  });

  it("uses localized control and wait text in the translated catalogs", () => {
    expect(zhHantTW["nextUp.text.effect.hold.label"]).toBe("暫緩這條");
    expect(zhHantTW["nextUp.text.detail.stalled"]).toBe("已等 {n} 分鐘");
    for (const catalog of [deDE, frFR, esES, jaJP]) {
      const hold = catalog["nextUp.text.effect.hold.label"];
      const stalled = catalog["nextUp.text.detail.stalled"];
      expect(hold).toBeTruthy();
      expect(hold).not.toBe(en["nextUp.text.effect.hold.label"]);
      expect(stalled).toContain("{n}");
      expect(stalled).not.toBe(en["nextUp.text.detail.stalled"]);
    }
  });
});
