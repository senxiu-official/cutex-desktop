// The body of a row's hover card (lib/hoverCard, owner 2026-12-02): a head line (who · state), a title, the first lines
// of a long text (lib/briefPreview) and one way on — 展开全部 when the text was cut, else 展开详情 — that opens the row.
// `mono`: a command or code — monospace, its lines as they are (cut by lines). HoverText: a line of text that shows the
// rest of itself in the card (in place of a native `title`), only when it is cut off or the card says more than the line.
import type { HTMLAttributes, ReactNode } from "react";
import { useI18n } from "../i18n";
import { briefPreview } from "../lib/briefPreview";
import { useHoverCard } from "../lib/hoverCard";
import { JsonSection } from "./JsonPreview";

export function HoverPreview({ head, title, text, sections, mono = false, onOpen, testId }: { head?: ReactNode; title?: string | null; text?: string | null; /** Titled parts after the text (a tool call's arguments / result): structured when JSON (components/JsonPreview). */ sections?: readonly { label: string; value: unknown }[]; mono?: boolean; /** Opens the row (its expanded body shows everything). */ onOpen?(): void; testId?: string }) {
  const { t } = useI18n();
  const preview = briefPreview(text, { raw: mono });
  const parts = sections?.filter((p) => p.value !== null && p.value !== undefined && p.value !== "") ?? [];
  return (
    <div className="flex flex-col gap-2" data-hover-preview={testId ?? ""}>
      {head && <div className="flex min-w-0 items-center gap-2">{head}</div>}
      {title && <p className="text-sm font-medium break-words text-foreground" data-hover-preview-title="">{title}</p>}
      {preview.text && <p className={`line-clamp-8 break-words whitespace-pre-wrap text-muted ${mono ? "font-mono text-caption" : ""}`} data-hover-preview-text="">{preview.text}</p>}
      {parts.length > 0 && (
        <div className="flex max-h-64 min-w-0 flex-col gap-2 overflow-y-auto" data-hover-preview-sections="">
          {parts.map((p) => <JsonSection key={p.label} label={p.label} value={p.value} />)}
        </div>
      )}
      {onOpen && (
        <button type="button" className="self-start text-accent hover:underline" data-hover-preview-open="" onClick={onOpen}>
          {t(preview.cut || parts.length ? "delegation.hover.showAll" : "delegation.hover.open")}
        </button>
      )}
    </div>
  );
}

/** A cut-off line whose full text opens in the hover card (not an OS tooltip). `text` null: no card. */
export function HoverText({ text, mono = false, as: Tag = "span", includeDescendantClipping = false, children, ...rest }: { text: string | null | undefined; mono?: boolean; as?: "span" | "code"; includeDescendantClipping?: boolean; children?: ReactNode } & HTMLAttributes<HTMLElement> & { [data: `data-${string}`]: string | undefined }) {
  const [anchor, card] = useHoverCard(() => <HoverPreview text={text} mono={mono} />, {
    disabled: !text,
    shouldOpen: (el) => el.scrollWidth > el.clientWidth + 1
      || (el.textContent ?? "").replace(/^[\s·]+/, "").trim() !== (text ?? "").trim()
      || (includeDescendantClipping && Array.from(el.querySelectorAll(".truncate")).some(child => child.scrollWidth > child.clientWidth + 1)),
  });
  return (
    <>
      <Tag {...rest} {...anchor} data-hover-text="">
        {children}
      </Tag>
      {card}
    </>
  );
}
