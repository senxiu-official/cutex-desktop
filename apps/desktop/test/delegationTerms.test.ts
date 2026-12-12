// Delegation visible terms (backend fix/delegation-visible-terms): the delegation service's new source name
// `cutex-delegations` is 委托系统 like the older `cutex-asks`; the owner sees and copies `delegation-…` ids while
// records, lookups and signed references keep the stored `ask-…` id; search takes either.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { approvalFacts, KNOWN_GRANTS } from "../src/renderer/src/lib/approvals";
import { zhHantCN } from "../src/renderer/src/i18n/zh-Hant-CN";
import { delegationDisplayId, parseIdRef } from "../src/renderer/src/lib/shortIds";
import { senderLabel, systemSender } from "../src/renderer/src/lib/systemSenders";
import { zhCN as zh } from "../src/renderer/src/modules/approvals/i18n";
import { en } from "../src/renderer/src/modules/approvals/i18n.en";

const SRC = join(__dirname, "../src/renderer/src");
const ID = "ask-5e89dd8c1a2b4c3d9e0f112233445566";
const read = (f: string) => readFileSync(join(SRC, f), "utf8");

describe("the delegation service's sender name", () => {
  it("cutex-delegations and cutex-asks are both 委托系统 / Delegation System", () => {
    for (const id of ["cutex-delegations", "cutex-asks"]) {
      expect(systemSender(id)).toBe("delegation");
      expect(systemSender(id, "service")).toBe("delegation");
      expect(senderLabel((k) => `<${k}>`, id, "service", id)).toBe("<system.delegation>");
    }
  });
});

describe("delegation ids on screen", () => {
  it("delegationDisplayId: ask- reads as delegation-; anything else unchanged", () => {
    expect(delegationDisplayId(ID)).toBe("delegation-5e89dd8c1a2b4c3d9e0f112233445566");
    expect(delegationDisplayId("delegation-5e89dd")).toBe("delegation-5e89dd");
    expect(delegationDisplayId("ask-review")).toBe("delegation-review");
    expect(delegationDisplayId("task-ask-1")).toBe("task-ask-1");
  });
  it("search takes both forms as the same delegation", () => {
    expect(parseIdRef(ID)).toEqual(parseIdRef(delegationDisplayId(ID)));
    expect(parseIdRef("delegation-5e89dd")?.kind).toBe("ask");
  });
  it("an approval card's delegation id fact shows delegation-…, monospaced; the record keeps ask-…", () => {
    const details = { askId: ID, title: "Build r302" };
    const fact = approvalFacts(details, "ask_delivery").find((f) => f.key === "askId");
    expect(fact).toEqual({ key: "askId", value: delegationDisplayId(ID), mono: true });
    expect(details.askId).toBe(ID);
    expect(zh["approvals.field.askId"]).toBe("委托编号");
    expect(en["approvals.field.askId"]).toBe("Delegation ID");
  });
  it("cutex's English grant sentence for a delegation (it says ask) shows in the owner's language", () => {
    const raw = "delivery of this one ask, once, under the target's existing permissions; each action in its turn still follows the target's approval policy";
    expect(KNOWN_GRANTS[raw]).toBe("approvals.grant.askDelivery");
    for (const text of [zh["approvals.grant.askDelivery"], en["approvals.grant.askDelivery"], zhHantCN["approvals.grant.askDelivery"]]) {
      expect(text).toBeTruthy();
      expect(text).not.toMatch(/ask/i);
    }
    expect(readFileSync(join(SRC, "modules/approvals/PendingApprovalCard.tsx"), "utf8")).toContain("f.key === \"grants\" && KNOWN_GRANTS[f.value] ? t(KNOWN_GRANTS[f.value]!) : f.value");
  });
  it("copied ids, rows, tooltips and the delivery-failed notice use the display id", () => {
    const rows = read("components/DelegationRows.tsx");
    expect(rows.match(/copyText\(delegationDisplayId\(/g)).toHaveLength(3);
    expect(rows).not.toMatch(/copyText\((row|item)\.askId\)/);
    expect(read("lib/delegationMenu.ts")).toContain("copyText(delegationDisplayId(d.askId))");
    expect(read("lib/delegationStore.ts")).toContain("asks: asks.map(delegationDisplayId).join(\", \")");
    expect(read("components/SidebarIdLookup.tsx")).toContain("{d.title || delegationDisplayId(d.askId)}");
    expect(read("modules/delegations/DetailView.tsx")).toContain("{d.title || delegationDisplayId(askId)}");
    expect(read("modules/approvals/UnconfirmedSteps.tsx")).toContain("{delegationDisplayId(askId)}");
  });
  it("approval inboxes match the record whichever prefix the approval carries, and open it by the original id", () => {
    const cont = read("modules/approvals/ContinuationInbox.tsx");
    expect(cont).toContain("askIdOf(ask.askId) === askIdOf(approval.delegationId)");
    expect(cont).toContain("api.ask(approval.delegationId)");
    const routing = read("modules/approvals/RoutingInbox.tsx");
    expect(routing).toContain("askIdOf(ask.askId) === askIdOf(record.delegationRef.id)");
    // The signed reference itself is never rewritten.
    expect(routing).toContain("api.ask(record.delegationRef.id)");
    expect(routing).not.toMatch(/delegationRef\.id\s*=/);
  });
});
