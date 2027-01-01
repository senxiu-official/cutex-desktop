// Slot reference for theme authors, made from the registry (never written by hand, so it cannot drift): one table per
// area, with kind, design size, 9-slice insets and fallback. cutex-mobile's test writes docs/design/theme-slots.md;
// Waveline's writes its own slots' page the same way.
import { THEME_TOKENS } from "./manifest";
import type { SlotDef } from "./slots";

const VALUE_FIELDS: [string, string, string][] = [
  ["image", "paint, icon, image", "a file in the pack (png / webp / jpg / gif / svg)"],
  ["color", "paint", "a colour under (or instead of) the picture"],
  ["textColor", "paint, text", "the colour of the words on it"],
  ["fit", "paint", "`cover` · `contain` · `tile` · `stretch` · `nine` (9-slice by `nine`)"],
  ["nine", "paint", "`{top, right, bottom, left}`: the 9-slice insets in source px, 0–512"],
  ["scale", "paint", "1–4: source px per CSS px for `nine` (3x art: 3). The border is drawn `nine / scale` px wide, so the art stays sharp"],
  ["outset", "paint", "px 0–64, a number or `{top, right, bottom, left}`: the picture reaches this far outside the element (a character peeking over a bubble). The element, its padding and its text do not move; a side left out is 0. An ancestor with `overflow: hidden` (a clipped list or card) cuts off what reaches past it"],
  ["focus", "paint", "`[x, y]`, 0–1: the point kept in view (cover / contain)"],
  ["dim", "paint", "0–0.9: black over the picture"],
  ["blur", "paint", "px 0–24"],
  ["fadeIn", "paint", "ms 0–1000: the picture fades in when it appears (a chat background on entering a chat); off under reduced motion. It plays again whenever the theme stylesheet is put in again (choosing or re-applying the theme, a preview), not only when the element appears"],
  ["listOpacity", "paint (page backgrounds)", "0.2–1: how opaque the lists, rows and header on that page are. A page whose slot falls back to this one takes it too"],
  ["tint", "icon", "`auto` (an SVG tinted like text) · `mask` · `none`"],
  ["iconSize", "slots with option `iconSize`", "px 20–72: the size of the slot's icons (the tab bar)"],
  ["labels", "slots with option `labels`", "`false`: icons only, no words under them (the tab bar)"],
];

const KIND: Record<SlotDef["kind"], string> = { paint: "paint（颜色 / 图片 / 9 宫格，可带文字颜色）", icon: "icon（图标）", image: "image（图片）", text: "text（只有文字颜色）" };

export function slotDocMarkdown(title: string, intro: string, defs: readonly Omit<SlotDef, "owner">[], withTokens = false): string {
  const out = [`# ${title}`, "", intro, "", "_Generated from the slot registry — do not edit by hand._", ""];
  if (withTokens) {
    out.push("## Colour tokens", "", "`tokens.light` / `tokens.dark` in theme.json. Each platform maps them onto its own variables; the owner's own accent, bubble colours and font still win.", "", THEME_TOKENS.map((t) => `\`${t}\``).join(" · "), "");
    out.push("## Slot kinds", "", ...Object.values(KIND).map((k) => `- ${k}`), "");
    out.push(
      "## Slot value fields", "",
      "A slot's value in `slots` (or one per mode: `{ \"light\": …, \"dark\": … }`). Fields the slot's kind does not use are ignored; a number out of range is an error.", "",
      "| field | kinds | value |", "|---|---|---|",
      ...VALUE_FIELDS.map(([f, k, v]) => `| \`${f}\` | ${k} | ${v} |`), "",
    );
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
      out.push(`| \`${d.id}\` | ${d.kind} | ${size} | ${nine} | ${d.fallback ? `\`${d.fallback}\`` : ""} | ${d.note.replace(/\|/g, "\|")}${d.options?.length ? `（选项：${d.options.map((o) => `\`${o}\``).join("、")}）` : ""} |`);
    }
    out.push("");
  }
  return out.join("\n");
}
