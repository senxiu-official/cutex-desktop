import { join } from "node:path";
import { app, dialog, ipcMain, nativeImage, shell, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { PORTRAIT_COLLECTIONS_CHANNEL, type PortraitCollectionsRequest } from "../shared/portraitCollections";
import type { PortraitCollectionStore } from "./portraitCollections";
import { DirectorAvatarStore, handleDirectorAvatarsRequest } from "./directorAvatars";
import { DIRECTOR_AVATAR_DIR, DIRECTOR_AVATAR_PX, DIRECTOR_AVATARS_CHANNEL, type DirectorAvatarsRequest } from "../shared/directorAvatars";
import { handlePortraitPacksRequest, PortraitPackStore } from "./portraitPacks";
import { ICON_PACK_CHANNEL, type IconPackRequest } from "../shared/iconPacks";
import { IconPackStore } from "./iconPacks";
import { openIconDecoder } from "./iconSandbox";
import { PORTRAIT_PACK_DIR, PORTRAIT_PACKS_CHANNEL, type PortraitPacksRequest } from "../shared/portraitPacks";

export function registerPackIpc(
  isAppSender: (event: IpcMainInvokeEvent) => boolean,
  state: { readonly mainWindow: BrowserWindow | null; readonly portraitCollections: PortraitCollectionStore | null },
): void {
  // 「Director 头像」: the personal portrait folder in userData (main/directorAvatars.ts), read here and
  // handed over as small PNG data URLs; the renderer never sees a path it could load.
  let directorAvatars: DirectorAvatarStore | null = null;
  ipcMain.handle(DIRECTOR_AVATARS_CHANNEL, (event, request: DirectorAvatarsRequest) => {
    if (!isAppSender(event)) throw new Error("untrusted sender");
    directorAvatars ??= new DirectorAvatarStore(join(app.getPath("userData"), DIRECTOR_AVATAR_DIR), (bytes) => {
      const image = nativeImage.createFromBuffer(bytes);
      if (image.isEmpty()) return null;
      const { width, height } = image.getSize();
      const scale = Math.min(1, DIRECTOR_AVATAR_PX / Math.min(width, height));
      const resized = scale < 1 ? image.resize({ width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), quality: "best" }) : image;
      return resized.toPNG();
    });
    return handleDirectorAvatarsRequest(directorAvatars, request, (dir) => shell.openPath(dir));
  });

  // 拟人头像包: the owner's pack folder in userData (main/portraitPacks.ts); pictures go over as data URLs on request.
  let portraitPacks: PortraitPackStore | null = null;
  ipcMain.handle(PORTRAIT_COLLECTIONS_CHANNEL, (event, request: PortraitCollectionsRequest) => {
    if (!isAppSender(event) || !state.portraitCollections) throw new Error("portrait collections unavailable");
    return state.portraitCollections.request(request);
  });
  let iconPacks: IconPackStore | undefined;
  ipcMain.handle(ICON_PACK_CHANNEL, async (event, request: IconPackRequest) => {
    if (!isAppSender(event) || !state.mainWindow) throw new Error("untrusted sender");
    const owner = state.mainWindow;
    const store = iconPacks ??= new IconPackStore(join(app.getPath("userData"), "icon-packs"), openIconDecoder);
    switch (request?.op) {
      case "list": return store.list();
      case "image": return store.image(request.version).catch(() => null);
      case "group": return store.group(request.pack, request.entry, request.group);
      case "remove": return store.remove(request.pack, request.entry);
      case "drop": return store.prepare(async () => request.path, request.replace);
      case "finish": return store.finish(request.token, request.apply);
      case "choose": return store.prepare(async () => {
        if (request.kind !== "folder" && request.kind !== "zip") return undefined;
        const chosen = await dialog.showOpenDialog(owner, request.kind === "folder"
          ? { properties: ["openDirectory"] }
          : { properties: ["openFile"], filters: [{ name: "ZIP", extensions: ["zip"] }] });
        return chosen.canceled ? undefined : chosen.filePaths[0];
      }, request.replace);
      default: return { error: "invalid" };
    }
  });

  ipcMain.handle(PORTRAIT_PACKS_CHANNEL, async (event, request: PortraitPacksRequest) => {
    if (!isAppSender(event)) throw new Error("untrusted sender");
    portraitPacks ??= new PortraitPackStore(join(app.getPath("userData"), PORTRAIT_PACK_DIR));
    const result = await handlePortraitPacksRequest(portraitPacks, request, (dir) => shell.openPath(dir));
    if (!state.portraitCollections) return result;
    if (request.op === "image") return result ?? state.portraitCollections.image(request.pack, request.theme, request.stem, request.kind);
    if (result && typeof result === "object") {
      await state.portraitCollections.ready();
      return { ...result, official: state.portraitCollections.packs() };
    }
    return result;
  });
}
