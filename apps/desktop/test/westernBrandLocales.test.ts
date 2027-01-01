import { describe, expect, it } from "vitest";
import { CATALOGS, missingTranslations } from "./localeCoverageModel";

const locales = ["de-DE", "es-ES", "fr-FR", "it-IT", "pt-BR", "ru-RU"];
const commands = {
  "host.removedNotRevoked": "management client-token revoke",
  "side-chat.forkHeld": "human external-input retry",
  "backend-upgrade.status.managedHint": "service install",
  "backend-upgrade.unmanaged.body": "service install",
  "modules.component.index.downgradeHint": "component install {name} --from-source",
};

it.each(Object.keys(CATALOGS))("gives a compatible CLI for hosts without alias evidence in %s", locale => {
  expect(CATALOGS[locale]!["host.add.hint"]).not.toMatch(/cutex|tethys-une-core|client-token issue/i);
  for (const [key, args] of Object.entries(commands)) {
    expect(CATALOGS[locale]![key], key).toContain(`{command} ${args}`);
  }
});

it("spaces Japanese product names after punctuation and before particles consistently", () => {
  const ja = CATALOGS["ja-JP"]!;
  expect(ja["update.confirm"]).toContain("{{app}} を");
  expect(ja["hide.noteHint"]).toContain("。{{core}} は");
  expect(ja["hide.noteHint"]).toContain("{{agent}}は");
  expect(ja["resets.unsupported.zcodeOnly"]).toContain("。{{core}} は");
});

// Keep the tests scoped to the reviewed strings. The release gate covers future source additions.
const additions = [
  "runtimePackages.skip.modelUnavailable", "runtimePackages.fail.modelUnavailable",
  "runtimePackages.fold.modelUnavailable", "runtimePackages.fold.historyArchived",
  "archive.reading", "archive.readFailed", "archive.readSlow", "archive.readRetry",
  "operations.open", "operations.openTip", "operations.independent",
];

describe.each(locales)("desktop and host terminology in %s", (locale) => {
  const catalog = CATALOGS[locale]!;

  it("distinguishes the app, host program, and configurable roles", () => {
    expect(catalog["app.name"]).toBe("{{app}}");
    expect(catalog["host.stage.cutex"]).toBe("{{core}}");
    expect(catalog["onboarding.guide.update.text"]?.match(/\{\{(?:app|core)\}\}/g)).toEqual(["{{app}}", "{{core}}"]);
    expect(catalog["host.noLocalBackend"]).toContain("{{core}}");
    expect(catalog["host.noLocalBackend"]).toContain("{{app}}");
    expect(catalog["codex-config.mcp.builtin.cutex"]?.match(/\{\{core\}\}/g)).toHaveLength(2);
    expect(catalog["antigravity.authority.help"]).toContain(catalog["approvals.rules.tabCutex"]);
  });

  it("keeps command examples executable and compatibility literals intact", () => {
    expect(catalog["appearance.appIcon.where.win32"]).toContain("cutex.exe");
    expect(catalog["appearance.appIcon.where.linux"]).toContain("cutex-desktop.desktop");
    expect(catalog["remote-copies.changeFolderHint"]).toContain("Cutex Downloads");
    expect(catalog["identity.person.pasteHint"]).toContain("cutex-id-");
    expect(catalog["projects.mcpInfo"]?.match(/\bcutex(?:_job)?\b/g)).toEqual(["cutex", "cutex_job"]);
    expect(catalog["projects.mcpInfo"]).toContain("{{core}}");
    expect(catalog["browser.invalidUrl"]).toContain("cutex:service/");
  });

  it("quotes the translated actions in help and retry messages", () => {
    const copy = catalog["browser.copyServiceLink"]!;
    expect(copy).not.toContain("{{app}}");
    for (const suffix of ["serviceNote", "serviceRemote", "serviceNoPort"]) {
      expect(catalog[`browser.external.${suffix}`]).toContain(copy);
    }
    expect(catalog["onboarding.guide.service.text"]).toContain(catalog["services.keep"]);
    expect(catalog["ownerPair.presetOldHost"]).toContain(catalog["ownerPair.retry"]);
    expect(catalog["ownerPair.presetOldHost"]).toContain(catalog["collab.crossHost.mine"]);
  });

  it("provides the runtime upgrade, archived-read and background-operation messages", () => {
    const missing = missingTranslations(catalog, locale);
    for (const key of additions) {
      expect(catalog[key]?.trim(), key).toBeTruthy();
      expect(missing[key.split(".")[0]!] ?? {}).not.toHaveProperty([key]);
    }
  });
});

it.each(Object.keys(CATALOGS))("distinguishes the desktop keyring from host operations in %s", locale => {
  const catalog = CATALOGS[locale]!;
  for (const key of ["credential.keyringUnavailable", "credential.keyringUnavailable.mac"]) {
    expect(catalog[key], key).toContain("{{app}}");
  }
  for (const key of ["agent-config.profile.transfer.error.compatibility", "personal-assistants.parity.unsupported"]) {
    expect(catalog[key], key).toContain("{{core}}");
  }
});
