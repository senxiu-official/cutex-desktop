// The conversation header's runtime mark (owner 2026-12-05; lib/runtimeMark): one coloured logo, no words, its tooltip
// only the runtime's name. A fixed 14 px box, so the header never shifts when it loads or changes (the title-bar
// flicker fix of the same day measures fixed widths).
import type { SessionResource } from "@cutex-desktop/protocol";
import { ICONS } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";
import { runtimeMarkOf } from "../lib/runtimeMark";

const SIZE = 14;

export function RuntimeMark({ session }: { session: SessionResource }) {
  const { locale } = useI18n();
  const mark = runtimeMarkOf(session, locale);
  const Neutral = ICONS.runtime;
  return (
    <span
      data-conv-item="runtime"
      data-runtime={mark.runtime ?? "unknown"}
      role="img"
      aria-label={mark.name}
      data-tip={mark.name}
      className={`flex shrink-0 items-center justify-center ${mark.svg ? "text-foreground" : "text-subtle"}`}
      style={{ width: SIZE, height: SIZE, fontSize: SIZE }}
      {...(mark.svg ? { dangerouslySetInnerHTML: { __html: mark.svg } } : {})}
    >
      {mark.svg ? undefined : <Neutral size={SIZE} />}
    </span>
  );
}
