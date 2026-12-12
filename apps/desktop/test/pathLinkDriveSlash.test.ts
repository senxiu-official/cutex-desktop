// Owner 2026-12-06 「路径解析bug」: a link written /C:/Users/... (URL style) was taken as a POSIX path, so a file inside
// the agent's Windows workspace showed 「不在…工作区内」. On a Windows host every drive form is the native C:\ path and
// the containment check compares normalised paths (case-insensitive, one separator, no .. escape); a Linux host keeps
// its real /C: path. lib/workspace resolveFileHref.
import { describe, expect, it } from "vitest";
import { resolveFileHref } from "../src/renderer/src/lib/workspace";

const ROOT = "C:\\Users\\sample\\.cutex\\project-workspaces\\example-local";
const FILE = "run/character-variant-preview/member-name-preview.html";
const NATIVE = `${ROOT}\\run\\character-variant-preview\\member-name-preview.html`;

describe("a Windows host: every drive form is the native path, inside the workspace", () => {
  const forms: [string, string][] = [
    ["URL style /C:/", `/C:/Users/sample/.cutex/project-workspaces/example-local/${FILE}`],
    ["URL style, lower-case drive", `/c:/users/sample/.cutex/project-workspaces/example-local/${FILE}`],
    ["file:///C:/", `file:///C:/Users/sample/.cutex/project-workspaces/example-local/${FILE}`],
    ["C:/ (forward slashes)", `C:/Users/sample/.cutex/project-workspaces/example-local/${FILE}`],
    ["C:\\ (native)", NATIVE],
    ["percent-encoded colon", `/C%3A/Users/sample/.cutex/project-workspaces/example-local/${FILE}`],
    ["percent-encoded file URL", `file:///C%3A/Users/sample/.cutex/project-workspaces/example-local/run/character-variant-preview/member%2Dname%2Dpreview.html`],
  ];
  for (const platform of ["windows", null] as const) {
    for (const [name, href] of forms) {
      it(`${name} (host OS ${platform ?? "unknown: the drive-letter root decides"})`, () => {
        const ref = resolveFileHref(href, ROOT, null, { platform })!;
        expect(ref.rel?.toLowerCase()).toBe(FILE);
        expect(ref.abs?.toLowerCase()).toBe(NATIVE.toLowerCase());
        // Copy path / insert: the native path (drive upper-case, backslashes).
        expect(ref.abs).toMatch(/^C:\\/);
        expect(ref.abs).not.toContain("/");
      });
    }
  }

  it("a line suffix survives the normalisation", () => {
    const ref = resolveFileHref(`/C:/Users/sample/.cutex/project-workspaces/example-local/${FILE}:12`, ROOT, null, { platform: "windows" })!;
    expect(ref).toMatchObject({ rel: FILE, line: 12 });
  });

  it("outside the workspace: native path, not inside", () => {
    const ref = resolveFileHref("/C:/Users/sample/Downloads/a.txt", ROOT, null, { platform: "windows" })!;
    expect(ref.rel).toBeNull();
    expect(ref.abs).toBe("C:\\Users\\sample\\Downloads\\a.txt");
  });

  it("a .. that leaves the workspace is outside (and shown resolved)", () => {
    const ref = resolveFileHref("/C:/Users/sample/.cutex/project-workspaces/example-local/run/../../other/secret.txt", ROOT, null, { platform: "windows" })!;
    expect(ref.rel).toBeNull();
    expect(ref.abs).toBe("C:\\Users\\sample\\.cutex\\project-workspaces\\other\\secret.txt");
    // A relative link that climbs out is no workspace file either.
    expect(resolveFileHref("../other/secret.txt", ROOT, null, { platform: "windows" })?.rel ?? null).toBeNull();
  });

  it("a sibling folder that shares the root's prefix is not inside", () => {
    expect(resolveFileHref("/C:/Users/sample/.cutex/project-workspaces/example-local2/x.md", ROOT, null, { platform: "windows" })!.rel).toBeNull();
  });
});

describe("a Linux host: /C: is a real directory there", () => {
  it("/C:/x stays a POSIX path, inside a POSIX root that holds it", () => {
    const ref = resolveFileHref("/C:/data/x.md", "/C:", null, { platform: "linux" })!;
    expect(ref.abs).toBe("/C:/data/x.md");
    expect(ref.rel).toBe("data/x.md");
  });
  it("never rewritten to a drive path, even when the desktop runs on Windows", () => {
    const ref = resolveFileHref("/C:/Users/x.md", "/home/jy/ws", null, { platform: "linux" })!;
    expect(ref.abs).toBe("/C:/Users/x.md");
    expect(ref.rel).toBeNull();
  });
  it("file:///home/x and case-sensitive containment as before", () => {
    expect(resolveFileHref("file:///home/jy/ws/a.md", "/home/jy/ws", null, { platform: "linux" })).toMatchObject({ abs: "/home/jy/ws/a.md", rel: "a.md" });
    expect(resolveFileHref("/home/jy/WS/a.md", "/home/jy/ws", null, { platform: "linux" })!.rel).toBeNull();
  });
});
