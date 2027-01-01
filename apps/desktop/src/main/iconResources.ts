import { join } from "node:path";
import { app } from "electron";
import { DEFAULT_APP_ICON } from "../shared/appIcons";

let installed: (id: string) => string | undefined = () => undefined;

export function bindIconResources(resolve: typeof installed) {
  installed = resolve;
}

export function iconResources(id: string) {
  if (id === DEFAULT_APP_ICON || !app.isPackaged) return join(app.getAppPath(), "resources");
  return installed(id);
}
