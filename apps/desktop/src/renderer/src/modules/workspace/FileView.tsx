// One file's contents, as the 预览 card and the 文件 explorer's built-in preview show it (docs/design/019 §6:
// the same renderer for both): code highlighted, Markdown / SVG / HTML rendered (or as source; HTML as a page in the
// shared opaque frame, components/FilePageFrame — main reads its bytes, nothing loads), images, PDF / DOCX /
// other office formats (components/DocumentPreview), a binary note, the truncation note. The bytes come from
// cutex: a workspace path through the workspace route (fs/file), `host` = an absolute path on the host
// (fs-file-read).
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { FILE_PAGE_WINDOW_BYTES } from "../../../../shared/frames";
import type { DaemonApi, FsFile, WorkspaceScope } from "../../../../shared/ipc";
import { DocumentPreview } from "../../components/DocumentPreview";
import { FilePageFrame, type FilePageProblem } from "../../components/FilePageFrame";
import { Markdown } from "../../components/Markdown";
import { SideImage } from "../../components/SideImage";
import { useI18n } from "../../i18n";
import { docKindOf, formatSize, loadFsDoc } from "../../lib/docPreview";
import { isNotAFileError, isPathMissingError } from "../../lib/pathKind";
import { isThumbnailPath, thumbnailSrc } from "../../lib/fileKinds";
import { LocalFileButtons } from "./LocalFileButtons";
import { byteOffset, nextWindow, TEXT_WINDOW_BYTES, validWindow, type FileCursor } from "./fileWindows";
import { translate } from "../../i18n";

/** Images use the full single-read limit (MAX_FILE_BYTES_LIMIT). */
const FILE_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
/** The read's error when the path does not exist (shown as workspace.fileMissing). */
const FILE_MISSING = "cutex-desktop:file-missing";
import { languageFor } from "../../lib/workspace";
import { workspaceError } from "../../lib/workspaceView";
import { fence } from "./shared";
import { viewKindOf } from "./viewChoice";
import { useViewerRefresh } from "../../lib/useViewerRefresh";
import { rootFor } from "../../lib/workspace";
import { featuresOf, sidebarOf, useApp } from "../../store";
import { fileRenderIdentity, largeRenderChoices } from "../../lib/largeRenderChoices";

/**
 * Scroll the preview to `line` (1-based) of a rendered code block and highlight it. streamdown's
 * code block renders one `span` per source line directly under `pre > code`; the first code block
 * in `container` is the file.
 */
function useLineFocus(container: RefObject<HTMLDivElement | null>, line: number | null, ready: unknown) {
  useEffect(() => {
    if (!line || !ready) return;
    let tries = 0;
    let timer = 0;
    let marked: Element | null = null;
    const focus = () => {
      const el = container.current?.querySelector("pre")?.querySelectorAll(":scope > code > span")[line - 1];
      if (!el) {
        // The highlighter renders asynchronously; retry for a moment.
        if (tries++ < 40) timer = window.setTimeout(focus, 50);
        return;
      }
      marked = el;
      el.setAttribute("data-focus-line", "");
      el.scrollIntoView({ block: "center" });
    };
    focus();
    return () => {
      window.clearTimeout(timer);
      marked?.removeAttribute("data-focus-line");
    };
  }, [container, line, ready]);
}

export interface FileViewProps {
  visible?: boolean;
  api: DaemonApi;
  /** The host the file is on (an HTML page is read by main from that host). */
  hostId?: string;
  scope: WorkspaceScope | null;
  path: string;
  host: boolean;
  line?: number | null;
  /** Markdown / SVG / HTML as source. */
  source?: boolean;
  /** Switch to / from source from inside the view (an HTML page that cannot be shown offers 看源码). */
  onSource?(source: boolean): void;
  /** The path turned out to be a folder (a restored tab, a bookmark). */
  onFolder?(): void;
  /** The file was read (size / time for a footer). */
  onLoaded?(file: FsFile | null): void;
}

function fileProblem(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (isPathMissingError(error)) return translate("workspace.fileMissing");
  if (isNotAFileError(error)) return translate("workspace.fileIsDirectory");
  if (/\b(?:permission_denied|path_forbidden|access_denied|forbidden|EACCES|EPERM)\b/.test(message)) return translate("workspace.fileDenied");
  if (/\bfile_changed\b/.test(message)) return translate("workspace.fileWindowChanged");
  return workspaceError(error);
}

export function FileView(props: FileViewProps) {
  const { path, hostId, host, scope } = props;
  return <FileContents key={JSON.stringify([hostId, host, scope?.kind, scope?.id, path])} {...props} />;
}

function FileContents({ api, hostId, scope, path, host, visible = true, line = null, source = false, onSource, onFolder, onLoaded }: FileViewProps) {
  const { t } = useI18n();
  const [file, setFile] = useState<FsFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [navigation, setNavigation] = useState<{ revision: number; cursor: FileCursor } | null>(null);
  const supportsWindows = useApp(s => !!hostId && featuresOf(s, hostId).has("fs-file-window"));
  const body = useRef<HTMLDivElement>(null);
  const folder = useRef(onFolder);
  folder.current = onFolder;
  const loaded = useRef(onLoaded);
  loaded.current = onLoaded;
  // PDF / DOCX / other office formats: components/DocumentPreview.tsx reads them itself.
  const doc = docKindOf(path);
  // HTML shown as a page: main reads the bytes itself; the renderer does not.
  const page = viewKindOf(path) === "html" && !source && !!hostId && (host || !!scope);
  const root = useApp((s) => hostId && scope ? rootFor(sidebarOf(s, hostId), scope) : null);
  // Source previews are read-only. Opaque HTML may contain unsaved form input; never remount it silently.
  const refresh = useViewerRefresh(hostId, path, host ? null : root, visible, page);
  const cursor = supportsWindows && navigation?.revision === refresh.revision ? navigation.cursor : null;
  const offset = byteOffset(cursor);
  const next = useMemo(() => file && supportsWindows ? nextWindow(file, cursor) : null, [file, cursor, supportsWindows]);
  const go = (to: FileCursor | null) => {
    setNavigation(to ? { revision: refresh.revision, cursor: to } : null);
    if (body.current) body.current.scrollTop = 0;
  };
  useEffect(() => {
    setFile(null);
    setError(null);
    loaded.current?.(null);
    if ((!host && !scope) || doc || page) return;
    // Images up to the most cutex's fs/file sends at once (the default 2 MiB would cut a larger one off).
    const imagePath = isThumbnailPath(path);
    const windowed = supportsWindows && !imagePath;
    const maxBytes = imagePath ? FILE_IMAGE_MAX_BYTES : windowed ? TEXT_WINDOW_BYTES : undefined;
    const read = windowed
      ? host ? api.hostFile(path, maxBytes, offset) : api.fsFile(scope!, path, maxBytes, offset)
      : host ? api.hostFile(path, maxBytes) : api.fsFile(scope!, path, maxBytes);
    let live = true;
    read.then(
      (f) => {
        if (!live) return;
        if (windowed && !validWindow(f, cursor)) {
          setError(translate("workspace.fileWindowChanged"));
          return;
        }
        setFile(f);
        loaded.current?.(f);
      },
      (e: unknown) => {
        if (!live) return;
        if (!host && isNotAFileError(e) && folder.current) return folder.current();
        // A file that is not there (deleted, moved): said in plain words, not the host's error code.
        setError(isPathMissingError(e) ? FILE_MISSING : fileProblem(e));
      },
    );
    return () => {
      live = false;
    };
  }, [api, scope, path, host, doc, page, refresh.revision, cursor, offset, supportsWindows]);
  const isMarkdown = /\.(md|markdown|mdx)$/i.test(path);
  // SVG comes back as text: shown as an image (<img> from a data: URL), with 源码 as for Markdown.
  const image = file ? thumbnailSrc(file, "", FILE_IMAGE_MAX_BYTES) : null;
  // An image over that: say so, and open it with the system app when it is on this computer.
  const bigImage = !!file && file.encoding === "base64" && file.truncated && isThumbnailPath(path);
  const localPath = host ? path : root ? `${root.replace(/[\\/]+$/, "")}/${path}` : null;
  const binary = !!file && file.encoding === "base64" && !image;
  const previous = cursor && cursor.offsets.length > 1 ? { ...cursor, offsets: cursor.offsets.slice(0, -1) } : null;
  const isSvg = !!file && file.encoding === "utf8" && !!image;
  const asCode = !!file && file.encoding === "utf8" && (!(isMarkdown || isSvg) || source);
  useLineFocus(body, offset ? null : line, asCode ? file : null);
  if (page) return <>{refresh.changed && <div data-file-changed="" role="status" className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2 text-xs"><span className="min-w-0 flex-1">{t("workspace.changedOnDisk")}</span><button className="shrink-0 whitespace-nowrap rounded border border-border px-2 py-1 hover:bg-hover" onClick={refresh.reload}>{t("workspace.reloadChanged")}</button></div>}<HtmlPage key={`${hostId}|${scope?.kind}:${scope?.id}|${path}|${refresh.revision}`} hostId={hostId!} scope={host ? null : scope} path={path} onSource={onSource} /></>;
  if (doc)
    return (
      <div className="min-h-0 flex-1">
        <DocumentPreview
          name={path}
          loadKey={`${host ? "host" : `${scope?.kind}:${scope?.id}`}|${path}|${refresh.revision}`}
          load={() =>
            loadFsDoc(doc, path, (maxBytes) => (host ? api.hostFile(path, maxBytes) : api.fsFile(scope!, path, maxBytes))).catch((e: unknown) => {
              throw new Error(fileProblem(e));
            })
          }
        />
      </div>
    );
  return (
    <div ref={body} className="min-h-0 flex-1 overflow-auto px-3 py-2 text-sm">
      {error && cursor && <button type="button" onClick={() => go(null)} className="text-xs text-accent">{t("workspace.reloadChanged")}</button>}
      {file && (previous || next) && (
        <div data-file-window="" className="sticky top-0 z-10 mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface py-1 text-xs">
          {previous && <button className="text-accent" onClick={() => go(previous)}>{t("list.pager.prev")}</button>}
          <span className="text-muted">{formatSize(offset)} – {formatSize(next ? byteOffset(next) : file.size)} / {formatSize(file.size)}</span>
          {next && <button className="text-accent" onClick={() => go(next)}>{t("list.pager.next")}</button>}
        </div>
      )}
      {error && <p className="text-xs text-danger" data-file-error={error === FILE_MISSING ? "missing" : "read"}>{error === FILE_MISSING ? t("workspace.fileMissing") : error}</p>}
      {!file && !error && <p className="text-xs text-subtle">…</p>}
      {file && image && (!isSvg || !source) && <SideImage key={image} alt={file.path} src={image} hostId={hostId} imgClassName="block max-w-full" />}
      {binary && !bigImage && <p className="text-xs text-subtle">{t("workspace.binary", { mime: file.mime, size: file.size })}</p>}
      {file && file.encoding === "utf8" && !(isSvg && !source) && (isMarkdown && !source ? <Markdown text={file.content} document /> : <Markdown text={fence(languageFor(file.path), file.content)} uncappedCode />)}
      {bigImage && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-subtle" data-file-image-big>
          <span>{t("workspace.imageOverRead", { size: formatSize(file!.size), max: formatSize(FILE_IMAGE_MAX_BYTES) })}</span>
        </div>
      )}
      {(binary || bigImage) && hostId && localPath && <LocalFileButtons hostId={hostId} path={localPath} />}
      {file?.truncated && !bigImage && !binary && !next && <p className="mt-2 text-xs text-warn">{t("workspace.truncated")}</p>}
    </div>
  );
}

/**
 * An HTML file as a page (owner 2026-10-24): FilePageFrame mounts main's offline document. Over
 * FILE_PAGE_PROMPT_BYTES it asks first (main then reads it in windows, as a large artifact page); over the bound main
 * reports (FILE_PAGE_MAX_BYTES, or one cutex read on a host without windowed reads) it can only show the source.
 * Its own files (in its folder) are written in by main; a note counts what still does not load (web addresses, files
 * outside its folder or over the limits) — none when everything loaded.
 */
function HtmlPage({ hostId, scope, path, onSource }: { hostId: string; scope: WorkspaceScope | null; path: string; onSource?(source: boolean): void }) {
  const { t } = useI18n();
  const [large, setLarge] = useState(false);
  const [problem, setProblem] = useState<{ kind: FilePageProblem; bytes?: number; max: number; identity: string | null } | null>(null);
  const [refs, setRefs] = useState(0);
  const [localFiles, setLocalFiles] = useState(0);
  const [ready, setReady] = useState(false);
  const [navigated, setNavigated] = useState(false);
  const [mount, setMount] = useState(0);
  const name = path.split(/[\\/]/).pop() ?? path;
  const sourceButton = onSource && (
    <button onClick={() => {
      if (problem?.identity) largeRenderChoices.set(problem.identity, "source");
      onSource(true);
    }} data-page-source="" className="rounded-md border border-border px-2 py-1 text-foreground hover:bg-hover">
      {t("workspace.page.viewSource")}
    </button>
  );
  const note = (text: string, actions?: ReactNode) => (
    <div data-page-note="" className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-surface p-4 text-center text-xs text-subtle">
      <p className="max-w-80">{text}</p>
      <div className="flex gap-2">
        {actions}
        {sourceButton}
      </div>
    </div>
  );
  let overlay: ReactNode = null;
  if (problem) {
    const size = problem.bytes != null ? formatSize(problem.bytes) : "";
    if (problem.kind === "too-large" && !large && (problem.bytes ?? 0) <= problem.max)
      overlay = note(
        t("workspace.page.large", { size }),
        <button
          data-page-show-large=""
          onClick={() => {
            if (problem.identity) largeRenderChoices.set(problem.identity, "page");
            setProblem(null);
            setLarge(true);
          }}
          className="rounded-md border border-border px-2 py-1 text-foreground hover:bg-hover"
        >
          {t("workspace.page.showLarge")}
        </button>,
      );
    else if (problem.kind === "too-large") overlay = note(t("workspace.page.tooLarge", { size, max: formatSize(problem.max) }));
    else if (problem.kind === "permission-denied") overlay = note(t("workspace.fileDenied"));
    else if (problem.kind === "directory") overlay = note(t("workspace.fileIsDirectory"));
    else if (problem.kind === "not-found") overlay = note(t("workspace.fileMissing"));
    else overlay = note(t(problem.kind === "not-text" ? "workspace.page.notText" : problem.kind === "host-offline" ? "workspace.page.offline" : problem.kind === "unavailable" ? "workspace.page.unavailable" : "workspace.page.failed"));
  } else if (navigated)
    overlay = note(
      t("workspace.page.navigated"),
      <button
        onClick={() => {
          setNavigated(false);
          setReady(false);
          setMount((n) => n + 1);
        }}
        className="rounded-md border border-border px-2 py-1 text-foreground hover:bg-hover"
      >
        {t("workspace.page.reload")}
      </button>,
    );
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {ready && refs > 0 && !problem && (
        <p data-page-refs="" className="shrink-0 border-b border-border/60 bg-surface px-3 py-1 text-caption/[inherit] text-subtle">
          {localFiles > 0 ? t("workspace.page.loadedSome", { loaded: localFiles, n: refs }) : t("workspace.page.notLoaded", { n: refs })}
        </p>
      )}
      <div className="relative min-h-72 flex-1">
        {!problem && (
          <FilePageFrame
            hostId={hostId}
            path={path}
            scope={scope}
            title={t("workspace.page.title", { name })}
            large={large}
            mount={mount}
            onProblem={(kind, bytes, modifiedAt, maxBytes) => {
              // A main without a bound (older build) read the file in one request.
              const max = maxBytes ?? FILE_PAGE_WINDOW_BYTES;
              const identity = kind === "too-large" ? fileRenderIdentity(hostId, scope, path, bytes, modifiedAt) : null;
              const choice = identity ? largeRenderChoices.get(identity) : undefined;
              if (!large && choice === "page" && (bytes ?? Infinity) <= max) return setLarge(true);
              if (!large && choice === "source" && onSource) return onSource(true);
              setProblem({ kind, bytes, max, identity });
            }}
            onReady={(n, local) => {
              setRefs(n);
              setLocalFiles(local);
              setReady(true);
            }}
            onNavigated={() => setNavigated(true)}
          />
        )}
        {!ready && !problem && !navigated && <p className="absolute left-3 top-2 text-xs text-subtle">{t("workspace.page.loading")}</p>}
        {overlay}
      </div>
    </div>
  );
}
