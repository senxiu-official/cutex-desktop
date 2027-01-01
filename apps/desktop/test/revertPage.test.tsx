// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { composerDraftKey, composerDrafts, insertComposerDraft, useComposerDraft } from "../src/renderer/src/lib/composerDrafts";
import { useRegisterRevertSender, useRevertSender } from "../src/renderer/src/lib/revertDraft";
import { agentPageKey, setAgentPageSub, setAgentPageTab, useAgentPageState } from "../src/renderer/src/lib/agentPageState";
import { REVERT_SUB, showRevert } from "../src/renderer/src/modules/conversation/revertNavigation";

describe("Revert under Progress", () => {
  it("targets a specific host and agent; Back leaves another agent's open page intact", () => {
    const key = agentPageKey("host1", "a");
    const other = agentPageKey("host2", "a");
    setAgentPageTab(key, "rules");
    setAgentPageSub(other, "other");
    showRevert("host1", "a");
    expect(useAgentPageState.getState().tab[key]).toBe("progress");
    expect(useAgentPageState.getState().sub[key]).toBe(REVERT_SUB);
    setAgentPageSub(key, null);
    expect(useAgentPageState.getState().sub[key]).toBeUndefined();
    expect(useAgentPageState.getState().sub[other]).toBe("other");
  });

  it("forgets the revert marker on deletion, including whitespace and leftover skill picks, and restores it on undo", () => {
    const key = composerDraftKey("host1", "clear");
    try {
      for (const text of ["", "  \n"]) {
        insertComposerDraft("host1", "clear", "restored", "revert");
        composerDrafts.update(key, "pickedSkills", [{ name: "skill", path: "SKILL.md" }]);
        composerDrafts.update(key, "text", text, { history: "step" });
        expect(composerDrafts.read(key).reverted).toBeUndefined();
        expect(composerDrafts.undo(key)?.reverted).toBe(true);
        composerDrafts.redo(key);
        composerDrafts.update(key, "text", "unrelated");
        expect(composerDrafts.read(key).reverted).toBeUndefined();
        composerDrafts.clear(key);
      }
    } finally { composerDrafts.clear(key); }
  });

  it("retains the marker while a restored draft still contains an image", () => {
    const key = composerDraftKey("host1", "image");
    try {
      insertComposerDraft("host1", "image", "restored", "revert");
      composerDrafts.update(key, "images", [{ id: "1", name: "test.png", preview: null, source: { kind: "path", path: "test.png" } }]);
      composerDrafts.update(key, "text", "");
      expect(composerDrafts.read(key).reverted).toBe(true);
      composerDrafts.update(key, "images", []);
      expect(composerDrafts.read(key).reverted).toBeUndefined();
    } finally { composerDrafts.clear(key); }
  });

  it("appends in order, shares edits and sends only via the matching, mounted, resumed composer", () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const root = createRoot(document.createElement("div"));
    const send = vi.fn();
    const key = composerDraftKey("host1", "a");
    insertComposerDraft("host1", "a", "existing");
    insertComposerDraft("host1", "a", "restored", "revert");
    expect(composerDrafts.read(key)).toMatchObject({ text: "existing\n\nrestored", reverted: true });
    let current: ReturnType<typeof useRevertSender>;
    function Probe({ host, reason }: { host: string; reason: string }) {
      const draft = useComposerDraft(host, "a");
      useRegisterRevertSender(host, "a", draft, reason, () => send(draft.text));
      current = useRevertSender("host1", "a");
      return null;
    }
    const render = (host: string, reason: string) => act(() => root.render(createElement(Probe, { host, reason })));
    const read = () => current;
    try {
      render("host2", "");
      expect(read()).toBeUndefined();
      render("host1", "paused");
      read()!.send();
      act(() => composerDrafts.update(key, "text", "", { fromRevert: true }));
      expect(read()).toBeUndefined();
      act(() => composerDrafts.update(key, "text", "edited", { fromRevert: true }));
      render("host1", "");
      expect(send).not.toHaveBeenCalled();
      const ready = read()!;
      ready.send();
      expect(send).toHaveBeenCalledExactlyOnceWith("edited");
      render("host2", "");
      ready.send();
      expect(send).toHaveBeenCalledTimes(1);
      act(() => composerDrafts.clear(key));
      insertComposerDraft("host1", "a", "next");
      expect(composerDrafts.read(key).reverted).toBeUndefined();
    } finally {
      act(() => root.unmount());
      composerDrafts.clear(key);
      vi.unstubAllGlobals();
    }
  });
});
