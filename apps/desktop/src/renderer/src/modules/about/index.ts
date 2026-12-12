// About: the known issues list and the
// project card (repositories + star, install guide, license, third-party notices) on the shell's
// Settings → 关于 page (`settings.section` items; the version card on top stays the shell's). The changelog's versions
// before 0.2 (更早版本) sit at the end of Settings → 新功能, the one place for what is new (owner 2026-12-09). Static data
// only, no daemon calls; required so the known issues and the changelog are always reachable.
import { defineModule } from "../slots";
import { lazyPage } from "../../lib/lazyPage";

// Loaded on first open (lib/lazyPage).
const DebugSection = lazyPage(() => import("./DebugSection").then(m => m.DebugSection));
const KnownIssuesSection = lazyPage(() => import("./AboutSections").then((m) => m.KnownIssuesSection));
const ChangelogSection = lazyPage(() => import("./AboutSections").then((m) => m.ChangelogSection));
const AboutLinksSection = lazyPage(() => import("./AboutSections").then((m) => m.AboutLinksSection));

export default defineModule({
  id: "about",
  titleKey: "about.title",
  descriptionKey: "about.description",
  required: true,
  contributes: {
    "settings.section": [
      { id: "about.debug", page: "about", order: 50, titleKey: "debug.title", keywords: ["debug.title", "debug.recording"], Section: DebugSection },
      { id: "about.knownIssues", page: "about", order: 100, titleKey: "about.knownIssues", keywords: ["about.link.knownIssues"], Section: KnownIssuesSection },
      { id: "about.changelog", page: "whats-new", order: 900, titleKey: "about.changelog.older", keywords: ["about.changelog", "about.link.changelog", "about.changelog.keywords"], Section: ChangelogSection },
      { id: "about.links", page: "about", order: 300, titleKey: "about.links.section", keywords: ["about.license", "about.repos", "about.repo.star", "about.link.install", "about.thirdParty", "about.portraits"], Section: AboutLinksSection },
    ],
  },
});
