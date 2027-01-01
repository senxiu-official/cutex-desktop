// Paths in somebody else's text are data until the owner chooses to open them. Keep the author's
// binding across home resolution, directory checks and a change of the selected conversation.
import { translate } from "../i18n";
import { useApp } from "../store";
import { loadHostHome } from "./hostHome";
import type { OpenModifiers } from "./openModifiers";
import { openHostFile, openHostPath, openPath, type OpenSource } from "./sideOpen";
import { resolveFileHref, type AgentWorkspace, type FileHrefOpts } from "./workspace";

interface Origin extends AgentWorkspace, FileHrefOpts {
  source: OpenSource;
  hostRead: boolean;
}

export function authoredFile(href: string, origin: Origin, home?: string | null) {
  const { root, scope, source, hostRead, platform } = origin;
  const ref = resolveFileHref(href, root, home, { platform });
  if (!ref) return null;
  const rel = scope ? ref.rel : null;
  const abs = ref.abs;
  const deferred = home === undefined && /^~(?=$|[\\/])/.test(ref.path);
  const available = !!rel || !!(abs && hostRead) || deferred;
  const open = async (mods?: OpenModifiers): Promise<void> => {
    if (deferred) {
      const expanded = authoredFile(href, origin, await loadHostHome(source.hostId));
      return expanded?.open(mods);
    }
    if (rel) return openPath(rel, ref.line, "link", mods, source);
    if (!abs) {
      useApp.getState().notify(translate("menu.filePathIncomplete", { path: ref.path }), "info");
      return;
    }
    if (hostRead) return openHostPath(abs, ref.line, mods, source);
    // Even an older local host can reveal the file or open it with a system app.
    openHostFile(abs, ref.line, mods, source);
  };
  return { ref, rel, available, open };
}
