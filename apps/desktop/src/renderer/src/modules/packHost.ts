// The host object signed module packs read shared code from (docs/desktop-modules.md §23.6): the app's
// own React / zustand instances and the app files a pack may use, as namespace objects keyed by the
// specifier the pack builder records (`@cutex-desktop/app/<path under src/renderer/src>`). A pack never
// brings its own React; its build turns these imports into reads from this table.
//
// Listing a file here makes it part of what first-party packs can import. Adding one is safe; renaming or removing
// one (or an export a pack uses) is caught per pack by its host import list (checkHostImports) and the
// pack falls back to the bundled copy. Never list dev/, registry.ts or another module's directory.
// The public API (`@cutex-desktop/module-api`, §30) is not listed by hand: its part of the table is generated from that
// package, and it is all a module not built from this repository may read (checkPublicHostImports).
import { MODULE_API_VERSION, MODULE_PACK_HOST_GLOBAL, type ModulePackHost } from "@cutex-desktop/plugin-sdk";
import * as react from "react";
import * as reactJsxRuntime from "react/jsx-runtime";
import * as reactDom from "react-dom";
import * as zustand from "zustand";
import * as appBridge from "../bridge";
import * as appI18n from "../i18n";
import * as appStore from "../store";
import * as appModulesReact from "./react";
import * as appModulesSlots from "./slots";
import * as libAgentLook from "../lib/agentLook";
import * as libContextMenu from "../lib/contextMenu";
import * as libOwnerWindow from "../lib/ownerWindow";
import * as libHostGatingView from "../lib/hostGatingView";
import * as libHostPick from "../lib/hostPick";
import * as libSideServices from "../lib/sideServices";
import * as libStatus from "../lib/status";
import * as libTargetHost from "../lib/targetHost";
import * as libUseHostScope from "../lib/useHostScope";
import * as componentsHostPicker from "../components/HostPicker";
import * as componentsPage from "../components/Page";
import * as componentsServiceLogs from "../components/ServiceLogs";
import * as componentsSettingsForm from "../components/settings/Form";
import * as componentsStatusIcon from "../components/StatusIcon";
import * as libCopyFeedback from "../lib/copyFeedback";
import * as libDateText from "../lib/dateText";
import * as libHostLists from "../lib/hostLists";
import * as libLazyPage from "../lib/lazyPage";
import * as libMenus from "../lib/menus";
import * as libNciSetup from "../lib/nciSetup";
import * as libOwnerContext from "../lib/ownerContext";
import * as libRemoteJobs from "../lib/remoteJobs";
import * as libRemoteMode from "../lib/remoteMode";
import * as libSettingsDrafts from "../lib/settingsDrafts";
import * as libSettingsNav from "../lib/settingsNav";
import * as libTextNodes from "../lib/textNodes";
import * as libTime from "../lib/time";
import * as libUiFailure from "../lib/uiFailure";
import * as libViewHost from "../lib/viewHost";
import * as libComponentCard from "../lib/componentCard";
import * as componentsArmedButton from "../components/ArmedButton";
import * as componentsButton from "../components/Button";
import * as componentsComponentCard from "../components/ComponentCard";
import * as componentsEntityIcon from "../components/EntityIcon";
import * as componentsMaskedText from "../components/MaskedText";
import * as componentsTag from "../components/Tag";
import { MODULE_API_HOST } from "../moduleApi/hostTable.generated";

type Namespace = Readonly<Record<string, unknown>>;

export const PACK_HOST_MODULES: Readonly<Record<string, Namespace>> = Object.freeze({
  react,
  "react/jsx-runtime": reactJsxRuntime,
  "react-dom": reactDom,
  zustand,
  "@cutex-desktop/app/bridge": appBridge,
  "@cutex-desktop/app/i18n": appI18n,
  "@cutex-desktop/app/store": appStore,
  "@cutex-desktop/app/modules/react": appModulesReact,
  "@cutex-desktop/app/modules/slots": appModulesSlots,
  "@cutex-desktop/app/lib/agentLook": libAgentLook,
  "@cutex-desktop/app/lib/contextMenu": libContextMenu,
  "@cutex-desktop/app/lib/ownerWindow": libOwnerWindow,
  "@cutex-desktop/app/lib/hostGatingView": libHostGatingView,
  "@cutex-desktop/app/lib/hostPick": libHostPick,
  "@cutex-desktop/app/lib/sideServices": libSideServices,
  "@cutex-desktop/app/lib/status": libStatus,
  "@cutex-desktop/app/lib/targetHost": libTargetHost,
  "@cutex-desktop/app/lib/useHostScope": libUseHostScope,
  "@cutex-desktop/app/components/HostPicker": componentsHostPicker,
  "@cutex-desktop/app/components/Page": componentsPage,
  "@cutex-desktop/app/components/ServiceLogs": componentsServiceLogs,
  "@cutex-desktop/app/components/settings/Form": componentsSettingsForm,
  "@cutex-desktop/app/components/StatusIcon": componentsStatusIcon,
  "@cutex-desktop/app/lib/copyFeedback": libCopyFeedback,
  "@cutex-desktop/app/lib/dateText": libDateText,
  "@cutex-desktop/app/lib/hostLists": libHostLists,
  "@cutex-desktop/app/lib/lazyPage": libLazyPage,
  "@cutex-desktop/app/lib/menus": libMenus,
  "@cutex-desktop/app/lib/nciSetup": libNciSetup,
  "@cutex-desktop/app/lib/ownerContext": libOwnerContext,
  "@cutex-desktop/app/lib/remoteJobs": libRemoteJobs,
  "@cutex-desktop/app/lib/remoteMode": libRemoteMode,
  "@cutex-desktop/app/lib/settingsDrafts": libSettingsDrafts,
  "@cutex-desktop/app/lib/settingsNav": libSettingsNav,
  "@cutex-desktop/app/lib/textNodes": libTextNodes,
  "@cutex-desktop/app/lib/time": libTime,
  "@cutex-desktop/app/lib/uiFailure": libUiFailure,
  "@cutex-desktop/app/lib/viewHost": libViewHost,
  "@cutex-desktop/app/lib/componentCard": libComponentCard,
  "@cutex-desktop/app/components/ArmedButton": componentsArmedButton,
  "@cutex-desktop/app/components/Button": componentsButton,
  "@cutex-desktop/app/components/ComponentCard": componentsComponentCard,
  "@cutex-desktop/app/components/EntityIcon": componentsEntityIcon,
  "@cutex-desktop/app/components/MaskedText": componentsMaskedText,
  "@cutex-desktop/app/components/Tag": componentsTag,
  ...MODULE_API_HOST,
}) as Readonly<Record<string, Namespace>>;

/** What of a pack's host import list this app lacks (`spec` or `spec#name`); empty = it can load. */
export function checkHostImports(imports: Readonly<Record<string, readonly string[]>>, table: Readonly<Record<string, Namespace>> = PACK_HOST_MODULES): string[] {
  const missing: string[] = [];
  for (const [spec, names] of Object.entries(imports)) {
    const ns = Object.prototype.hasOwnProperty.call(table, spec) ? table[spec] : undefined;
    if (!ns) {
      missing.push(spec);
      continue;
    }
    for (const name of names) if (name !== "*" && !(name in ns)) missing.push(`${spec}#${name}`);
  }
  return missing;
}

/** What a public-API module may read: the shared libraries and the public entries, nothing of the app's own files. */
export const PUBLIC_HOST_MODULES: Readonly<Record<string, Namespace>> = Object.freeze({ react, "react/jsx-runtime": reactJsxRuntime, "react-dom": reactDom, ...MODULE_API_HOST }) as Readonly<Record<string, Namespace>>;

/** `checkHostImports` for a module not built from this repository. */
export function checkPublicHostImports(imports: Readonly<Record<string, readonly string[]>>): string[] {
  return checkHostImports(imports, PUBLIC_HOST_MODULES);
}

/** The module reads the experimental entry: Settings says it may stop working after an app update. */
export function usesExperimentalApi(imports: Readonly<Record<string, readonly string[]>>): boolean {
  return Object.hasOwn(imports, "@cutex-desktop/module-api/experimental")
    || Object.hasOwn(imports, "@tethysune/module-api/experimental");
}

const HOST_GLOBAL_ALIAS = "__TETHYSUNE_MODULE_HOST__";

/** Both globals refer to the same host object in the renderer. */
export function installPackHost(target: Record<string, unknown> = globalThis as unknown as Record<string, unknown>): ModulePackHost {
  const existing = Object.getOwnPropertyDescriptor(target, MODULE_PACK_HOST_GLOBAL)?.value as ModulePackHost | undefined;
  const host: ModulePackHost = existing ?? Object.freeze({
    apiVersion: MODULE_API_VERSION,
    get(specifier: string): Namespace {
      const ns = Object.prototype.hasOwnProperty.call(PACK_HOST_MODULES, specifier) ? PACK_HOST_MODULES[specifier] : undefined;
      if (!ns) throw new Error(`module pack host: ${specifier} is not provided by this app`);
      return ns;
    },
  });
  const alias = Object.getOwnPropertyDescriptor(target, HOST_GLOBAL_ALIAS);
  if (alias && alias.value !== host) throw new Error("module pack host: conflicting TethysUNE global");
  const descriptor = { value: host, writable: false, configurable: false, enumerable: false };
  if (!existing) Object.defineProperty(target, MODULE_PACK_HOST_GLOBAL, descriptor);
  Object.defineProperty(target, HOST_GLOBAL_ALIAS, descriptor);
  return host;
}
