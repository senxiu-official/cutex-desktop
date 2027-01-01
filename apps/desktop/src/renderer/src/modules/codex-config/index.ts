// MCP 与技能 is one switchable module. MCP has two tabs, with separate pages for skills, plugins and hooks.
// Old overview links resolve to the MCP host page in settingsNav.
import { Anchor } from "lucide-react";
import { ICONS } from "@cutex-desktop/ui-icons";
import { defineModule } from "../slots";
import { lazyPage } from "../../lib/lazyPage";

// Loaded on first open (lib/lazyPage).
const McpPage = lazyPage(() => import("../../components/settings/CapabilitiesSettings").then((m) => m.McpPage));
const RegisteredMcpPage = lazyPage(() => import("../../components/settings/RegisteredMcpSettings").then((m) => m.RegisteredMcpPage));
const RegisteredMcpServicesSubPage = lazyPage(() => import("../../components/settings/RegisteredMcpSettings").then((m) => m.RegisteredMcpServicesSubPage));
const RegisteredMcpGrantsSubPage = lazyPage(() => import("../../components/settings/RegisteredMcpSettings").then((m) => m.RegisteredMcpGrantsSubPage));
const SkillsPage = lazyPage(() => import("../../components/settings/RuntimeConfigSettings").then((m) => m.RuntimeSkillsPage));
const HooksPage = lazyPage(() => import("../../components/settings/CapabilitiesSettings").then((m) => m.HooksPage));
const PluginsPage = lazyPage(() => import("../../components/settings/PluginsSettings").then((m) => m.PluginsPage));

export default defineModule({
  id: "codex-config",
  titleKey: "codex-config.title",
  descriptionKey: "codex-config.description",
  contributes: {
    "settings.page": [
      { id: "codex-config.plugins", page: "plugins", group: "agents", order: 511, icon: ICONS.plugin, titleKey: "codex-config.plugins", source: "codex", hintKey: "settings.pageHint.plugins", Page: PluginsPage, keywords: ["codex-config.plugins.tab.browse", "codex-config.plugins.market.add"] },
      { id: "codex-config.mcp", page: "mcp", group: "agents", order: 512, icon: ICONS.mcp, titleKey: "codex-config.mcp", source: "codex", hintKey: "settings.pageHint.mcp", Page: McpPage,
        keywords: ["settings.mcp.hostTab", "runtimeConfig.nav", "runtimeConfig.oldName", "settings.scope.codex.short", "runtimeConfig.plugins", "runtimeConfig.skills", "runtimeConfig.mcp", "runtimeConfig.hooks"],
        sections: [{ anchor: "sync", titleKey: "codex-config.plugins.sync", keywords: ["codex-config.plugins.follow"] }, { anchor: "configured", titleKey: "codex-config.mcp.configured", keywords: ["codex-config.mcp.add", "codex-config.mcp.command", "codex-config.mcp.tokenEnv"] }, { anchor: "builtin", titleKey: "codex-config.mcp.builtin" }] },
      // 外部 MCP (cutex `registered-mcp`; owner 2026-12-02): registered services and who may switch them for which agent.
      { id: "codex-config.registered", page: "registered-mcp", group: "agents", order: 512.5, icon: ICONS.mcp, titleKey: "codex-config.registered", source: "host", hintKey: "codex-config.registered.pageHint", Page: RegisteredMcpPage, keywords: ["settings.mcp.externalTab"],
        // 全部服务 and one service's 授权 (long lists batch 1): the cards on the page show five.
        subPages: { services: { titleKey: "codex-config.registered.allServices", Page: RegisteredMcpServicesSubPage, anchors: ["registered-all"] }, grants: { titleKey: "codex-config.registered.grantsTitle", Page: RegisteredMcpGrantsSubPage, anchors: ["registered-grants-all"] } },
        sections: [{ anchor: "registered-all", titleKey: "codex-config.registered.allServices", keywords: ["codex-config.registered.services"] }, { anchor: "registered-grants-all", titleKey: "codex-config.registered.grantsTitle", keywords: ["codex-config.registered.grants", "codex-config.registered.canEnable", "codex-config.registered.canDisable"] }, { anchor: "registered", titleKey: "codex-config.registered.services", keywords: ["codex-config.registered.add", "codex-config.registered.grants", "codex-config.registered.dataScope"] }] },
      { id: "codex-config.skills", page: "skills", group: "agents", order: 513, icon: ICONS.toolSkill, titleKey: "codex-config.skills", source: "host", hintKey: "runtimeConfig.skills.pageHint", Page: SkillsPage, keywords: ["runtimeConfig.skills.copyTo", "runtimeConfig.skills.byRuntime"], sections: [{ anchor: "byRuntime", titleKey: "runtimeConfig.skills.byRuntime" }] },
      { id: "codex-config.hooks", page: "hooks", group: "agents", order: 514, icon: Anchor, titleKey: "codex-config.hooks", source: "codex", hintKey: "settings.pageHint.hooks", Page: HooksPage, keywords: ["codex-config.hooks.trust", "codex-config.hooks.revoke"] },
    ],
  },
});
