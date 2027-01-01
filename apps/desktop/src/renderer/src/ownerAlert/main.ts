import { isImeComposing, installImeGuards } from "../lib/ime";
import { installContentSelection } from "../lib/contentSelection";
import { installTips } from "../lib/tips";
// The big alert page (main/ownerAlert.ts; owner-notify `bigAlert`). Plain DOM, no React: it is a
// small always-on-top window. Talks only to `window.ownerAlert` (preload/ownerAlert.ts). Without that
// bridge (browser preview at /owner-alert.html) it shows sample alerts.
import "./ownerAlert.css";
import { isAppLocale, matchAppLocale } from "../../../shared/locales";
import { QUICK_METHODS, type OwnerAlertBridge, type OwnerAlertItem, type OwnerAlertLocale, type OwnerAlertQuick, type OwnerAlertState } from "../../../shared/ownerAlert";
import { displayOptionValue, displayText, prefOfOption, selectedOption } from "../../../shared/alertDisplay";
import { initialStem, twoLetterInitials } from "../lib/agentInitials";
import { letterTileRadius, letterTileSize, letterTileText } from "../lib/avatarDefault";
import { loadTheme } from "../lib/theme";
import { followStoredAccent } from "../lib/accent";
import { followStoredFonts } from "../lib/storedFonts";
import { alertStrings, chimeNotes, pickFirst, quickStrings, refsLine, timeLabel } from "./model";
import { previewQuick } from "./previewQuick";

installImeGuards(document);
installContentSelection(document);
// Its buttons' titles show as the app tip, as in every other window (040 §2.1).
installTips(window);

declare global {
  interface Window {
    ownerAlert?: OwnerAlertBridge;
  }
}

const bridge: OwnerAlertBridge = window.ownerAlert ?? previewBridge();

let state: OwnerAlertState = { locale: "zh-CN", sound: false, alerts: [] };
let index = 0;
let replying: string | null = null;
let draft = "";
let busy = false;
let error: string | null = null;
const seen = new Set<string>();
let first = true;
/** The gear's quick panel: open for the alert shown; its state from main (null while loading). */
let quickOpen = false;
let quick: OwnerAlertQuick | null = null;

const theme = loadTheme();
if (theme !== "system") document.documentElement.dataset.theme = theme;
// The owner's 外观 fonts, like the main window (the stylesheet falls back to its own stacks meanwhile).
followStoredFonts();
// …and its 强调色.
followStoredAccent();

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function setState(next: OwnerAlertState): void {
  const fresh = next.alerts.filter((a) => !seen.has(a.notificationId));
  for (const a of next.alerts) seen.add(a.notificationId);
  const currentId = state.alerts[index]?.notificationId;
  state = next;
  // Stay on the alert being read; a new one jumps to it.
  const target = fresh.length ? pickFirst(fresh).notificationId : currentId;
  const at = state.alerts.findIndex((a) => a.notificationId === target);
  index = at >= 0 ? at : Math.min(index, Math.max(0, state.alerts.length - 1));
  if (quickOpen && state.alerts[index]?.notificationId !== currentId) {
    quickOpen = false;
    quick = null;
  }
  if (replying && !state.alerts.some((a) => a.notificationId === replying)) {
    replying = null;
    draft = "";
  }
  const ringing = fresh.filter((a) => a.sound ?? state.sound);
  if (ringing.length) playChime(ringing.some((a) => a.level === "urgent"));
  first = false;
  render();
}

function render(): void {
  const t = alertStrings(state.locale);
  const root = document.getElementById("alert")!;
  root.replaceChildren();
  const alert = state.alerts[index];
  if (!alert) return;
  const card = el("div", `card level-${alert.level}`);
  card.append(el("div", "stripe"));

  const head = el("div", "head");
  // The agent's letter tile as in the app (components/Avatar, owner 2026-11-01): two letters, no fill, a neutral frame —
  // this window holds no sidebar, so no project prefix is skipped and the model colour is unknown.
  const avatar = el("div", "avatar");
  const edge = letterTileSize(40);
  const label = letterTileText(twoLetterInitials(initialStem(alert.agentName)), edge);
  const tile = el("span", "avatar-tile", label.text);
  Object.assign(tile.style, { width: `${edge}px`, height: `${edge}px`, borderRadius: `${letterTileRadius(edge)}px`, fontSize: `${label.fontSize}px`, letterSpacing: label.letterSpacing });
  avatar.append(tile);
  const who = el("div", "who");
  const nameRow = el("div", "name-row");
  nameRow.append(el("span", "name", alert.agentName), el("span", `badge badge-${alert.level}`, t.level[alert.level]));
  who.append(nameRow, el("div", "meta", `${alert.title || t.title} · ${timeLabel(alert.createdAt, Date.now(), state.locale)}`));
  head.append(avatar, who);
  if (state.alerts.length > 1) {
    const pager = el("div", "pager");
    const prev = el("button", "nav", "‹");
    prev.disabled = index === 0;
    prev.title = t.prev;
    prev.onclick = () => go(index - 1);
    const next = el("button", "nav", "›");
    next.disabled = index === state.alerts.length - 1;
    next.title = t.next;
    next.onclick = () => go(index + 1);
    pager.append(prev, el("span", "count", `${index + 1} / ${state.alerts.length}`), next);
    head.append(pager);
  }
  const q = quickStrings(state.locale);
  const gear = el("button", `nav gear${quickOpen ? " on" : ""}`);
  gear.title = q.settings;
  gear.setAttribute("aria-label", q.settings);
  gear.setAttribute("aria-expanded", String(quickOpen));
  gear.innerHTML = GEAR_SVG;
  gear.onclick = () => (quickOpen ? closeQuick() : openQuick(alert));
  head.append(gear);
  card.append(head);

  if (quickOpen) {
    renderQuick(card, alert);
    if (error) card.append(el("div", "error", error));
    root.append(card);
    return;
  }

  const body = el("div", "body selectable");
  body.append(el("div", "text", alert.text));
  const refs = refsLine(alert, t);
  if (refs) body.append(el("div", "refs", refs));
  card.append(body);

  if (replying === alert.notificationId) {
    const box = el("div", "reply");
    const area = el("textarea");
    area.value = draft;
    area.placeholder = t.replyPlaceholder;
    area.maxLength = 20000;
    area.oninput = () => {
      draft = area.value;
      send.disabled = busy || !draft.trim();
    };
    area.onkeydown = (e) => {
      if (isImeComposing(e)) return;
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        void sendReply(alert);
      } else if (e.key === "Escape") {
        replying = null;
        render();
      }
    };
    const row = el("div", "actions");
    const cancel = el("button", "btn", t.cancel);
    cancel.onclick = () => {
      replying = null;
      error = null;
      render();
    };
    const send = el("button", "btn primary", busy ? t.sending : t.send);
    send.disabled = busy || !draft.trim();
    send.onclick = () => void sendReply(alert);
    row.append(el("span", "hint", t.replyHint), cancel, send);
    box.append(area, row);
    card.append(box);
    queueMicrotask(() => area.focus());
  } else {
    const row = el("div", "actions");
    if (alert.needsReply) row.append(el("span", "needs", t.needsReply));
    else row.append(el("span", "spacer"));
    const open = el("button", "btn", t.open);
    open.disabled = busy;
    open.onclick = () => void run(() => bridge.open(alert.notificationId));
    row.append(open);
    if (alert.needsReply) {
      const reply = el("button", "btn", t.reply);
      reply.disabled = busy;
      reply.onclick = () => {
        replying = alert.notificationId;
        error = null;
        render();
      };
      row.append(reply);
    }
    const ack = el("button", "btn primary", t.ack);
    ack.disabled = busy;
    ack.onclick = () => void run(() => bridge.ack(alert.notificationId));
    row.append(ack);
    card.append(row);
  }
  if (error) card.append(el("div", "error", error));
  root.append(card);
}

// lucide "settings" (ISC), the app's gear.
const GEAR_SVG =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>';

// lucide "check" and "info" (ISC), as the app draws them.
const CHECK_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
const INFO_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>';

function openQuick(alert: OwnerAlertItem): void {
  quickOpen = true;
  quick = null;
  replying = null;
  error = null;
  render();
  void bridge.quick(alert.notificationId).then(
    (r) => {
      // An alert already gone answers { ok: true }: the panel waits for the next state.
      if (quickOpen && "displays" in r && state.alerts[index]?.notificationId === alert.notificationId) {
        quick = r;
        render();
      }
    },
    (e) => {
      error = e instanceof Error ? e.message : String(e);
      render();
    },
  );
}

function closeQuick(): void {
  quickOpen = false;
  quick = null;
  error = null;
  render();
}

/** Main answers a change with the panel's new state, or a refusal (shown on the error line, raw). */
async function quickChange(change: () => Promise<OwnerAlertQuick | { ok: true } | { ok: false; message: string }>): Promise<void> {
  busy = true;
  error = null;
  render();
  try {
    const r = await change();
    if ("displays" in r) quick = r;
    else if (!r.ok) error = r.message;
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  } finally {
    busy = false;
    render();
  }
}

/** 显示位置 (this device) and the shown alert's level methods on its host; 全部设置… / 完成. */
function renderQuick(card: HTMLElement, alert: OwnerAlertItem): void {
  const q = quickStrings(state.locale);
  const panel = el("div", "quick");
  card.append(panel);
  const current = quick;
  if (!current) {
    panel.append(el("div", "q-note", "…"));
    return;
  }

  const row = el("label", "q-row");
  row.append(el("span", "q-label", q.showOn));
  const select = el("select", "q-select");
  const add = (value: string, text: string) => {
    const o = el("option", undefined, text);
    o.value = value;
    select.append(o);
  };
  add("follow", q.follow);
  add("primary", q.primaryOption);
  current.displays.forEach((d, i) => add(displayOptionValue(d), displayText(d, i, q)));
  const picked = selectedOption(current.display, current.displays);
  if (picked === null && current.display.mode === "display") add("missing", q.missing.replace("{name}", current.display.label || q.numbered.replace("{n}", "?")));
  select.value = picked ?? "missing";
  select.disabled = busy;
  select.onchange = () => {
    const pref = prefOfOption(select.value, current.displays);
    // Main answers with the displays and the choice; the level methods shown stay this alert's.
    if (pref) void quickChange(async () => {
      const r = await bridge.setDisplay(pref);
      return "displays" in r ? { ...current, displays: r.displays, display: r.display } : r;
    });
  };
  row.append(select);
  panel.append(row);

  const methods = current.methods;
  if (methods && current.level) {
    const title = el("div", "q-title");
    title.append(el("span", undefined, q.levelMethods.replace("{level}", q.level[current.level])));
    const info = el("span", "q-info");
    info.innerHTML = INFO_SVG;
    info.title = q.savedInfo;
    info.setAttribute("aria-label", q.savedInfo);
    title.append(info);
    panel.append(title);
    const chips = el("div", "q-methods");
    for (const m of QUICK_METHODS) {
      const cell = methods[m];
      if (!cell) continue;
      const unpaired = m === "phone" && !current.phonePaired && !cell.on;
      const chip = el("button", `chip${cell.on ? " on" : ""}`);
      chip.setAttribute("aria-pressed", String(cell.on));
      const mark = el("span", "chip-mark");
      if (cell.on) mark.innerHTML = CHECK_SVG;
      chip.append(mark, el("span", undefined, q.method[m]));
      chip.disabled = busy || cell.fixed || unpaired;
      if (cell.fixed) chip.title = q.fixed;
      else if (unpaired) chip.title = q.unpaired;
      chip.onclick = () => void quickChange(() => bridge.setMethod(alert.notificationId, m, !cell.on));
      chips.append(chip);
    }
    panel.append(chips);
  } else {
    panel.append(el("div", "q-note", q.noMethods));
  }

  const actions = el("div", "actions");
  const all = el("button", "btn link", q.allSettings);
  all.onclick = () => void bridge.openSettings(alert.notificationId);
  const done = el("button", "btn primary", q.done);
  done.onclick = () => closeQuick();
  actions.append(all, el("span", "spacer"), done);
  card.append(actions);
}

function go(i: number): void {
  index = Math.max(0, Math.min(state.alerts.length - 1, i));
  quickOpen = false;
  quick = null;
  replying = null;
  error = null;
  render();
}

async function run(action: () => Promise<{ ok: true } | { ok: false; message: string }>): Promise<boolean> {
  busy = true;
  error = null;
  render();
  try {
    const r = await action();
    if (!r.ok) error = r.message;
    return r.ok;
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
    return false;
  } finally {
    busy = false;
    render();
  }
}

async function sendReply(alert: OwnerAlertItem): Promise<void> {
  const text = draft.trim();
  if (!text || busy) return;
  if (await run(() => bridge.reply(alert.notificationId, text))) {
    replying = null;
    draft = "";
    render();
  }
}

let audio: AudioContext | null = null;
/** A short generated chime (no audio assets); urgent rings twice. */
function playChime(urgent: boolean): void {
  try {
    audio ??= new AudioContext();
    const ctx = audio;
    const start = ctx.currentTime + 0.05;
    for (const note of chimeNotes(urgent)) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = note.freq;
      gain.gain.setValueAtTime(0.0001, start + note.at);
      gain.gain.exponentialRampToValueAtTime(0.25, start + note.at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.at + note.dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start + note.at);
      osc.stop(start + note.at + note.dur + 0.05);
    }
  } catch {
    // no audio device: silent
  }
}

/** Browser preview (no Electron): sample alerts, actions just drop them. */
function previewBridge(): OwnerAlertBridge {
  const params = new URLSearchParams(location.search);
  const raw = params.get("lang");
  const locale: OwnerAlertLocale = isAppLocale(raw) ? raw : matchAppLocale(navigator.language) ?? "en";
  const now = Date.now();
  let s: OwnerAlertState = {
    locale,
    sound: false,
    alerts: [
      { notificationId: "ntf-demo-1", agentId: "eva", agentName: "Eva", level: "urgent", notificationLevel: "urgent", text: "生产库迁移卡在第 3 步：`users` 表的外键约束和旧数据冲突。\n\n要我回滚到迁移前的快照，还是先手动清理那 12 行孤儿数据？", createdAt: new Date(now - 40_000).toISOString(), needsReply: true, delegation: "ask-42", job: null },
      { notificationId: "ntf-demo-2", agentId: "alden", agentName: "Alden", level: "attention", text: "Release build finished; the installer is on the share: \\\\build-share\\releases\\desktop\\2026-10-15\\nightly\\Cutex-Setup-0.0.0-nightly-x64-full-installer-with-debug-symbols.exe", createdAt: new Date(now - 5_000).toISOString(), needsReply: false, delegation: null, job: "job-7f3a" },
    ],
  };
  if (params.get("one") === "1") s = { ...s, alerts: s.alerts.slice(0, 1) };
  const demo = previewQuick(params);
  let listener: ((st: OwnerAlertState) => void) | null = null;
  const drop = async (id: string) => {
    s = { ...s, alerts: s.alerts.filter((a) => a.notificationId !== id) };
    listener?.(s);
    return { ok: true as const };
  };
  return {
    state: async () => s,
    onState: (l) => (listener = l),
    ack: drop,
    reply: drop,
    open: drop,
    quick: async () => demo.state(),
    setDisplay: async (display) => demo.setDisplay(display),
    setMethod: async (_id, method, on) => demo.setMethod(method, on),
    openSettings: async () => ({ ok: true as const }),
  };
}

bridge.onState(setState);
void bridge.state().then((s) => {
  // Sound only for alerts that arrive while the window is up, plus the first batch.
  if (first) setState(s);
});
setInterval(() => {
  if (state.alerts.length && !replying) render();
}, 30_000);
