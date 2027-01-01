// The text body of an artifact preview: a Markdown document rendered with the chat renderer (same
// sanitising: raw HTML is not rendered, no scripts; only a known producer gives a base to relative
// links / images) unless `code` (「源代码」), any other text as a fenced code block.
import { Markdown } from "../../components/Markdown";
import { fence, type PreviewKind } from "./model";

export function TextPreview({ kind, text, lang, code = false, relativeFiles = false }: { kind: PreviewKind; text: string; /** Fence language for non-Markdown text. */ lang: string; code?: boolean; relativeFiles?: boolean }) {
  if (kind === "markdown" && !code) return <Markdown document relativeFiles={relativeFiles} fileReads="scoped" text={text} />;
  return <Markdown relativeFiles={relativeFiles} text={fence(text, kind === "markdown" ? "markdown" : lang)} uncappedCode />;
}
