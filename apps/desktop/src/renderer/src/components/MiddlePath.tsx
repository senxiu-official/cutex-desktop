// A path on one line, cut in the middle (owner 2026-12-06): the drive / root and the last folder stay, the folders
// between give way to an ellipsis; the whole path on hover. Both parts are in the DOM, so copying the text gives the full
// path. Used where settings show a host path (新项目位置, the PA's 允许的位置 / default location).
import { splitLastSegment } from "../lib/pathSplit";

export function MiddlePath({ path, className = "" }: { path: string; className?: string }) {
  const [head, tail] = splitLastSegment(path);
  return (
    <span data-middle-path="" title={path} className={`flex min-w-0 whitespace-nowrap ${className}`}>
      {head && <span className="min-w-0 truncate">{head}</span>}
      <span className="max-w-full shrink-0 truncate">{tail}</span>
    </span>
  );
}
