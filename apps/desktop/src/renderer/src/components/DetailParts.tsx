// A row's detail line from parts that may be nodes (a project or Profile with its icon, docs/ui/identity.md), joined
// with 「 · 」 as the text lines were; empty parts are left out.
import { Fragment, type ReactNode } from "react";

export function DetailParts({ parts }: { parts: readonly ReactNode[] }) {
  const shown = parts.filter((p) => p !== null && p !== undefined && p !== false && p !== "");
  return <>{shown.map((p, i) => <Fragment key={i}>{i > 0 && " · "}{p}</Fragment>)}</>;
}
