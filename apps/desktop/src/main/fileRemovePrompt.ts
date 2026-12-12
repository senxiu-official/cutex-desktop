// 移除文件 on a message's file card (shared file transfer 1C): main's own native dialog, named from what the host says
// about the file (not renderer text), Cancel first and default. The confirmation then goes with the DELETE as
// `confirmation: <fileId>` for that exact version (sha256). Main has no renderer catalog: zh-CN, Traditional Chinese,
// else en (as main/localFileRunPrompt.ts).
import { dialog, type BrowserWindow, type MessageBoxOptions } from "electron";
import { isTraditionalLocale } from "../shared/locales";

type Lang = "zh" | "hant" | "tw" | "en";
const lang = (locale: string | undefined): Lang => (locale === "zh-Hant-CN" ? "hant" : isTraditionalLocale(locale) ? "tw" : locale?.startsWith("zh") ? "zh" : "en");

export function removeFilePromptOptions(locale: string | undefined, file: { name: string; size: string }): MessageBoxOptions {
  const text = (() => {
    switch (lang(locale)) {
      case "zh": return { title: "移除文件", message: `从主机上移除「${file.name}」？`, detail: `大小：${file.size}\n\n移除后，智能体不能再读取这个文件，消息里只留下文件名、大小和类型。已经被读过或复制走的内容收不回来。`, ok: "移除", cancel: "取消" };
      case "hant": return { title: "移除文件", message: `從主機上移除「${file.name}」？`, detail: `大小：${file.size}\n\n移除後，智能體不能再讀取這個文件，消息裏只留下文件名、大小和類型。已經被讀過或複製走的內容收不回來。`, ok: "移除", cancel: "取消" };
      case "tw": return { title: "移除檔案", message: `從主機上移除「${file.name}」？`, detail: `大小：${file.size}\n\n移除後，智慧體不能再讀取這個檔案，訊息裡只留下檔名、大小和類型。已經被讀過或複製走的內容收不回來。`, ok: "移除", cancel: "取消" };
      default: return { title: "Remove file", message: `Remove “${file.name}” from the host?`, detail: `Size: ${file.size}\n\nThe agent can no longer read it; the message keeps only its name, size and type. Anything already read or copied can't be taken back.`, ok: "Remove", cancel: "Cancel" };
    }
  })();
  return { type: "warning", title: text.title, message: text.message, detail: text.detail, buttons: [text.cancel, text.ok], defaultId: 0, cancelId: 0, noLink: true };
}

export function removeFileConfirm(window: () => BrowserWindow | null, locale: () => string | undefined) {
  return async (file: { name: string; size: string }): Promise<boolean> => {
    const options = removeFilePromptOptions(locale(), file);
    const win = window();
    const answer = win && !win.isDestroyed() ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
    return answer.response === 1;
  };
}
