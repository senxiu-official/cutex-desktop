import { useEffect, useMemo, useState } from "react";
import type { MentionNameMatch } from "@cutex-desktop/cutex-client/mentions";
import { loadPinyin, pinyinNow, pinyinUnits, type PinyinLib, type PinyinUnit } from "./pinyin";

/** Keep reachable query offsets instead of enumerating every spelling of a polyphonic name. */
function matchesFrom(units: readonly PinyinUnit[], start: number, token: string): boolean {
  let offsets = new Set([0]);
  let usedHan = false;
  for (let i = start; i < units.length; i++) {
    const unit = units[i]!;
    usedHan ||= unit.zh;
    const next = new Set<number>();
    for (const offset of offsets) {
      const rest = token.slice(offset);
      for (const reading of unit.syl) {
        if (reading[0] !== rest[0]) continue;
        if (usedHan && reading.startsWith(rest)) return true;
        if (rest.startsWith(reading)) next.add(offset + reading.length);
        if (unit.zh) next.add(offset + 1);
      }
    }
    if (!next.size) return false;
    offsets = next;
  }
  return false;
}

export function mentionPinyinPrefix(query: string, lib: PinyinLib): MentionNameMatch {
  const token = query.toLowerCase().replace(/[-_.]/g, "");
  return name => {
    const units = pinyinUnits(name, lib);
    if (!units || !token) return false;
    return units.some((unit, index) => {
      const before = name[unit.at - 1];
      return (index === 0 || before === "-" || before === "_") && matchesFrom(units, index, token);
    });
  };
}

export function useMentionPinyin(query: string): MentionNameMatch | undefined {
  const [lib, setLib] = useState(pinyinNow);
  const enabled = /[a-z]/i.test(query) && /^[a-z0-9_.-]+$/i.test(query);
  useEffect(() => {
    if (lib) return;
    let live = true;
    const start = () => {
      void loadPinyin().then(value => { if (live) setLib(value); });
    };
    // A query arriving before the idle callback starts the same import immediately.
    if (enabled) start();
    else if (typeof requestIdleCallback === "function") {
      const idle = requestIdleCallback(start);
      return () => { live = false; cancelIdleCallback(idle); };
    }
    return () => { live = false; };
  }, [enabled, lib]);
  return useMemo(() => enabled && lib ? mentionPinyinPrefix(query, lib) : undefined, [enabled, lib, query]);
}
