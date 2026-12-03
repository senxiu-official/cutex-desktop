// The conversation's event vocabulary (owner 2026-12-03): one icon per kind of event, shared by 历史, 接下来 and 通知.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AlarmClock, ArrowLeftRight, Bell, ListChecks, MessageSquareText } from "lucide-react";
import { describe, expect, it } from "vitest";
import { EVENT_ICONS, taskVerbEvent } from "../src/renderer/src/lib/eventIcons";

const src = (rel: string) => readFileSync(join(__dirname, "../src/renderer/src", rel), "utf8");

describe("event icons", () => {
  it("gives each agent action its own icon instead of one clipboard", () => {
    expect(EVENT_ICONS[taskVerbEvent("delegate")]).toBe(ArrowLeftRight);
    expect(EVENT_ICONS[taskVerbEvent("tell")]).toBe(MessageSquareText);
    expect(EVENT_ICONS[taskVerbEvent("alarmSet")]).toBe(AlarmClock);
    expect(EVENT_ICONS[taskVerbEvent("ownerNotify")]).toBe(Bell);
    expect(EVENT_ICONS[taskVerbEvent("taskCreate" as never)]).toBe(ListChecks);
  });

  it("keeps every kind on a distinct icon", () => {
    const icons = Object.values(EVENT_ICONS);
    expect(new Set(icons).size).toBe(icons.length);
  });

  it("rows take their icon from the shared map, not their own choice", () => {
    expect(src("components/TaskRows.tsx")).not.toContain("ClipboardList");
    for (const rel of ["components/TaskRows.tsx", "components/BusMessage.tsx", "components/AdmissionRows.tsx", "components/DelegationQueue.tsx", "components/OwnerNotifyCard.tsx", "components/AgentToasts.tsx", "modules/personal-assistants/ShelfToday.tsx"]) {
      expect(src(rel), rel).toContain("lib/eventIcons");
    }
  });
});
