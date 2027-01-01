// A path cut for a one-line display (owner 2026-12-06, 新项目位置 wrapping mid-word): the head (drive / root and the
// folders) and the last segment, so a middle ellipsis keeps both ends. Pure: unit-tested.

/** `C:\a\b\last` → ["C:\a\b\", "last"]; a trailing separator stays with the last segment; no separator → ["", path]. */
export function splitLastSegment(path: string): [head: string, tail: string] {
  const trimmed = path.replace(/[\\/]+$/, "");
  const i = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  if (i < 0) return ["", path];
  return [path.slice(0, i + 1), path.slice(i + 1)];
}
