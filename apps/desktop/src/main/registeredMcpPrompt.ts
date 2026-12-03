// 外部 MCP 登记 / 修改 (shared/registeredMcp.ts): cutex asks the desktop to show the owner what a service runs before it
// is saved — the command line or URL, the data scope and the version — and to submit exactly that. Main shows it in its own
// dialog over the asking window, built from the definition main is about to send (not from renderer text), with only the
// NAMES of env values and headers. Cancel is the default. Main has no renderer catalog: zh-CN, Traditional Chinese, else en.
import { dialog, type BrowserWindow, type MessageBoxOptions } from "electron";
import { isTraditionalLocale } from "../shared/locales";
import { definitionReview, type RegisteredMcpDefinition } from "../shared/registeredMcp";

type Lang = "zh" | "hant" | "tw" | "en";
const lang = (locale: string | undefined): Lang => (locale === "zh-Hant-CN" ? "hant" : isTraditionalLocale(locale) ? "tw" : locale?.startsWith("zh") ? "zh" : "en");

export interface RegisterPromptText {
  title: string;
  message: string;
  detail: string;
  save: string;
  cancel: string;
}

/** Long values stay readable in a native box. */
const clip = (s: string, max = 600) => (s.length > max ? `${s.slice(0, max)}…` : s);

/** The dialog's words for registering (`editing` false) or changing service `id`. */
export function registerPromptText(locale: string | undefined, id: string, definition: RegisteredMcpDefinition, editing: boolean): RegisterPromptText {
  const r = definitionReview(definition);
  const names = (list: string[]) => list.join(", ");
  switch (lang(locale)) {
    case "zh":
    case "hant":
    case "tw": {
      const hant = lang(locale) !== "zh";
      const tw = lang(locale) === "tw";
      const lines = [
        `${hant ? "服務" : "服务"}：${definition.name}（${id}）`,
        `版本：${definition.version}`,
        r.transport === "stdio" ? `${tw ? "在主機上執行" : hant ? "在主機上運行" : "在主机上运行"}：${clip(r.target)}` : `${hant ? "連接" : "连接"}：${clip(r.target)}`,
        r.cwd ? `${hant ? "工作目錄" : "工作目录"}：${r.cwd}` : null,
        r.envNames.length ? `${tw ? "環境變數" : hant ? "環境變量" : "环境变量"}：${names(r.envNames)}` : null,
        r.headerNames.length ? `${tw ? "標頭" : hant ? "請求頭" : "请求头"}：${names(r.headerNames)}` : null,
        r.envRefs.length ? `${tw ? "啟動時讀取的主機環境變數" : hant ? "啟動時讀取的主機環境變量" : "启动时读取的主机环境变量"}：${names(r.envRefs)}` : null,
        `${tw ? "資料範圍" : hant ? "數據範圍" : "数据范围"}：${clip(definition.dataScope, 400)}`,
        "",
        editing
          ? hant ? "保存後，這個服務原有的授權全部失效；已啟用它的智能體仍按原定義運行，直到被移除。" : "保存后，这个服务原有的授权全部失效；已启用它的智能体仍按原定义运行，直到被移除。"
          : hant ? "被授權的助理或主管可以為指定智能體開關它，下次啟動生效。只登記你信任的服務。" : "被授权的助理或主管可以为指定智能体开关它，下次启动生效。只登记你信任的服务。",
      ];
      return {
        title: "外部 MCP",
        message: editing ? (hant ? `保存對「${definition.name}」的修改？` : `保存对「${definition.name}」的修改？`) : hant ? `登記「${definition.name}」？` : `登记「${definition.name}」？`,
        detail: lines.filter((l) => l !== null).join("\n"),
        save: editing ? "保存" : hant ? "登記" : "登记",
        cancel: "取消",
      };
    }
    default: {
      const lines = [
        `Service: ${definition.name} (${id})`,
        `Version: ${definition.version}`,
        r.transport === "stdio" ? `Runs on the host: ${clip(r.target)}` : `Connects to: ${clip(r.target)}`,
        r.cwd ? `Working directory: ${r.cwd}` : null,
        r.envNames.length ? `Environment: ${names(r.envNames)}` : null,
        r.headerNames.length ? `Headers: ${names(r.headerNames)}` : null,
        r.envRefs.length ? `Host environment read at launch: ${names(r.envRefs)}` : null,
        `Data scope: ${clip(definition.dataScope, 400)}`,
        "",
        editing
          ? "Saving removes every existing grant for this service. Agents that already use it keep the previous definition until it is removed."
          : "Assistants or Directors you grant can turn it on or off for the agents you name, from their next start. Only register services you trust.",
      ];
      return {
        title: "External MCP",
        message: editing ? `Save the changes to “${definition.name}”?` : `Register “${definition.name}”?`,
        detail: lines.filter((l) => l !== null).join("\n"),
        save: editing ? "Save" : "Register",
        cancel: "Cancel",
      };
    }
  }
}

/** Cancel first and default (Enter / Esc cancel), no link buttons. */
export function registerDialogOptions(text: RegisterPromptText): MessageBoxOptions {
  return { type: "warning", title: text.title, message: text.message, detail: text.detail, buttons: [text.cancel, text.save], defaultId: 0, cancelId: 0, noLink: true };
}

export type ConfirmRegister = (id: string, definition: RegisteredMcpDefinition, editing: boolean) => Promise<boolean>;

/** ConfirmRegister for main/daemon.ts registerMcpService: the dialog over the asking window; true only for 登记 / 保存. */
export function registerConfirm(window: () => BrowserWindow | null, locale: () => string | undefined): ConfirmRegister {
  return async (id, definition, editing) => {
    const options = registerDialogOptions(registerPromptText(locale(), id, definition, editing));
    const win = window();
    const answer = win && !win.isDestroyed() ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
    return answer.response === 1;
  };
}
