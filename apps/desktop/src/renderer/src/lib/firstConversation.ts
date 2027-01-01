import { isBusWakeInput } from "./busWake";
import type { InputLedgerSession } from "./inputLedger/alignment";
import type { TimelineState } from "./timeline";

// Recognise the owner's own words only. No transcript or paths are copied to onboarding storage.
const files = /文件|檔案|资料夹|資料夾|代码|代碼|程式碼|源码|代码库|仓库|專案|ファイル|フォルダ|コード|파일|폴더|코드|файл|папк|(?<!\p{L})код(?:а|ом|е)?(?!\p{L})|\b(?:files?|folders?|code|repo|repository|directory|datei\w*|ordner|fichiers?|dossiers?|archivos?|carpetas?|c[oó]digo|arquivos?|pastas?|cartell[ae]|codice)\b/iu;
const longTerm = /长期|長期|持续维护|持續維護|長く続け|장기|à long terme|долгосроч|на постоянной основе|\b(?:long[- ]term|ongoing|over time|langfristig\w*|a largo plazo|a longo prazo|a lungo termine)\b/iu;

// Some runtimes bind the owner's message to a turn in the input ledger before its native item is visible.
export function ownerTurns(records?: InputLedgerSession["records"]) {
  const result = new Map<string, string>();
  for (const record of records?.values() ?? []) {
    if (record.kind === "owner" && record.surface === "timeline" && record.turnId && !isBusWakeInput(record)) {
      result.set(record.turnId, record.preview ?? "");
    }
  }
  return result;
}

export function conversationProgress(timeline: TimelineState | null, owners?: ReadonlyMap<string, string>) {
  let replies = 0;
  let latest = "";
  let ownerSeen = false;
  if (!timeline) return { replies, latest };
  const { turns, entries } = timeline;
  for (let i = turns.length - 1; i >= 0 && replies < 3; i--) {
    const turn = turns[i]!;
    let owner = owners?.has(turn.id) ?? false;
    if (owner && !ownerSeen) latest = owners?.get(turn.id) ?? "";
    let answer = false;
    for (const id of turn.entryIds) {
      const entry = entries.get(id);
      if (entry?.kind === "user" && !isBusWakeInput(entry)) {
        owner = true;
        if (!ownerSeen) latest = entry.text;
      }
      if (entry?.kind === "agent" && !entry.streaming && !entry.liveIncomplete && entry.text.trim()) answer = true;
    }
    ownerSeen ||= owner;
    if (owner && answer && turn.status === "completed") replies++;
  }
  return { replies, latest };
}

export function suggestion(text: string, replies: number, hasFolder: boolean, folderDismissed: boolean, projectDismissed: boolean) {
  if (!projectDismissed && (longTerm.test(text) || (hasFolder && replies >= 3))) return "project";
  if (!folderDismissed && files.test(text)) return "folder";
  return null;
}

// A trusted choice stays in this renderer. A restored/external page parameter cannot supply a path.
let choice: { host: string; path: string; token: string } | undefined;
export function prepareFolder(host: string, path: string) {
  choice = { host, path, token: crypto.randomUUID() };
  return choice.token;
}
export function preparedFolder(host: string, token: string | undefined): string | undefined {
  return choice && choice.host === host && choice.token === token ? choice.path : undefined;
}
