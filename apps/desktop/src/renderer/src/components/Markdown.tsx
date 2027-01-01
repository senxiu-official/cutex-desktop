// Agent message rendering via streamdown (as in ZCode's ai-elements/message.tsx).
// Streaming mode only while the message is still streaming: ZCode hit React #185 (max update depth)
// with long completed messages in streaming mode, so completed messages render static.
// File and image paths are links. Reading them, including resolving ~, requires an owner action.
// `cutex:<kind>/<key>` links / images (v1.7, docs/desktop-modules.md §19.6) become ref chips
// (components/CutexLink.tsx) when a module provides that kind; core never names one.
// Fenced code blocks of a live agent reply (CodeBlockScope, from Timeline.tsx) carry the modules'
// `timeline.codeBlockAction` items after Copy / Download (v1.14, §22); everywhere else they are
// streamdown's own blocks, unchanged.
import { openModifiers, type OpenModifiers } from "../lib/openModifiers";
import { cjk } from "@streamdown/cjk";
import { code as shikiCode } from "@streamdown/code";
import { boundedCodePlugin, plainCode } from "../lib/codeHighlightLimit";
import { createContext, memo, useCallback, useContext, useMemo, useRef, useState, type AnchorHTMLAttributes, type ComponentType, type CSSProperties, type HTMLAttributes, type ImgHTMLAttributes, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { rehypeFontRuns } from "../lib/rehypeFontRuns";
import { rehypeCallouts } from "../lib/markdownCallouts";
import { MarkdownCallout } from "./MarkdownCallout";
import { createHastCachePlugin } from "../lib/markdownCache";
import { createBlockParser, withoutPartialFence } from "../lib/markdownBlocks";
import { PreserveTextSelection } from "./PreserveTextSelection";
import { useDevicePixelRatio } from "../lib/pixelRatio";
import { Image as ImageIcon } from "lucide-react";
import { type CodeHighlighterPlugin, defaultComponents, defaultRehypePlugins, Streamdown } from "streamdown";
import { baseName, escapeFileHref, HOST_FILE_READ_FEATURE, unescapeFileHref, writtenWindowsPath } from "../lib/workspace";
import { authoredFile } from "../lib/authoredFile";
import { useHostPlatform } from "../lib/codeBlockActions";
import { LOCAL_HOST_ID } from "../../../shared/hosts";
import { useApp } from "../store";
import { convFeaturesOf, convNotify, useConvHost, useConvSession, useConvScope, useConvWorkspace } from "../lib/conversationScope";
import { useSelectionMenu } from "../lib/useSelectionMenu";
import { offerPathEntries, pathEntriesAt, usePathPlace } from "../lib/pathMenu";
import { api } from "../bridge";
import { useI18n } from "../i18n";
import { contextMenu, type MenuEntry } from "../lib/contextMenu";
import { copyText, fileMenu, outsideFileMenu } from "../lib/menus";
import { fileKind, type FileKind } from "../lib/fileKinds";
import { FILE_KIND_ICON } from "../lib/fileKindIcons";
import { useUiPrefs } from "../lib/prefs";
import { MarkdownTableToggles } from "./MarkdownTableToggles";
import { escapeCutexHref, parseCutexLink, unescapeCutexHref } from "../lib/cutexLinks";
import { CutexImage, CutexLink } from "./CutexLink";
import { parseAgentMention } from "@cutex-desktop/cutex-client/mentions";
import { AgentMentionChip } from "./AgentMentionChip";
import { openAgentInScope } from "../lib/scopedAgentOpen";
import { CodeBlockScope, fenceLanguage } from "../lib/codeBlockScope";
import { ReplyCodeBlock } from "./ReplyCodeBlock";
import { useStreamdownTranslations } from "../lib/streamdownTranslations";
import { endsInOpenDisplayBracket, mathKindOf, remarkMarkdownMath } from "../lib/markdownMath";
import { restoreWindowsText, type HastNode } from "../lib/markdownPathText";
import { preloadKatex } from "../lib/katexRender";
import { MathNode } from "./MathNode";
import { MarkdownOpenSource } from "../lib/markdownOpenSource";
import { codexPageLinkTitles, withoutPartialCodexPage } from "@cutex-desktop/cutex-client/codexPages";
import { CODEX_PAGE_TAG, CodexPageLinkTitles, rehypeCodexPages } from "../lib/codexPagesMarkdown";
import { CodexPageCard } from "./CodexPageCard";

// Markdown math (lib/markdownMath.ts → components/MathNode.tsx): the parser goes in streamdown's math slot (after
// the CJK plugins); KaTeX renders in MarkdownCode, so the slot's rehype step is empty. A streaming reply's
// parser leaves an opener without its closer at the end of the text as plain source (pending).
const mathPlugin = (streaming: boolean) => ({ name: "katex" as const, type: "math" as const, remarkPlugin: [remarkMarkdownMath, { streaming }] as [typeof remarkMarkdownMath, { streaming: boolean }], rehypePlugin: () => undefined });
// Shiki runs on this thread: blocks too large or with too long a line for it stay plain (lib/codeHighlightLimit).
const code = boundedCodePlugin<CodeHighlighterPlugin>(shikiCode, plainCode);
const shikiTheme: ReturnType<CodeHighlighterPlugin["getThemes"]> = ["github-light", "github-dark"];
const plugins = { cjk, code, math: mathPlugin(false) };
const streamingPlugins = { cjk, code, math: mathPlugin(true) };
// remend would close an unfinished `$$` while it streams, typesetting half a formula: math waits for its own closer.
// Nor is the `[` of an unfinished `\[` formula a link to complete (lib/markdownMath endsInOpenDisplayBracket).
const remendOptions = { katex: false, inlineKatex: false };
const remendOptionsInMath = { ...remendOptions, links: false, images: false };
preloadKatex();
// Default rehype plugins minus `harden`: with no defaultOrigin it blocks relative hrefs, which are
// exactly our workspace file links. Link safety is enforced in `FileAwareLink` instead.
// `D:/x`, `file:///x` and `README.md:12` would lose their href (or an image its src) in `sanitize`
// (unknown "protocol"): carry them through it escaped (see `escapeFileHref`), right before it.
// A Windows path keeps the backslashes it was written with (lib/workspace writtenWindowsPath): read back from the
// node's markdown source, which CommonMark's escapes would otherwise change (`me\.cutex` → `me.cutex`). Paths in
// plain prose likewise (lib/markdownPathText).

function escapeFileHrefs() {
  let source = "";
  const walk = (node: HastNode) => {
    if (node.type === "text") return restoreWindowsText(node, source);
    // Code spans / blocks and math (a `code` element) keep every backslash already.
    if (node.type === "element" && (node.tagName === "code" || node.tagName === "pre")) return;
    const attr = node.type === "element" ? (node.tagName === "a" ? "href" : node.tagName === "img" ? "src" : null) : null;
    const parsed = attr ? node.properties?.[attr] : undefined;
    if (attr && typeof parsed === "string") {
      const { start, end } = node.position ?? {};
      const written = start?.offset !== undefined && end?.offset !== undefined ? writtenWindowsPath(source.slice(start.offset, end.offset), parsed) : null;
      const value = written ?? parsed;
      const escaped = escapeCutexHref(value) ?? escapeFileHref(value);
      if (escaped || written) node.properties![attr] = escaped ?? value;
    }
    node.children?.forEach(walk);
  };
  return (tree: HastNode, file: { value?: unknown }) => {
    source = typeof file?.value === "string" ? file.value : "";
    walk(tree);
  };
}
const rehypePlugins = [
  ...Object.entries(defaultRehypePlugins)
    .filter(([name]) => name !== "harden")
    .flatMap(([name, plugin]) => (name === "sanitize" ? [escapeFileHrefs, plugin] : [plugin])),
  rehypeCallouts,
  // Codex page marker lines → title cards (before font runs: the marker text is the element's child).
  rehypeCodexPages,
  rehypeFontRuns,
];
// Completed messages: the same list plus the cross-mount hast cache (lib/markdownCache), last, so a
// remount (switching back to a session) skips the parse. Never while streaming: the text changes.
const staticRehypePlugins = [...rehypePlugins, createHastCachePlugin()];
const SAFE_EXTERNAL = /^(https?:|mailto:)/i;

/**
 * A file link rendered without a navigable href (the click is ours; middle-click / drag can never
 * hand a path or a disguised URL to the browser), still focusable and Enter-activated.
 */
function FileChip({ title, dotted, kind, onActivate, onContextMenu, children }: { title: string; dotted?: boolean; kind: FileKind; onActivate(el: HTMLElement, mods?: OpenModifiers): void; onContextMenu(e: ReactMouseEvent): void; children: ReactNode }) {
  const Icon = FILE_KIND_ICON[kind];
  return (
    <a
      role="link"
      tabIndex={0}
      title={title}
      className={`cursor-pointer text-accent hover:underline ${dotted ? "underline decoration-dotted underline-offset-2" : ""}`}
      onContextMenu={onContextMenu}
      onClick={(e) => {
        e.preventDefault();
        onActivate(e.currentTarget, openModifiers(e));
      }}
      onAuxClick={(e) => {
        if (e.button !== 1) return;
        e.preventDefault();
        onActivate(e.currentTarget, openModifiers(e));
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        onActivate(e.currentTarget, openModifiers(e));
      }}
    >
      <Icon aria-hidden size="1em" strokeWidth={1.75} className="mr-[0.2em] inline-block shrink-0 align-[-0.125em] opacity-80" />
      {children}
    </a>
  );
}

/** A markdown href / src that points at a file on the agent's host, with what a click does. */
interface FileLink {
  /** The path as written (decides the icon). */
  path: string;
  title: string;
  dotted: boolean;
  /** Click / Enter; `mods` = Ctrl/⌘ / middle click (lib/openModifiers): a new kept tab, background unless Shift. */
  activate(el: HTMLElement, mods?: OpenModifiers): void;
  menu(): MenuEntry[];
}

/**
 * false inside a document read on its own whose relative paths have no base here (an artifact: the
 * store serves only the artifact itself, not files next to its source). Relative links / images then
 * render as inert text / an image placeholder instead of resolving against the open agent's workspace.
 */
const RelativeFiles = createContext(true);
/**
 * All modes defer filesystem access until the owner chooses a path. "scoped" also defers
 * cutex: reference lookups and thumbnails (an agent's memo or delegation result).
 */
export type MarkdownFileReads = "auto" | "scoped";
const FileReads = createContext<MarkdownFileReads>("auto");
/**
 * How links that point into a host behave, for every Markdown below the provider (nested ones too, e.g. a work
 * group's). "default": as described above (file chips, `cutex:` look-ups, right-click menus). "inert": a client
 * with no host file access (the iPad conversation): workspace / host file links and local image paths render as
 * plain text, `cutex:` links, images and agent mentions as their text; nothing is looked up through hostApi and
 * nothing opens on click. External http(s) links and data: images are unchanged.
 */
export type MarkdownLinkPolicy = "default" | "inert";
export const MarkdownLinkPolicyContext = createContext<MarkdownLinkPolicy>("default");
const ABSOLUTE_PATH = /^(?:[a-zA-Z]:[\\/]|[\\/]|~(?=$|[\\/]))/;

function useFileLink(href: string | undefined): FileLink | null {
  const inert = useContext(MarkdownLinkPolicyContext) === "inert";
  const relativeFiles = useContext(RelativeFiles);
  const explicit = useContext(MarkdownOpenSource);
  const { scope, root } = useConvWorkspace();
  const conv = useConvScope();
  const hostRead = useApp((s) => convFeaturesOf(conv, s).has(HOST_FILE_READ_FEATURE));
  const hostId = useConvHost();
  const sessionId = useConvSession();
  const platform = useHostPlatform(hostId);
  const { t } = useI18n();
  if (!href || inert) return null;
  const source = explicit ?? { hostId, sessionId };
  const target = authoredFile(href, { scope, root, hostRead, platform, source });
  if (!target || (!relativeFiles && !ABSOLUTE_PATH.test(target.ref.path))) return null;
  const { ref, rel, open, available } = target;
  const shown = rel ?? ref.abs ?? ref.path;
  const title = ref.line ? `${shown}:${ref.line}` : shown;
  return {
    path: ref.path, title, dotted: !available,
    activate: (_el, mods) => void open(mods),
    menu: () => rel
      ? fileMenu(rel, root, t, { hostId, source, line: ref.line })
      : outsideFileMenu(ref, title, hostId !== LOCAL_HOST_ID, t, available ? () => open() : null, hostId),
  };
}

/** A host path already supplied as structured data, e.g. an artifact's original source. */
export function AuthoredFileLink({ path }: { path: string }) {
  const link = useFileLink(path);
  if (!link) return <>{path}</>;
  return <FileChip title={link.title} dotted={link.dotted} kind={fileKind(link.path)} onContextMenu={contextMenu(link.menu)} onActivate={link.activate}>{path}</FileChip>;
}

function FileAwareLink({ href: rawHref, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { node?: unknown }) {
  const { t } = useI18n();
  const href = rawHref ? unescapeFileHref(rawHref) : rawHref;
  const link = useFileLink(href);
  delete (rest as { node?: unknown }).node;
  if (link) {
    return (
      <FileChip title={link.title} dotted={link.dotted} kind={fileKind(link.path)} onContextMenu={contextMenu(link.menu)} onActivate={link.activate}>
        {children}
      </FileChip>
    );
  }
  if (!href || !SAFE_EXTERNAL.test(href)) return <span title={href}>{children}</span>;
  return (
    <a
      {...rest}
      href={href}
      target="_blank"
      rel="noreferrer"
      className="text-accent hover:underline"
      onContextMenu={contextMenu(() => [
        { label: t("menu.openLink"), onSelect: () => void api.openExternal(href) },
        { label: t("menu.copyLink"), onSelect: () => copyText(href) },
      ])}
    >
      {children}
    </a>
  );
}

/**
 * `![alt](path)`: a host / workspace image shows as an icon link named by its
 * alt text. Remote images are never fetched (the CSP blocks them anyway): they become a link.
 */
function FileAwareImage({ src: rawSrc, alt }: ImgHTMLAttributes<HTMLImageElement> & { node?: unknown }) {
  const { t } = useI18n();
  const src = typeof rawSrc === "string" ? unescapeFileHref(rawSrc) : undefined;
  const relativeFiles = useContext(RelativeFiles);
  const inert = useContext(MarkdownLinkPolicyContext) === "inert";
  const link = useFileLink(src);
  if (link) {
    const label = alt?.trim() || baseName(link.path);
    return (
      <FileChip title={link.title} dotted={link.dotted} kind={fileKind(link.path)} onContextMenu={contextMenu(link.menu)} onActivate={link.activate}>
        {label}
      </FileChip>
    );
  }
  if (src && /^https?:/i.test(src)) {
    return (
      <a
        href={src}
        target="_blank"
        rel="noreferrer"
        title={src}
        className="text-accent hover:underline"
        onContextMenu={contextMenu(() => [
          { label: t("menu.openLink"), onSelect: () => void api.openExternal(src) },
          { label: t("menu.copyLink"), onSelect: () => copyText(src) },
        ])}
      >
        <ImageIcon aria-hidden size="1em" strokeWidth={1.75} className="mr-[0.2em] inline-block align-[-0.125em] opacity-80" />
        {alt?.trim() || src}
      </a>
    );
  }
  // Inert (MarkdownLinkPolicy): a local image path is its alt text (else the path), never fetched.
  if (inert && src && !/^data:/i.test(src)) return <span title={src}>{alt?.trim() || src}</span>;
  // A relative image in a document without a base (RelativeFiles): a placeholder with its alt text.
  if (!relativeFiles && src && !/^data:/i.test(src))
    return (
      <span title={src} className="inline-flex items-center gap-1 rounded border border-dashed border-border px-1.5 py-0.5 text-[0.9em] text-subtle">
        <ImageIcon aria-hidden size="1em" strokeWidth={1.75} className="shrink-0 opacity-80" />
        {alt?.trim() || baseName(src)}
      </span>
    );
  // data: images and the like: allowed by the CSP, rendered as-is but bounded.
  if (src && /^data:image\/(png|jpeg|gif|webp|bmp);base64,/i.test(src)) return <img src={src} alt={alt ?? ""} className="my-1.5 block h-auto max-w-[min(100%,320px)] rounded-md border border-border" />;
  return <span title={src}>{alt}</span>;
}

/** `cutex:<kind>/<key>` (v1.7, §19.6) first: a separate component, so hooks never mix between the two. */
function MarkdownLink(props: AnchorHTMLAttributes<HTMLAnchorElement> & { node?: unknown }) {
  const scoped = useContext(FileReads) === "scoped";
  const inert = useContext(MarkdownLinkPolicyContext) === "inert";
  const { t } = useI18n();
  const conv = useConvScope();
  // Scoped: an agent of a host outside the device scope is not opened (that would widen the scope); the owner is told.
  const scopedOpen = (id: string, hostId: string) => {
    if (!openAgentInScope(id, hostId)) convNotify(conv, t("gutter.unavailable", { reason: t("gutter.reason.host-changed") }), "error");
  };
  const href = unescapeCutexHref(props.href);
  const target = href ? parseCutexLink(href) : null;
  if (href && target && inert) return <span title={href}>{props.children}</span>;
  if (href && target?.kind === "agent") {
    const mention = parseAgentMention(href);
    const text = typeof props.children === "string" ? props.children.replace(/^@/, "") : "";
    // `[@name@host](cutex:agent/<id>@host)`: the chip shows the name; the id picks the agent, the host is its address.
    const label = (mention?.host && text.endsWith(`@${mention.host}`) ? text.slice(0, -mention.host.length - 1) : text) || (mention?.id ?? "");
    return mention ? <AgentMentionChip id={mention.id} name={label} host={mention.host} instanceId={mention.instanceId} hostId={conv?.hostId} onOpen={scoped ? scopedOpen : undefined} /> : <span>{props.children}</span>;
  }
  if (href && target) return <CutexLink href={href} target={target} plain={scoped}>{props.children}</CutexLink>;
  return <FileAwareLink {...props} />;
}

function MarkdownImage(props: ImgHTMLAttributes<HTMLImageElement> & { node?: unknown }) {
  const scoped = useContext(FileReads) === "scoped";
  const inert = useContext(MarkdownLinkPolicyContext) === "inert";
  const src = unescapeCutexHref(typeof props.src === "string" ? props.src : null);
  const target = src ? parseCutexLink(src) : null;
  if (src && target && inert) return <span title={src}>{props.alt?.trim() || target.key}</span>;
  // Scoped: a plain chip named by the alt text; the bytes only when the owner opens it.
  if (src && target && scoped) return <CutexLink href={src} target={target} plain>{props.alt?.trim() || target.key}</CutexLink>;
  if (src && target) return <CutexImage src={src} target={target} alt={props.alt ?? ""} />;
  return <FileAwareImage {...props} />;
}

type CodeProps = HTMLAttributes<HTMLElement> & { node?: unknown; "data-block"?: string };
const textOf = (node: ReactNode): string => (typeof node === "string" ? node : Array.isArray(node) ? node.map(textOf).join("") : "");
const DefaultCode = defaultComponents.code as ComponentType<CodeProps>;

/**
 * Inline code, mermaid blocks and any Markdown outside a reply scope: streamdown's own. Every other block in a
 * reply scope is a ReplyCodeBlock (it asks the `timeline.codeBlockAction` items, §22), untagged ones too: a fence
 * streams in before its language, and switching component type when the tag arrived remounted the block
 * (it flashed; flicker recorder 2026-10-26).
 */
function MarkdownCode(props: CodeProps) {
  const scope = useContext(CodeBlockScope);
  const math = "data-block" in props ? null : mathKindOf(props.className);
  if (math) return <MathNode kind={math} source={textOf(props.children)} />;
  const language = fenceLanguage(props.className);
  if (!scope || !("data-block" in props) || language.toLowerCase() === "mermaid") return <DefaultCode {...props} />;
  return <ReplyCodeBlock {...props} scope={scope} language={language} />;
}

/** A Codex page marker line (lib/codexPagesMarkdown): a title card; inert Markdown keeps it as text. */
function MarkdownCodexPage(props: HTMLAttributes<HTMLElement> & { node?: unknown; "data-page-id"?: string }) {
  const inert = useContext(MarkdownLinkPolicyContext) === "inert";
  const pageId = props["data-page-id"];
  if (inert || !pageId) return <p>{props.children}</p>;
  return <CodexPageCard pageId={pageId} />;
}

const components = { a: MarkdownLink, img: MarkdownImage, code: MarkdownCode, blockquote: MarkdownCallout, [CODEX_PAGE_TAG]: MarkdownCodexPage };
const NO_PAGE_TITLES: ReadonlyMap<string, string> = new Map();
/** Tables expand in place (MarkdownTableToggles; owner 2026-12-15), so streamdown's table fullscreen view is off. */
const MARKDOWN_CONTROLS = { table: { copy: true, download: true, fullscreen: false }, code: true, mermaid: true, image: true } as const;

/**
 * `document`: a whole file / artifact read on its own (side-pane preview): full-size headings. Everywhere
 * else (chat, cards) headings stay near the body size (UI review #14, styles.css `.markdown` headings).
 * `relativeFiles = false`: relative links / images have no base (see RelativeFiles) and stay inert.
 */
export const Markdown = memo(function Markdown({ text, streaming = false, compact = false, document = false, relativeFiles = true, uncappedCode = false, fileReads = "auto" }: { text: string; /** See MarkdownFileReads. */ fileReads?: MarkdownFileReads; streaming?: boolean; /** 13px (reasoning text). */ compact?: boolean; document?: boolean; relativeFiles?: boolean; /** Code blocks grow to their full height (a whole file shown as one block; `document` implies it, and uncaps tables too); default: streamdown's 400px cap with an inner scroll. */ uncappedCode?: boolean }) {
  const translations = useStreamdownTranslations();
  const dpr = useDevicePixelRatio();
  // Streaming: this message's own block split, re-splitting only its unsettled tail (lib/markdownBlocks).
  const [blocks] = useState(createBlockParser);
  // A message that streamed here keeps streamdown's block tree when it finishes: its static mode renders the
  // whole text as one tree, so the switch remounted every paragraph, list and code block of the reply at the
  // turn end (flicker recorder 2026-10-26). A message mounted complete renders static (hast cache) as before.
  const streamed = useRef(false);
  if (streaming) streamed.current = true;
  const blockMode = streaming || streamed.current;
  // A new token per text / mode (not the whole text spliced into a string on every update).
  const revision = useMemo(() => ({ text, streaming }), [text, streaming]);
  // Right-click on selected text offers the modules' `selection` actions (解释这段, 批注追问) for the agent the text
  // belongs to — the scoped one (a side chat, a note), else the conversation's (lib/useSelectionMenu).
  const selectionMenu = useSelectionMenu();
  // A path written as text (inline code, a code block, prose): 打开 / 在文件夹中显示 / 复制路径 on right-click, recognised
  // only then (owner 2026-12-16; lib/pathMenu). Links keep their own chip menu.
  const inertLinks = useContext(MarkdownLinkPolicyContext) === "inert";
  const pathPlace = usePathPlace(relativeFiles);
  const selectionContext = selectionMenu.onContextMenu;
  const onContextMenu = useCallback((e: ReactMouseEvent<HTMLElement>) => {
    const paths = inertLinks ? [] : pathEntriesAt(e, e.currentTarget, pathPlace());
    if (selectionContext(e, paths) || !paths.length) return;
    offerPathEntries(e.target as Element, paths);
  }, [inertLinks, pathPlace, selectionContext]);
  // Codex pages: titles the reply gives its own page links (the cards read them; lib/codexPagesMarkdown).
  const pageTitles = useMemo(() => (text.includes("::page-preview") ? codexPageLinkTitles(text) : NO_PAGE_TITLES), [text]);
  // 会话中的表格 (owner 2026-12-15, UiPrefs.chatTables): all in full, or capped with each cut-off table's own 展开.
  const tablesFull = useUiPrefs().chatTables === "expanded";
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const selectionRef = selectionMenu.ref;
  const rootRef = useCallback((el: HTMLElement | null) => {
    selectionRef(el);
    setRoot(el);
  }, [selectionRef]);
  return (
    <CodexPageLinkTitles.Provider value={pageTitles}>
    <FileReads.Provider value={fileReads}>
    <RelativeFiles.Provider value={relativeFiles}>
      <PreserveTextSelection revision={revision} style={{ "--prose-pixel": `${1 / dpr}px` } as CSSProperties} onContextMenu={onContextMenu} rootRef={rootRef}>
        <Streamdown
          className={`markdown ${blockMode ? "markdown-streaming-prose " : "leading-relaxed "}${document ? "markdown-document " : ""}${compact ? "text-[length:calc(var(--chat-font-size,14px)-1px)]" : "text-[length:var(--chat-font-size,14px)]"}`}
          mode={blockMode ? "streaming" : "static"}
          isAnimating={streaming}
          parseIncompleteMarkdown={streaming}
          {...(blockMode ? { parseMarkdownIntoBlocksFn: blocks } : {})}
          plugins={streaming ? streamingPlugins : plugins}
          remend={streaming && endsInOpenDisplayBracket(text) ? remendOptionsInMath : remendOptions}
          components={components}
          controls={MARKDOWN_CONTROLS}
          rehypePlugins={blockMode ? rehypePlugins : staticRehypePlugins}
          shikiTheme={shikiTheme}
          translations={translations}
          // A whole document or file (side preview, artifact) scrolls as one: no inner height caps on its code
          // blocks and tables (streamdown defaults: 400px / 300px). Chat keeps them.
          {...(uncappedCode || document ? { codeBlockMaxHeight: Number.POSITIVE_INFINITY } : {})}
          {...(document || tablesFull ? { tableMaxHeight: Number.POSITIVE_INFINITY } : {})}
        >
          {streaming ? withoutPartialCodexPage(withoutPartialFence(text)) : text}
        </Streamdown>
        {!document && !tablesFull && <MarkdownTableToggles root={root} />}
      </PreserveTextSelection>
    </RelativeFiles.Provider>
    </FileReads.Provider>
    </CodexPageLinkTitles.Provider>
  );
});
