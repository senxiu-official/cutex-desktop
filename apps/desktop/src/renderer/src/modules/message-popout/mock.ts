// 浮窗位置 in the mock preview: three displays, the pref kept per page load
// as mock main keeps it. The popout windows themselves: `?desks` (dev/mockDesks popoutTicket).
import type { ShellState } from "../../../../shared/ipc";
import type { ModuleMock } from "../../dev/mockTypes";
import type { PopoutDisplayPref } from "../../../../shared/popoutDisplay";
import type { DisplayInfo } from "../../../../shared/alertDisplay";

// The same three as the 置顶提醒窗's picker (modules/notifications/mock): one a portrait side screen, one without a name.
const MOCK_DISPLAYS: DisplayInfo[] = [
  { id: 2528732444, key: "DELL U2720Q|3840x2160", label: "DELL U2720Q", width: 3840, height: 2160, portrait: false, primary: true },
  { id: 2779098405, key: "LG HDR 4K|3840x2160", label: "LG HDR 4K", width: 2160, height: 3840, portrait: true, primary: false },
  { id: 1, key: "|2560x1600", label: "", width: 2560, height: 1600, portrait: false, primary: false },
];

export function mockPopoutDisplays(state: ShellState): { displays: typeof MOCK_DISPLAYS; pref: PopoutDisplayPref } {
  return { displays: MOCK_DISPLAYS, pref: state.prefs.messagePopoutDisplay ?? { mode: "follow" } };
}

export function mockSetPopoutDisplay(state: ShellState, value: PopoutDisplayPref): ShellState {
  if (value.mode === "follow") delete state.prefs.messagePopoutDisplay;
  else state.prefs.messagePopoutDisplay = value;
  return structuredClone(state);
}

/**
 * `?popoutscene`: Eva's conversation is one turn whose messages show what a popout must render as in the conversation —
 * the owner's message with an agent and an artifact link, the reply with Markdown, code, formulas, a file link, an
 * artifact link and an agent link (dev/mockBridge routes Eva's thread here; `?popoutscene=<session>` another's).
 */
export function popoutSceneThread(): unknown {
  const now = Math.floor(Date.now() / 1000);
  const user = "帮我看一下 [regression-report.md v4](cutex:artifact/af-3f9a1c2e7b8d4e05a1c2d3e4f5a6b7c8@4) 的方差估计，顺便请 [@Astra](cutex:agent/cutex.ag-astra) 复核。";
  const reply = String.raw`## 方差估计

报告里用的是无偏样本方差 $s^2 = \frac{1}{n-1}\sum_{i=1}^{n}(x_i-\bar{x})^2$，样本量 $n = 48$ 时没有问题。

$$
\operatorname{Var}(\bar{x}) = \frac{\sigma^2}{n}
$$

- 计算在 [stats.ts](apps/desktop/src/renderer/src/lib/stats.ts:42)，**只改了分母**；
- 背景材料见 [方差 - 维基百科](https://zh.wikipedia.org/wiki/方差)；
- [@Astra](cutex:agent/cutex.ag-astra) 已经确认。

` + "```ts\nexport function variance(xs: number[]): number {\n  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;\n  return xs.reduce((a, x) => a + (x - mean) ** 2, 0) / (xs.length - 1);\n}\n```";
  return {
    thread: {
      id: "thread-popout-scene",
      turns: [
        {
          id: "popout-t1",
          status: "completed",
          startedAt: now - 600,
          completedAt: now - 560,
          items: [
            { type: "userMessage", id: "popout-u1", content: [{ type: "text", text: user }] },
            { type: "agentMessage", id: "popout-a1", text: reply },
          ],
        },
      ],
    },
  };
}

/** Nothing else of its own in the mock core (every modules/<id>/mock.ts exports one; dev/mockModules). */
export const mock: ModuleMock = {};
