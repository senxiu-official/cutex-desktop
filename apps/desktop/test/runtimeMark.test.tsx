// @vitest-environment jsdom
// The conversation header's runtime mark (owner 2026-12-05): one coloured logo per runtime, from cutex's session runtime
// (never the model: ba-local-kimi is Codex running a Kimi model), the tooltip only the runtime's name; an unknown
// runtime a neutral mark with its raw name. lib/runtimeMark, components/RuntimeMark.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import type { SessionResource } from "@cutex-desktop/protocol";
import { runtimeMarkOf } from "../src/renderer/src/lib/runtimeMark";
import { PROVIDER_SVG } from "../src/renderer/src/lib/provider";
import { RuntimeMark } from "../src/renderer/src/components/RuntimeMark";
import { I18nProvider } from "../src/renderer/src/i18n";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const session = (s: Record<string, unknown>) => ({ cutexSessionId: "a", displayName: "A", ...s }) as unknown as SessionResource;
const codexNative = session({ native: { schema: { protocol: "codex-app-server" } }, runtime: { backend: "codex" }, model: "kimi-k2.6", profile: "kimi" });
const claude = session({ native: { schema: { protocol: "claude-app-server-subset" } }, runtime: { backend: "claude_subscription" } });
const kimi = session({ native: { schema: { protocol: "kimi-acp-subset" } }, runtime: { backend: "kimi" } });
const dsh = session({ native: { schema: { protocol: "dsh-acp-subset" } }, runtime: { backend: "dsh" } });
const gemini = session({ launchBinding: { runtime: "antigravity", profileId: "g", variantId: "v" } });

describe("each runtime: its logo and its name", () => {
  it("Codex, Claude Code, Kimi, DeepSeek (DSH), Gemini", () => {
    const zh = (s: SessionResource) => runtimeMarkOf(s, "zh-CN");
    expect([codexNative, claude, kimi, dsh, gemini].map((s) => [zh(s).runtime, zh(s).name])).toEqual([
      ["codex", "Codex"],
      ["claude", "Claude Code"],
      ["kimi", "Kimi"],
      ["dsh", "DeepSeek（DSH）"],
      ["antigravity", "Gemini"],
    ]);
    expect(runtimeMarkOf(dsh, "en").name).toBe("DeepSeek (DSH)");
    // The bundled LobeHub logos, without their own <title> (no second tooltip with the maker's name).
    const logo = (s: SessionResource) => runtimeMarkOf(s, "en").svg!;
    expect(logo(codexNative)).toBe(PROVIDER_SVG.codex.replace(/<title>[^<]*<\/title>/, ""));
    expect(logo(claude)).toContain("#D97757");
    expect(logo(dsh)).toContain("#4D6BFE");
    expect(logo(gemini)).toContain("#3186FF");
    for (const s of [codexNative, claude, kimi, dsh, gemini]) expect(logo(s)).not.toContain("<title>");
    // Kimi's white K follows the text colour (light theme).
    expect(logo(kimi)).toContain("#1783FF");
    expect(logo(kimi)).not.toContain('fill="#fff"');
    expect(logo(kimi)).toContain('fill="currentColor"');
  });

  it("a Native session running a Kimi model is Codex (the runtime, not the model)", () => {
    expect(runtimeMarkOf(codexNative, "zh-CN")).toMatchObject({ runtime: "codex", name: "Codex" });
  });

  it("an unknown runtime: the neutral mark, its raw name", () => {
    expect(runtimeMarkOf(session({ native: { schema: { protocol: "qwen-acp-subset" } } }), "en")).toEqual({ runtime: null, name: "qwen", svg: null });
    expect(runtimeMarkOf(session({ launchBinding: { runtime: "opencode" } }), "en")).toEqual({ runtime: null, name: "opencode", svg: null });
  });
});

describe("the mark as drawn", () => {
  const draw = (s: SessionResource) => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(h(I18nProvider, null, h(RuntimeMark, { session: s }))));
    const el = host.querySelector<HTMLElement>("[data-conv-item=runtime]")!;
    return { el, done: () => (act(() => root.unmount()), host.remove()) };
  };
  it("the tooltip is only the runtime's name; no words on screen; a fixed 14 px box", () => {
    for (const [s, name] of [[codexNative, "Codex"], [claude, "Claude Code"], [kimi, "Kimi"]] as const) {
      const { el, done } = draw(s);
      expect(el.dataset.tip).toBe(name);
      expect(el.getAttribute("aria-label")).toBe(name);
      expect(el.textContent).toBe("");
      expect(el.querySelector("title")).toBeNull();
      expect(el.querySelector("svg")).not.toBeNull();
      expect([el.style.width, el.style.height]).toEqual(["14px", "14px"]);
      done();
    }
  });
  it("unknown: the neutral icon, its raw name as the tooltip", () => {
    const { el, done } = draw(session({ launchBinding: { runtime: "opencode" } }));
    expect(el.dataset.runtime).toBe("unknown");
    expect(el.dataset.tip).toBe("opencode");
    expect(el.querySelector("svg")).not.toBeNull();
    done();
  });
});
