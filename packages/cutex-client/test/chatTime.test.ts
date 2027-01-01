import { describe, expect, it } from "vitest";
import { chatDurationParts, chatTimeBreaks, chatTimeDistance, chatTimeLabel } from "../src/chatTime";

const SYD = "Australia/Sydney";
// 2026-12-09 05:30 in Sydney (UTC+11).
const NOW = Date.UTC(2026, 11, 8, 18, 30);
const at = (y: number, mo: number, d: number, h: number, mi: number) => Date.UTC(y, mo - 1, d, h, mi) - 11 * 3600_000;
const zh = { locale: "zh-CN", timeZone: SYD, yesterday: "昨天" };
const en = { locale: "en", timeZone: SYD, yesterday: "Yesterday" };

describe("chatTimeLabel", () => {
  it("words the time by calendar distance in the owner's time zone", () => {
    expect(chatTimeLabel(at(2026, 12, 9, 5, 23), NOW, zh)).toBe("05:23");
    expect(chatTimeLabel(at(2026, 12, 9, 0, 5), NOW, zh)).toBe("00:05");
    expect(chatTimeLabel(at(2026, 12, 8, 23, 59), NOW, zh)).toBe("昨天 23:59");
    expect(chatTimeLabel(at(2026, 12, 8, 5, 23), NOW, en)).toBe("Yesterday 05:23");
    expect(chatTimeLabel(at(2026, 12, 3, 5, 23), NOW, zh)).toMatch(/^周[一二三四五六日] 05:23$/);
    expect(chatTimeLabel(at(2026, 12, 1, 5, 23), NOW, zh)).toBe("12月1日 05:23");
    expect(chatTimeLabel(at(2026, 12, 1, 5, 23), NOW, en)).toBe("Dec 1 05:23");
    expect(chatTimeLabel(at(2025, 12, 8, 5, 23), NOW, zh)).toBe("2025年12月8日 05:23");
  });

  it("uses the time zone for the day, not UTC", () => {
    // 2026-12-08 14:00 UTC is 01:00 on the 9th in Sydney: today there.
    expect(chatTimeDistance(Date.UTC(2026, 11, 8, 14, 0), NOW, SYD)).toBe("today");
    expect(chatTimeDistance(Date.UTC(2026, 11, 8, 14, 0), NOW, "UTC")).toBe("today");
    expect(chatTimeDistance(Date.UTC(2026, 11, 8, 12, 0), NOW, SYD)).toBe("yesterday");
  });
});

describe("chatTimeBreaks", () => {
  it("labels the first message and each one after a gap over five minutes", () => {
    const m = 60_000;
    const at = (...xs: (number | null)[]) => xs.map((x) => ({ at: x }));
    expect(chatTimeBreaks(at(0, 2 * m, 7 * m, 13 * m, 13 * m + 1))).toEqual([true, false, false, true, false]);
    expect(chatTimeBreaks([{ at: null }, { at: 0 }, { at: undefined }, { at: 6 * m }])).toEqual([false, true, false, true]);
  });

  it("measures the gap from where the previous turn ended", () => {
    const m = 60_000;
    // A turn that worked 10 minutes, then a reply 1 minute after it ended: no new label.
    expect(chatTimeBreaks([{ at: 0, end: 10 * m }, { at: 11 * m, end: 12 * m }, { at: 18 * m }])).toEqual([true, false, true]);
  });
});

describe("chatDurationParts", () => {
  it("splits seconds for words", () => {
    expect(chatDurationParts(23)).toEqual({ h: 0, m: 0, s: 23 });
    expect(chatDurationParts(90)).toEqual({ h: 0, m: 1, s: 30 });
    expect(chatDurationParts(7530)).toEqual({ h: 2, m: 5, s: 0 });
  });
});
