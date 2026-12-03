// Slot reference for theme authors, made from the registry (never written by hand, so it cannot drift): one table per
// area, with kind, design size, 9-slice insets and fallback. cutex-mobile's test writes docs/design/theme-slots.md;
// Waveline's writes its own slots' page the same way.
import { THEME_TOKENS } from "./manifest";
import type { SlotDef } from "./slots";

const KIND: Record<SlotDef["kind"], string> = { paint: "paint（颜色 / 图片 / 9 宫格，可带文字颜色）", icon: "icon（图标）", image: "image（图片）", text: "text（只有文字颜色）" };

export function slotDocMarkdown(title: string, intro: string, defs: readonly Omit<SlotDef, "owner">[], withTokens = false): string {
  const out = [`# ${title}`, "", intro, "", "_Generated from the slot registry — do not edit by hand._", ""];
  if (withTokens) {
    out.push("## Colour tokens", "", "`tokens.light` / `tokens.dark` in theme.json. Each platform maps them onto its own variables; the owner's own accent, bubble colours and font still win.", "", THEME_TOKENS.map((t) => `\`${t}\``).join(" · "), "");
    out.push("## Slot kinds", "", ...Object.values(KIND).map((k) => `- ${k}`), "");
  }
  const areas = new Map<string, Omit<SlotDef, "owner">[]>();
  for (const d of [...defs].sort((a, b) => a.id.localeCompare(b.id))) {
    const area = d.id.split(".")[0]!;
    areas.set(area, [...(areas.get(area) ?? []), d]);
  }
  for (const [area, list] of areas) {
    out.push(`## ${area}`, "", "| id | kind | size | 9-slice | falls back to | where |", "|---|---|---|---|---|---|");
    for (const d of list) {
      const size = d.size ? `${d.size.w}×${d.size.h}` : "";
      const nine = d.nine ? `${d.nine.top} ${d.nine.right} ${d.nine.bottom} ${d.nine.left}` : "";
      out.push(`| \`${d.id}\` | ${d.kind} | ${size} | ${nine} | ${d.fallback ? `\`${d.fallback}\`` : ""} | ${d.note.replace(/\|/g, "\|")} |`);
    }
    out.push("");
  }
  return out.join("\n");
}
