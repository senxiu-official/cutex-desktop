// Where a reference points, as text — what a row shows under its label and what 复制位置 copies (§五: a file is
// 「主机名 · 路径」, host names resolved from the stable host id).
import { hostLabel } from "../../lib/stopIdle";
import { artifactRef } from "../../../../shared/artifactStore";
import type { AgendaRefTarget } from "../../../../shared/agendas";
import { filePlace } from "./model";

export function refPlace(t: AgendaRefTarget): string {
  switch (t.kind) {
    case "file": return filePlace(hostLabel(t.hostId), t.absolutePath);
    case "artifact": return `${hostLabel(t.hostId)} · ${artifactRef(t.artifactId, t.version)}`;
    case "service": return `${hostLabel(t.hostId)} · ${t.slug}`;
    case "delegation": return `${hostLabel(t.hostId)} · ${t.askId}`;
    case "url": return t.url;
    case "other": return t.code;
  }
}
