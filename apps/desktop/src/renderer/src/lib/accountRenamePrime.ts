// Imported first by main.tsx: whether this device used the app before 「Profile」 became 「账号」 is read before any other
// module stores its first setting (lib/accountRenameNotice).
import { primeAccountRenameNotice } from "./accountRenameNotice";

export const hadDesktopSettings = (() => {
  try {
    if (typeof localStorage === "undefined") return true;
    for (let index = 0; index < localStorage.length; index++) {
      if (localStorage.key(index)?.startsWith("cutex-desktop.")) return true;
    }
    return false;
  } catch { return true; }
})();

primeAccountRenameNotice();
