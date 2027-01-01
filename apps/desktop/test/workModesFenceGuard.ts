// The 构筑 write guard's checks (test/workModesFence.test.ts runs them on the module; test/workModesFenceMutations
// checks that they catch known ways around them). The module's code is read as a syntax tree (Vite's esbuild transform
// + parseAst), not as text snippets:
//   - bridge: one bridge write in the whole module (store.send), sending its `command` argument unchanged;
//   - send: called only by change (`{ ...opts.fence, actionId: newActionId(), change: what }`) and by replayChange (the
//     stored command and intent, unchanged);
//   - writes: every reference to a write function (change, saveAndActivate, replayChange — also under another import
//     name) is a direct call; no alias, re-export or namespace import; each call is in WRITES with the function it is in
//     and the fence it passes;
//   - fields: nothing assigns, deletes or builds a fence field except fence.ts's fenceOf / afterOwnWrite (bodies fixed);
//   - capture: the captured values are the ones WRITES says (an effect's answer, a write's own receipt), never rebound.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseAst, transformWithEsbuild } from "vite";

export const MODULE_DIR = join(__dirname, "../src/renderer/src/modules/work-modes");
export const readModule = (): Record<string, string> => Object.fromEntries(
  readdirSync(MODULE_DIR).filter((f) => /\.tsx?$/.test(f) && f !== "mock.ts").map((f) => [f, readFileSync(join(MODULE_DIR, f), "utf8")]),
);

type Node = { type: string; start: number; end: number; [k: string]: unknown };
interface Parsed { file: string; code: string; ast: Node }

/** Each write call: the file, the function it is in, and the fence it passes (fence.ts says where each is captured). */
export const WRITES: { file: string; in: string; call: string; fence: string }[] = [
  // 切换 / 关闭 / 恢复这一版 (标题栏, 页面确认, 历史 all pick the same switch): the head the effect was computed on.
  { file: "switching.ts", in: "runSwitch", call: "change", fence: "impact.fence" },
  // 撤销 of a switch (and of 保存并启用's activation): what that switch alone left.
  { file: "switching.ts", in: "offerSwitchUndo", call: "change", fence: "left" },
  // 保存: the head shown when it was clicked.
  { file: "DraftBar.tsx", in: "save", call: "change", fence: "fenceOf(head)" },
  // 保存并启用: the head the draft's effect was computed on…
  { file: "DraftBar.tsx", in: "run", call: "saveAndActivate", fence: "confirm.fence" },
  { file: "store.ts", in: "saveAndActivate", call: "change", fence: "opts.fence" },
  // …and its activation: what that save alone left.
  { file: "store.ts", in: "saveAndActivate", call: "change", fence: "expected" },
  // 新建构筑: the head shown when it was clicked.
  { file: "NewLoadout.tsx", in: "save", call: "change", fence: "fenceOf(head)" },
  // A lost reply: the stored command, as it was (no fence of its own).
  { file: "Page.tsx", in: "Loaded", call: "replayChange", fence: "<replay>" },
];
const WRITE_FUNCTIONS = ["change", "saveAndActivate", "replayChange"];
const FENCE_FIELD = /^expected(Revision|Roster|DirectorEpoch)$/;

async function parse(all: Record<string, string>): Promise<Parsed[]> {
  return Promise.all(Object.entries(all).map(async ([file, text]) => {
    const { code } = await transformWithEsbuild(text, file, { loader: file.endsWith(".tsx") ? "tsx" : "ts", jsx: "automatic", format: "esm", target: "esnext" });
    return { file, code, ast: parseAst(code) as unknown as Node };
  }));
}

/** Every node with its ancestors (nearest first). */
function* walk(node: Node, up: Node[] = []): Generator<[Node, Node[]]> {
  yield [node, up];
  for (const [k, v] of Object.entries(node)) {
    if (k === "type" || k === "start" || k === "end") continue;
    for (const c of Array.isArray(v) ? v : [v]) if (c && typeof c === "object" && typeof (c as Node).type === "string") yield* walk(c as Node, [node, ...up]);
  }
}
const text = (p: Parsed, n: Node) => p.code.slice(n.start, n.end).replace(/\s+/g, "");
const nameOf = (n: unknown): string | undefined => (n as { name?: string } | null)?.name ?? (n as { value?: string } | null)?.value;
/** The name of the nearest named function around a node (an anonymous callback belongs to the function it is in). */
function owner(up: Node[]): string {
  for (let i = 0; i < up.length; i++) {
    const n = up[i]!;
    if (n.type === "FunctionDeclaration" && n.id) return nameOf(n.id)!;
    if ((n.type === "ArrowFunctionExpression" || n.type === "FunctionExpression") && up[i + 1]?.type === "VariableDeclarator") return nameOf(up[i + 1]!.id) ?? "?";
  }
  return "<module>";
}
/** Whether an Identifier node is a reference (not a property name, a member's property, or a specifier's other name). */
function isReference(n: Node, parent: Node | undefined): boolean {
  if (!parent) return true;
  if (parent.type === "MemberExpression" && parent.property === n && !parent.computed) return false;
  if (parent.type === "Property" && parent.key === n && !parent.computed && !parent.shorthand) return false;
  if (parent.type === "MethodDefinition" && parent.key === n) return false;
  if ((parent.type === "ImportSpecifier" || parent.type === "ExportSpecifier") && parent.local !== n) return false;
  return true;
}
const fnNamed = (p: Parsed, name: string) => [...walk(p.ast)].find(([n]) => n.type === "FunctionDeclaration" && nameOf(n.id) === name)?.[0];

export interface GuardProblems { bridge: string[]; send: string[]; writes: string[]; fields: string[]; capture: string[] }

export async function fenceGuard(sources: Record<string, string>): Promise<GuardProblems> {
  const parsed = await parse(sources);
  const file = (name: string) => parsed.find((p) => p.file === name)!;
  const store = file("store.ts");
  const out: GuardProblems = { bridge: [], send: [], writes: [], fields: [], capture: [] };

  // bridge
  for (const p of parsed) {
    const n = p.code.split("workModesChange").length - 1;
    if (p.file !== "store.ts" && n) out.bridge.push(`${p.file}: mentions workModesChange ${n}×`);
    if (p.file === "store.ts" && n !== 1) out.bridge.push(`store.ts: mentions workModesChange ${n}× (one call only)`);
  }
  const bridgeCalls = [...walk(store.ast)].filter(([n]) => n.type === "CallExpression" && text(store, n.callee as Node).endsWith(".workModesChange"));
  for (const [call, up] of bridgeCalls) {
    if (owner(up) !== "send") out.bridge.push(`bridge call in ${owner(up)}`);
    if (text(store, call) !== "hostApi(hostId).workModesChange(projectId,command)") out.bridge.push(`bridge call sends ${text(store, call)}`);
  }
  const send = fnNamed(store, "send");
  if (!send) out.bridge.push("store.ts: no function send");
  else for (const [n] of walk(send)) {
    if ((n.type === "AssignmentExpression" && /^command\b/.test(text(store, n.left as Node))) || (n.type === "VariableDeclarator" && nameOf(n.id) === "command")) out.bridge.push(`send rebinds command: ${text(store, n)}`);
  }

  // send
  const sendRefs = [...walk(store.ast)].filter(([n, up]) => n.type === "Identifier" && n.name === "send" && isReference(n, up[0]) && !(up[0]?.type === "FunctionDeclaration" && up[0].id === n));
  const sendCalls = sendRefs.map(([n, up]) => `${owner(up)}: ${up[0]?.type === "CallExpression" && up[0].callee === n ? text(store, up[0]) : `<not a call: ${text(store, up[0]!)}>`}`);
  const expectedSend = ["change: send(hostId,projectId,{...opts.fence,actionId:newActionId(),change:what},opts.intent)", "replayChange: send(hostId,projectId,u.command,u.intent)"];
  if (JSON.stringify(sendCalls) !== JSON.stringify(expectedSend)) out.send.push(`send is called as ${JSON.stringify(sendCalls)}`);
  const replay = fnNamed(store, "replayChange");
  if (!replay || !text(store, replay).includes("constu=useWorkModesStore.getState().uncertain[key];")) out.send.push("replayChange does not send the stored command");

  // writes
  const found: string[] = [];
  for (const p of parsed) {
    const names = new Map<string, string>(p.file === "store.ts" ? WRITE_FUNCTIONS.map((w) => [w, w]) : []);
    for (const [n] of walk(p.ast)) {
      if (n.type !== "ImportDeclaration" || nameOf(n.source) !== "./store") continue;
      for (const s of n.specifiers as Node[]) {
        if (s.type === "ImportNamespaceSpecifier") out.writes.push(`${p.file}: namespace import of ./store`);
        const imported = nameOf(s.imported);
        if (imported && WRITE_FUNCTIONS.includes(imported)) names.set(nameOf(s.local)!, imported);
      }
    }
    for (const [n, up] of walk(p.ast)) {
      if (n.type === "ExportNamedDeclaration" && n.source) out.writes.push(`${p.file}: re-export from ${nameOf(n.source)}`);
      if (n.type === "ExportSpecifier" && names.has(nameOf(n.local)!) && nameOf(n.exported) !== nameOf(n.local)) out.writes.push(`${p.file}: ${nameOf(n.local)} exported as ${nameOf(n.exported)}`);
      if (n.type !== "Identifier" || !names.has(n.name as string) || !isReference(n, up[0])) continue;
      const parent = up[0];
      if (parent?.type === "FunctionDeclaration" && parent.id === n) continue;
      if (parent?.type === "ImportSpecifier" || parent?.type === "ExportSpecifier") continue;
      if (parent?.type !== "CallExpression" || parent.callee !== n) { out.writes.push(`${p.file}: ${n.name} used other than as a call (${text(p, parent!)})`); continue; }
      const call = names.get(n.name as string)!;
      let fence = "<replay>";
      if (call !== "replayChange") {
        const opts = (parent.arguments as Node[])[3];
        const prop = opts?.type === "ObjectExpression" ? (opts.properties as Node[]).find((q) => q.type === "Property" && nameOf(q.key) === "fence") : undefined;
        fence = prop ? text(p, prop.value as Node) : `<no fence literal: ${opts ? text(p, opts) : "none"}>`;
      }
      found.push(`${p.file} · ${owner(up)} · ${call} · ${fence}`);
    }
  }
  const listed = WRITES.map((w) => `${w.file} · ${w.in} · ${w.call} · ${w.fence.replace(/\s+/g, "")}`).sort();
  for (const f of found.sort()) if (!listed.includes(f)) out.writes.push(`not listed: ${f}`);
  for (const l of listed) if (found.filter((f) => f === l).length !== listed.filter((x) => x === l).length) out.writes.push(`listed ${listed.filter((x) => x === l).length}×, found ${found.filter((f) => f === l).length}×: ${l}`);

  // fields
  for (const p of parsed) {
    for (const [n, up] of walk(p.ast)) {
      const fieldOf = (m: Node | undefined) => m?.type === "MemberExpression" && FENCE_FIELD.test(nameOf(m.property) ?? "");
      if (n.type === "AssignmentExpression" && fieldOf(n.left as Node)) out.fields.push(`${p.file}: assigns ${text(p, n)}`);
      if (n.type === "UpdateExpression" && fieldOf(n.argument as Node)) out.fields.push(`${p.file}: updates ${text(p, n)}`);
      if (n.type === "UnaryExpression" && n.operator === "delete" && fieldOf(n.argument as Node)) out.fields.push(`${p.file}: deletes ${text(p, n)}`);
      if (n.type === "CallExpression" && /^(Object\.(assign|defineProperty|defineProperties)|Reflect\.(set|defineProperty))$/.test(text(p, n.callee as Node))) out.fields.push(`${p.file}: ${text(p, n.callee as Node)}`);
      if (n.type === "Property" && FENCE_FIELD.test(nameOf(n.key) ?? "")) {
        const where = owner(up);
        if (!(p.file === "fence.ts" && (where === "fenceOf" || where === "afterOwnWrite"))) out.fields.push(`${p.file}: builds a fence field in ${where}: ${text(p, n)}`);
      }
    }
  }
  const fence = file("fence.ts");
  const body = (name: string) => {
    const d = [...walk(fence.ast)].find(([n]) => n.type === "VariableDeclarator" && nameOf(n.id) === name)?.[0];
    return d ? text(fence, d.init as Node) : "<missing>";
  };
  if (body("fenceOf") !== "(head)=>({expectedRevision:head.revision,expectedRoster:head.roster,expectedDirectorEpoch:head.directorEpoch})") out.fields.push(`fenceOf is ${body("fenceOf")}`);
  if (body("afterOwnWrite") !== "(fence,receipt)=>({...fence,expectedRevision:receipt.revision})") out.fields.push(`afterOwnWrite is ${body("afterOwnWrite")}`);

  // capture
  const code = (f: string) => file(f).code.replace(/\s+/g, "");
  const must: [string, string][] = [
    ["switching.ts", '{status:"ok",impact:r.value.impact,fence:fenceOf(r.value.head),active:r.value.head.active}'],
    ["switching.ts", 'constintent={kind:"switch",pick,before:impact.active,fence:impact.fence};'],
    ["switching.ts", "constleft=afterOwnWrite(intent.fence,result.receipt);"],
    ["store.ts", "constexpected=afterOwnWrite(opts.fence,saved.value.receipt);"],
    ["DraftBar.tsx", 'setConfirm({status:"ok",snapshot,impact:r.value.impact,fence:fenceOf(r.value.head),active:r.value.head.active})'],
  ];
  for (const [f, s] of must) if (!code(f).includes(s)) out.capture.push(`${f}: missing ${s}`);
  for (const [f, name] of [["switching.ts", "left"], ["store.ts", "expected"], ["switching.ts", "intent"], ["switching.ts", "impact"], ["DraftBar.tsx", "confirm"]] as const) {
    const p = file(f);
    for (const [n] of walk(p.ast)) if (n.type === "AssignmentExpression" && text(p, n.left as Node) === name) out.capture.push(`${f}: rebinds ${name}`);
  }
  return out;
}
