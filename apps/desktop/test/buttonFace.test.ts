// The shared button faces (components/Button `btnFace`) give one text colour per state. Two same-specificity colour
// utilities on one element resolve by their order in the compiled CSS, not by the order in the class string:
// `text-danger` sorts before `text-foreground` / `text-muted` / `text-on-accent`, so the red that `btnFace` used to
// append never showed on a secondary or ghost button (review 2026-12-13, ui-design-language-method-review §2).
// Red text on a button is --danger-text: light --danger (#dc2626) is ≈ 4.1:1 on --surface-2, under the 4.5:1 target.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { compile } from "tailwindcss";
import { beforeAll, describe, expect, it } from "vitest";
import { ICON_GHOST, PANE_ICON_GHOST, TAG_BUTTON, btn, btnFace, type ButtonDanger, type ButtonVariant } from "../src/renderer/src/components/Button";
import { contrast } from "../src/renderer/src/lib/accent";

const RENDERER = resolve(__dirname, "../src/renderer/src");
const STYLES = join(RENDERER, "styles.css");
const css = readFileSync(STYLES, "utf8");

const VARIANTS: ButtonVariant[] = ["primary", "secondary", "ghost"];
const DANGERS: ButtonDanger[] = [false, true, "hover"];

let build: (candidates: string[]) => string;
beforeAll(async () => {
  const require = createRequire(resolve(__dirname, "../package.json"));
  const twDir = dirname(require.resolve("tailwindcss/package.json"));
  const compiler = await compile(css, {
    base: dirname(STYLES),
    loadStylesheet: async (id: string, base: string) => {
      const path = id === "tailwindcss" ? join(twDir, "index.css") : id.startsWith("tailwindcss/") ? join(twDir, `${id.slice(12)}.css`) : resolve(base, id);
      return { path, base: dirname(path), content: readFileSync(path, "utf8") };
    },
  });
  build = (candidates) => compiler.build(candidates);
});

/** Whether a utility (without its state prefix) sets the text colour, asked of Tailwind with the app's own @theme. */
const setsColour = new Map<string, boolean>();
function colourUtility(utility: string): boolean {
  let known = setsColour.get(utility);
  if (known === undefined) {
    const out = build([utility]);
    const escaped = utility.replace(/[^\w-]/g, (c) => `\\\\${c}`);
    const rule = out.match(new RegExp(`\\.${escaped} \\{([^}]*)\\}`))?.[1] ?? "";
    known = /(?:^|[\s;])color:/.test(rule);
    setsColour.set(utility, known);
  }
  return known;
}

/** Text-colour classes of a class string, grouped by state prefix ("" = at rest, "hover", "focus-visible", …). */
function colours(classes: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const token of classes.split(/\s+/).filter(Boolean)) {
    const at = token.lastIndexOf(":");
    const state = at < 0 ? "" : token.slice(0, at);
    const utility = token.slice(at + 1);
    if (!utility.startsWith("text-") || !colourUtility(utility)) continue;
    out.set(state, [...(out.get(state) ?? []), utility]);
  }
  return out;
}

const faces = () => [
  ...VARIANTS.flatMap((variant) => DANGERS.map((danger) => ({ name: `btnFace(${variant}, danger=${String(danger)})`, classes: btnFace({ variant, danger }) }))),
  ...VARIANTS.flatMap((variant) => DANGERS.map((danger) => ({ name: `btn(${variant}, icon, sm, danger=${String(danger)})`, classes: btn({ variant, danger, icon: true, size: "sm" }) }))),
  { name: "ICON_GHOST", classes: ICON_GHOST },
  { name: "PANE_ICON_GHOST", classes: PANE_ICON_GHOST },
  { name: "TAG_BUTTON", classes: TAG_BUTTON },
];

describe("shared button faces", () => {
  it("each face has at most one text colour per state (no two classes left to CSS order)", () => {
    const clashes: string[] = [];
    for (const { name, classes } of faces()) {
      for (const [state, list] of colours(classes)) if (list.length > 1) clashes.push(`${name} ${state || "rest"}: ${list.join(" + ")}`);
    }
    expect(clashes).toEqual([]);
  });

  it("a destructive face reads red at rest; primary is the solid red with white text", () => {
    for (const variant of ["secondary", "ghost"] as const) {
      const c = colours(btnFace({ variant, danger: true }));
      expect(c.get(""), variant).toEqual(["text-danger-text"]);
      expect(c.get("hover") ?? [], variant).toEqual([]);
    }
    const primary = btnFace({ variant: "primary", danger: true });
    expect(colours(primary).get("")).toEqual(["text-white"]);
    expect(primary).toMatch(/(?<![\w-])bg-danger-solid(?![\w/-])/);
    expect(primary).not.toMatch(/(?<![\w:-])bg-accent(?![\w-])/);
  });

  it("danger 'hover' keeps the quiet face and turns red on hover and keyboard focus alike", () => {
    for (const variant of ["secondary", "ghost"] as const) {
      const c = colours(btnFace({ variant, danger: "hover" }));
      expect(c.get(""), variant).toEqual([variant === "ghost" ? "text-muted" : "text-foreground"]);
      expect(c.get("hover"), variant).toEqual(["text-danger-text"]);
      expect(c.get("focus-visible"), variant).toEqual(["text-danger-text"]);
    }
  });

  it("danger 'hover' on a filled primary keeps the primary face", () => {
    expect(btnFace({ variant: "primary", danger: "hover" })).toBe(btnFace({ variant: "primary" }));
  });

  it("a plain ghost lights up the same way on hover and on keyboard focus", () => {
    const c = colours(btnFace({ variant: "ghost" }));
    expect(c.get("hover")).toEqual(c.get("focus-visible"));
  });

  it("the faces stay disabled-dimmed by the shared base (no colour swap while disabled)", () => {
    for (const { name, classes } of faces().filter((f) => f.name.startsWith("btn("))) {
      expect(classes, name).toContain("disabled:opacity-40");
      expect(colours(classes).has("disabled"), name).toBe(false);
    }
  });

  it("a blocked button (ReasonButton: aria-disabled, still focusable) dims like a disabled one", () => {
    for (const { name, classes } of faces().filter((f) => f.name.startsWith("btn("))) expect(classes.split(/\s+/), name).toContain("aria-disabled:opacity-40");
  });
});

describe("red button text has contrast on the button faces", () => {
  /** Each theme block's own values: :root (light) and the dark blocks. */
  const blocks = [...css.matchAll(/(:root[^{]*)\{([^}]*)\}/g)].map(([, selector, body]) => ({ selector: (selector ?? "").trim(), vars: Object.fromEntries([...(body ?? "").matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map((m) => [m[1], m[2]])) }));
  const light = blocks.find((b) => b.vars["danger-text"] && b.vars["surface-2"] && !/dark/.test(b.selector));
  const dark = blocks.find((b) => b.vars["danger-text"] && b.vars["surface-2"] && /dark/.test(b.selector));

  it("--danger-text is ≥ 4.5:1 on --bg and --surface-2 in the default light and dark themes", () => {
    for (const theme of [light, dark]) {
      expect(theme, "theme block").toBeTruthy();
      for (const face of ["bg", "surface-2"]) expect(contrast(theme!.vars["danger-text"]!, theme!.vars[face]!), `${theme!.selector} on --${face}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("the plain --danger stays under the target on light --surface-2 (why buttons say --danger-text)", () => {
    expect(contrast(light!.vars["danger"]!, light!.vars["surface-2"]!)).toBeLessThan(4.5);
  });
});

describe("callers do not stack a text colour on a shared face", () => {
  function* files(dir: string): Generator<string> {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) yield* files(path);
      else if (/\.tsx?$/.test(name)) yield path;
    }
  }
  /** A text colour utility, with or without a state prefix. */
  const COLOUR = /(?<![\w-])(?:[\w-]+:)*text-(?:danger|danger-text|warn|warn-text|accent|foreground|muted|subtle|ok|ok-text|on-accent|white)(?![\w/-])/;

  /** A second disabled / blocked dimming on top of the base's (two opacities in one state, again left to CSS order). */
  const DIM = /(?<![\w-])(?:aria-)?disabled:opacity-\d+(?![\w-])/;

  /** The rest of each class template after a shared face: `${btn(…)} hover:text-danger` → " hover:text-danger". */
  function afterFaces(): { file: string; text: string; rest: string }[] {
    const out: { file: string; text: string; rest: string }[] = [];
    for (const path of files(RENDERER)) {
      const source = readFileSync(path, "utf8");
      for (let at = source.indexOf("${btn"); at >= 0; at = source.indexOf("${btn", at + 5)) {
        if (!/^\$\{btn(?:Face|Shape)?\(/.test(source.slice(at, at + 13))) continue;
        const close = source.indexOf(")}", at);
        const end = source.indexOf("`", at);
        if (close < 0 || end < 0 || close > end) continue;
        out.push({ file: relative(RENDERER, path).replace(/\\/g, "/"), text: source.slice(at, end).slice(0, 100), rest: source.slice(close + 2, end) });
      }
    }
    return out;
  }

  // One walk of the renderer source for both checks, with its own time: a grouped run under load once took 10 s
  // (review 083af0269), the walk itself about 0.35 s.
  let scanned: ReturnType<typeof afterFaces> = [];
  beforeAll(() => {
    scanned = afterFaces();
  }, 30_000);

  it("no class template appends a text colour to btn() / btnFace() (say danger / danger: \"hover\" instead)", () => {
    const hits = scanned.filter((x) => !x.text.startsWith("${btnShape") && COLOUR.test(x.rest)).map((x) => `${x.file}: ${x.text}`);
    expect(hits).toEqual([]);
  });

  it("no class template adds its own disabled / blocked opacity after btn() / btnShape() (the base dims both)", () => {
    const hits = scanned.filter((x) => DIM.test(x.rest)).map((x) => `${x.file}: ${x.text}`);
    expect(hits).toEqual([]);
  });
});
