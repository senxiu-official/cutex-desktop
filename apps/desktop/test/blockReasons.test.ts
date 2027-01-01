// @vitest-environment jsdom
// Review P1-7 (52e06fc19): a blocked step says what actually blocks it — 「先勾选…」 only when there is something to
// tick (button rule 2). The three dialogs' pure reason helpers, each state and the control (options, none ticked).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { batchApplyBlock } from "../src/renderer/src/lib/batchApplyBlock";
import { stopIdleBlock } from "../src/renderer/src/lib/stopIdle";
import { pickerBlock, type MemberCandidate } from "../src/renderer/src/lib/projectMembers";

describe("批量换模型: 应用", () => {
  const base = { sources: 2, source: true, targets: 3, target: true, rows: [{ block: null }], ticked: 0 };
  it.each([
    ["no source model in scope", { sources: 0, source: false, target: false, targets: null, rows: [] }, "noSources"],
    ["nothing chosen yet", { source: false, target: false, targets: null, rows: [] }, "pickFirst"],
    ["source only", { target: false, rows: [] }, "pickFirst"],
    ["no other model on the account", { targets: 0, target: false, rows: [] }, "noTargets"],
    // Review 083af0269 P2: a failed read is not 「no other model」 (chooseSource stores catalog=[] with the error).
    ["the model list could not be read", { targets: 0, catalogFailed: true, target: false, rows: [] }, "catalogFailed"],
    ["read failed, no source chosen yet", { source: false, catalogFailed: true, target: false, targets: null, rows: [] }, "pickFirst"],
    ["nobody on that model", { rows: [] }, "noneToChange"],
    ["every listed agent blocked (an offline Claude)", { rows: [{ block: "claudeOffline" }] }, "allBlocked"],
    ["options there, none ticked (control)", {}, "tickFirst"],
    ["ticked", { ticked: 1 }, null],
  ] as const)("%s", (_case, patch, expected) => {
    expect(batchApplyBlock({ ...base, ...patch })).toBe(expected);
  });
});

describe("下线空闲: 下线", () => {
  it("as the empty list says; 先勾选 only with something to tick", () => {
    expect(stopIdleBlock(0, 0, 0)).toBe("noneOnline");
    expect(stopIdleBlock(0, 1, 0)).toBe("none");
    expect(stopIdleBlock(2, 1, 0)).toBe("pickFirst");
    expect(stopIdleBlock(2, 0, 1)).toBeNull();
  });
});

describe("成员选择器: 添加 / 设为主管", () => {
  const c = (id: string, pickable: boolean) => ({ row: { id }, pickable }) as unknown as MemberCandidate;
  it("by what blocks it, the control last", () => {
    expect(pickerBlock("director", [], [], 0)).toBe("noMembers");
    expect(pickerBlock("add", [], [], 0)).toBe("noCandidates");
    expect(pickerBlock("add", [c("a", false)], [c("a", false)], 0)).toBe("nonePickable");
    expect(pickerBlock("director", [c("a", false)], [c("a", false)], 0)).toBe("nonePickable");
    expect(pickerBlock("add", [c("a", true), c("b", false)], [c("b", false)], 0)).toBe("filtered");
    expect(pickerBlock("add", [c("a", true)], [c("a", true)], 0)).toBe("pickFirst");
    // A choice the filters now hide still counts.
    expect(pickerBlock("add", [c("a", true)], [], 1)).toBeNull();
  });
  // Review 083af0269 P3: nothing pickable and a search that matches nothing — no row to read a reason from, and
  // widening the filters cannot help: lead to other members / 新建成员 instead of 「原因见各行」.
  it("nothing pickable and no row shown: not 「see each row」", () => {
    // 更换主管 with only the current Director, a search matching nothing.
    expect(pickerBlock("director", [c("dir", false)], [], 0)).toBe("noneVisible");
    // 添加成员 listing only agents already in other projects, a search matching nothing.
    expect(pickerBlock("add", [c("a", false), c("b", false)], [], 0)).toBe("noneVisible");
    // Control: the same rows shown still point at them.
    expect(pickerBlock("director", [c("dir", false)], [c("dir", false)], 0)).toBe("nonePickable");
  });
  it("the picker words it per mode and leads 更换主管 to adding members", () => {
    const picker = readFileSync(join(process.cwd(), "src/renderer/src/modules/projects/MemberPicker.tsx"), "utf8");
    expect(picker).toMatch(/block === "noneVisible" \? \(mode === "add" \? "projects\.picker\.blocked\.noneAddable" : "projects\.picker\.blocked\.noOtherMembers"\)/);
    expect(picker).toMatch(/onBlocked=\{block === "noMembers" \|\| \(block === "noneVisible" && mode === "director"\) \? onAddFirst/);
  });
});
