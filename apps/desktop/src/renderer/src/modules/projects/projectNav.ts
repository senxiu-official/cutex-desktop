// Links inside the 项目 page (other code opens it with services.ui.openPage("projects.page", …)).
import { services } from "../app";

export { openProject } from "../../lib/projectOpen";

/** A page that follows the current conversation (lib/projectFollow): another page of it, still following. */
export function openProjectFollow(tab?: string, part?: string) {
  services.ui.openPage("projects.page", { follow: "1", ...(tab ? { tab } : {}), ...(part ? { focus: part } : {}) });
}
