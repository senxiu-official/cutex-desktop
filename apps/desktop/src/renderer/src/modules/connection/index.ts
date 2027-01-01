// Core connection module: Settings → 主机: the list of hosts, add, groups, startup. One host's own page (its
// connection, users, devices, peers, ways in) opens from a row (shell.access).
import { defineModule } from "../slots";
import { ICONS } from "@cutex-desktop/ui-icons";
import { lazyPage } from "../../lib/lazyPage";
import { useOwnerDevicesNavBadge } from "../../components/settings/OwnerDevices";

// Loaded on first open (lib/lazyPage).
const HostsPage = lazyPage(() => import("../../components/settings/ConnectionSettings").then((m) => m.HostsPage));
const HostsSubPage = lazyPage(() => import("../../components/settings/ConnectionSettings").then((m) => m.HostsSubPage));
const HostGroupsSubPage = lazyPage(() => import("../../components/settings/HostGroupsSection").then((m) => m.HostGroupsSubPage));

export default defineModule({
  id: "connection",
  titleKey: "connection.title",
  descriptionKey: "connection.description",
  required: true,
  contributes: {
    "settings.page": [{ id: "connection.hosts", page: "hosts", group: "connection", order: 100, icon: ICONS.service, titleKey: "connection.page", source: "local", hintKey: "settings.pageHint.hosts", useBadge: useOwnerDevicesNavBadge, Page: HostsPage, keywords: ["host.list"],
      // 全部主机 (long lists batch 1) and 分组 (batch 2) in full (docs/ui/long-list.md §0): each card shows five.
      subPages: { all: { titleKey: "host.listAll", Page: HostsSubPage, anchors: ["hostList-all"] }, groups: { titleKey: "hostGroups.title", hintKey: "hostGroups.hint", Page: HostGroupsSubPage, anchors: ["hostGroups-all"] } }, sections: [{ anchor: "hostList", titleKey: "connection.page", keywords: ["host.color", "host.autoConnect", "connection.thisDevice", "connection.member"] }, { anchor: "hostList-all", titleKey: "host.listAll", keywords: ["host.list", "connection.thisDevice"] }, { anchor: "hostAdd", titleKey: "connection.add", keywords: ["titlebar.addSsh", "host.add.target", "host.add.port", "host.add.cutexPath"] }, { anchor: "hostGroups", titleKey: "hostGroups.title", keywords: ["hostGroups.new", "hostGroups.members", "hostGroups.color", "hostSwitcher.groups"] }, { anchor: "hostGroups-all", titleKey: "hostGroups.allTitle", keywords: ["hostGroups.title", "hostGroups.members", "hostSwitcher.groups"] }, { anchor: "hostStartup", titleKey: "host.startup", keywords: ["host.startOn", "host.marksSingle", "host.markLocal"] }] }],
  },
});
