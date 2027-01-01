<p align="center"><img src="./docs/assets/tethys-une-wordmark.png" width="360" alt="TethysUNE"></p>

<h1 align="center">Cutex Desktop</h1>

<p align="center">
  A desktop client for persistent coding agents on local and remote hosts.
</p>

<p align="center">
  <a href="https://github.com/senxiu-official/tethys-une/releases">Download</a> ·
  <a href="docs/install/AGENT-INSTALL.md">Install guide</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="https://github.com/senxiu-official/tethys-une/issues">Issues</a>
</p>

<p align="center"><b>English</b> · <a href="README.zh-CN.md">简体中文</a></p>

<p align="center">
  <a href="LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-blue"></a>
  <img alt="Backend: Windows and Linux. Desktop: Windows, Linux and macOS" src="https://img.shields.io/badge/platforms-Windows%20%7C%20Linux%20%7C%20macOS%20(desktop)-lightgrey">
</p>


## Overview

Cutex Desktop is the desktop app for [cutex](https://github.com/senxiu-official/tethys-une-core), a daemon that
runs coding agents on your own machines. Each agent is a persistent session on an agent program such
as Codex ([cute-codex](https://github.com/senxiu-official/cute-codex), a fork of OpenAI Codex),
Claude Code or Kimi Code. All state lives in cutex and the app is only a client, so agents keep
working, and talking to each other, while the app is closed.

## Features

**Agent collaboration**
- **Persistent agents** grouped into projects, each with its own name, avatar and history. The agent
  page opens on a Progress overview, with tabs for items to handle, delegations, rules, usage, info
  and Manage.
- **Delegations**: agents hand tasks to each other and wait for the results; the Delegations page
  shows who asked whom for what, and you can stop a delegation.
- **Questions and approvals** arrive in the conversation; host owners can add scoped, expiring
  auto-approval rules.
- **Queue, steer or interrupt** a turn; alarms wake an agent later; side chats, notes and bookmarks
  on any message; fork an agent with a chosen name, account and model, or revert it to an earlier
  turn.

**Local and remote hosts**
- **Local and remote hosts**: add a machine over SSH (the app opens the tunnel and pairs by itself),
  switch between hosts or show all of them at once. Two hosts of yours can be connected to each other
  in one step.
- **Files, diffs and terminals** go through the daemon, so a remote host works like the local one;
  remote files can be downloaded to this computer.
- **Shared hosts**: several people can use one host as separate users, each with their own devices.

**Workspace**
- **Shelf and tray layout**: every conversation keeps its own Shelf of pages and tabs; open
  conversations side by side, drag panes to split or merge them, and pin items to the tray. The tray
  can be Fixed, Auto-hide or Off.
- **In-app browser** you can lend to an agent, plus artifacts, project services and home widgets.
- **Avatar themes** with character portraits, emoji or initials. Full portrait themes are downloaded
  when you choose them.

**Models and usage**
- **Accounts** (formerly Profiles) for ChatGPT, Claude, OpenAI-compatible APIs and Chinese models;
  each agent uses one, and you can switch from the input box at any time. Accounts can be imported
  from CC Switch.
- **Quota and cost**: plan quota where the provider reports it, and token usage and cost across all
  hosts, merged by account.

**Privacy and isolation**
- **No sign-up and no telemetry.** Crash reports are not uploaded, and freeze and performance
  records stay on this device. API keys and tokens stay in the daemon and the app's main process.
- **Agent programs**: Cutex cannot verify the telemetry of third-party agent programs such as Claude
  Code, so it does not report it as off. Each card in Settings › Agent programs shows its
  Telemetry and error reporting status. See [known issues](docs/KNOWN-ISSUES.md).
- **Sandboxed plugins**: third-party code runs only in isolated frames with no network, and plugins
  are off by default. See [SECURITY.md](SECURITY.md).

## Download

Download the desktop from the [Releases page](https://github.com/senxiu-official/tethys-une/releases).
Version 0.3.1 is called **Everflow** and is a beta of the 0.3 series.

| Platform | Desktop package | What the platform supports |
|---|---|---|
| Windows 10 / 11 x64 | `cutex-desktop-<version>-windows-x64.zip` | cutex, agents and the desktop |
| Linux x64 | `cutex-desktop-<version>-linux-x64.tar.gz` | cutex, agents and the desktop |
| macOS (Apple silicon / Intel) | `cutex-desktop-<version>-macos-arm64.zip` / `-macos-x64.zip` | Desktop with a remote cutex host |

On macOS, Cutex is the desktop only: it has no local cutex backend or Native runtime. Download the
Apple silicon or Intel ZIP for your Mac, unzip it, and move Cutex to Applications. Open Cutex and
connect to a Windows or Linux host that is running cutex, for example over SSH.

**Verify the download.** Every file has a `.minisig` signature, and the release has `SHA256SUMS` and
`SHA256SUMS.minisig`. Check them with the Cutex minisign release key:

```text
RWRH9INhAb2gACJAg/h5EBjbudos2LXj6K+5hRBEGeVLDKaKzE+FICmS
```

`minisign -Vm <file> -P <key>` checks one file. The [install guide](docs/install/AGENT-INSTALL.md)
(B.1) has the full steps.

**First start.** The apps are verified with the Cutex release signature but are not code-signed by
Microsoft or Apple, so the system warns the first time. On Windows, when SmartScreen appears, choose
**More info › Run anyway**. On macOS, open the app once, then go to **System Settings › Privacy &
Security** and choose **Open Anyway**.

## Quick start

1. **Set up cutex on a Windows or Linux host.** When the release `cutex-<release>` on
   [senxiu-official/tethys-une-core](https://github.com/senxiu-official/tethys-une-core/releases) provides the signed
   bootstrap installer (`cutex-bootstrap-windows-x64.exe` or `cutex-bootstrap-linux-x64`, each with a
   `.minisig`), it sets up a managed cutex on a host without cutex data. Verify the `.minisig` with
   the release key above before you run it, and run it on the host itself with the account that will
   own cutex. Otherwise, or if you prefer, the [install guide](docs/install/AGENT-INSTALL.md) covers
   installing from the release binaries by hand. On macOS, set up cutex on a remote Windows or Linux host.
2. **Open the app.** It detects a running local cutex. If this computer has no cutex, Get started
   says "Install the Cutex background service to get started." To connect to another machine, use
   **Add SSH host…** in the host menu at the top left.
3. **Start a chat.** Get started asks "How would you like to chat with AI?": **ChatGPT account**,
   **Claude account**, **API key** or **Chinese models** (DeepSeek or Kimi). Sign in, choose a
   folder and a model, and write your first message. When the host supports it, an API key is checked on
   the spot with **Verify key**; an older host offers **Save without verification** instead. On a fresh install, Get started also
   offers **Minimal**, **Standard** or **Custom** for the features on this computer; an upgrade keeps
   your modules and settings.
4. **Add more agents** with **New agent** at the top left of the title bar. Accounts are managed in
   Settings › Accounts. Get started can be opened again from Settings › Help.

**Updating the desktop.** When a new release is available, the **Update** button appears next to
Settings and in Settings › Updates › Desktop updates & diagnostics. **Update and restart** downloads
the package, checks its signature, and restarts; if the new version does not start, the app switches
back to the previous one. The in-app updater offers the latest regular GitHub release and skips
drafts and pre-releases; any other version can be downloaded from the Releases page. A desktop
installed outside the managed releases layout is updated by downloading the new package.

**Updating hosts.** Each host is updated separately, in Settings › Updates › Host backend updates.
A managed host downloads and verifies the new release; after **Update**, it waits until every agent
is idle (or defers the update and changes nothing), and the page offers **Roll back** and **History**.
When a verified build plan is on the host, **Maintenance upgrade** pauses every agent on it, switches
to that build and brings everything back in two stages. For a hand-deployed host the page says "This
host can't be updated from here"; keep upgrading it the way you have been. When the update on that
page can't be used or fails and the release provides the signed bootstrap installer, it can upgrade
cutex on an older managed install (a full upgrade, except that existing agents stay on their
current runtime). It refuses a one-way update, and **every upgrade from 0.2.x to 0.3.1 is one-way**:
upgrade those hosts on that page, which asks you to type `0.3.1` to confirm, or on the host with
`cutex upgrade apply --confirm-one-way 0.3.1`. On a host that already has cutex data and is not a
managed install, the installer refuses to install. Features
that need a newer backend are shown only on hosts that support them.

## Documentation

- [Install, update and troubleshooting](docs/install/AGENT-INSTALL.md)
- [Known issues](docs/KNOWN-ISSUES.md) (also in the app: Settings › About › Known issues)
- [Changelog](CHANGELOG.md)
- [Optional desktop modules](docs/install/OPTIONAL-MODULES.md)
- [Architecture and product decisions](docs/DESIGN.md)
- [Module contract](docs/desktop-modules.md), [writing a module](docs/module-authoring.md) and
  [plugin examples](examples/README.md)

## Platform support

Windows x64 and Linux x64 support the desktop and the backend. macOS (Apple silicon and Intel)
supports the desktop, connected to a cutex host on Windows or Linux. The optional Job Service, used
by the Jobs page and NCI remote jobs, runs only on Linux hosts. Remote connections use SSH or a
trusted private network. Problems you may meet in this release are listed in
[known issues](docs/KNOWN-ISSUES.md).

## Contributing and support

Bug reports and translation fixes are welcome as
[GitHub issues](https://github.com/senxiu-official/tethys-une/issues). To build from source or
change the code, see [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems privately as
described in [SECURITY.md](SECURITY.md).

## Related projects

- [cutex](https://github.com/senxiu-official/tethys-une-core): the daemon that runs the agents and keeps all
  their state.
- [cute-codex](https://github.com/senxiu-official/cute-codex): the Codex agent program, a fork of
  OpenAI Codex with cross-agent input.

## License and acknowledgements

Apache License 2.0: see [LICENSE](LICENSE) and [NOTICE](NOTICE). Third-party material and its licenses
are listed in NOTICE and [LICENSES/](LICENSES).

Parts of the user interface are adapted from [ZCode](https://github.com/zai-org/ZCode) (Apache-2.0,
Copyright 2026 Z.AI Co., Ltd); the adapted files are listed in [NOTICE](NOTICE).

Built with Codex, Claude, DeepSeek, GLM and Kimi. Product names are trademarks of their owners;
naming them implies no affiliation or endorsement.
