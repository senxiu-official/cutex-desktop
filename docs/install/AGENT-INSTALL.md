# Installing TethysUNE (TethysUNE Core + cute-codex + the desktop)

This guide installs everything on **your own computer** for one person, either from the signed
release binaries (section B, no compiler) or from source (sections 2 to 7). It is written so that
you can hand it to an AI coding agent (Claude Code, Codex, ...) and let it work through the steps,
or follow it yourself. From release binaries an install typically takes 15 minutes and about 2 GB of
disk. From source, expect 1 to 2 hours on a first install, most of it Rust compile time (much less on
a machine with many cores), and 25 to 40 GB of free disk, half of it the cute-codex build directory,
which you can delete afterwards (section 12).

## 0. Read first

### What you are installing

```text
 TethysUNE desktop (Electron app)            you click here
      │  HTTP + SSE, 127.0.0.1:24270, token from ~/.tethys-une/config.json
      ▼
 TethysUNE Core management service ──── agent bus (127.0.0.1:24260)
      │  starts one runtime per agent
      ▼
 agent programs: cute-codex app-server (Codex), Claude Code, ...   talk to your model provider
```

- **TethysUNE Core** is the daemon (the "host backend"). Agents, sessions, projects and accounts (model
  sign-ins and API keys) live in it, under `~/.tethys-une`. Closing the desktop does not stop your agents.
- **cute-codex** is the Codex agent runtime (a fork of OpenAI Codex). TethysUNE Core starts it for each Codex
  agent.
- **The desktop** only displays and controls what TethysUNE Core has. It never installs or starts TethysUNE Core.
- **Agent programs** besides Codex (Claude Code, Kimi and others) are optional components that TethysUNE Core
  installs on request: from **Get started**, from Settings → **Agent programs** (智能体程序), or from
  the command line (section 6.1). On Linux the **Job Service** for long-running jobs is another
  optional component (section 6.2).

**Names in this release set.** TethysUNE and TethysUNE Core were called Cutex before 0.3.0. In this set the
programs keep their old file names: the backend is `cutex` with `cutex-mcp` (`cutex.exe` and
`cutex-mcp.exe` on Windows), and the desktop is `cutex` (`cutex.exe`, `Cutex.app`). The backend's new
command name is `tethys-une-core`. The signed bootstrap installer (B.2a) and backend updates add it
next to `cutex` (plus the short `tethys1` when that name is free), and both names run the same program.
A manual install (B.2, section 5.2) puts only `cutex` on PATH, so the commands in this guide use
`cutex`. From 0.3.2 the programs are named `tethys-une-core` and `tethys-une`. (0.3.0 was never
released, for the desktop or for TethysUNE Core; 0.3.1 replaces it.)

A fresh 0.3.1 backend uses the install base `tethys-une-core`, the data directory `~/.tethys-une` and
the new service names (section 5.2). An install from before 0.3.0 keeps its `cutex` names (`~/.cutex` and so
on) when it is updated. These desktop names also stay in 0.3.1: the download names
`cutex-desktop-<version>-…`, the install folders `cutex-desktop` / `cutex-desktop-app`, the data folder
`Cutex`, and on macOS `Cutex.app` and the keychain item "Cutex Safe Storage".

| Your computer | Supported |
|---|---|
| Linux x64 (Ubuntu 22.04+ or similar, systemd user session) | TethysUNE Core, agents and the desktop |
| Windows 10 / 11 x64 | TethysUNE Core, agents and the desktop |
| macOS (Apple silicon or Intel) | **the desktop only.** There is no TethysUNE Core backend for macOS. Run TethysUNE Core on a Linux or Windows machine you own and connect to it over SSH (section 7.4) |

Section B installs the binaries attached to the GitHub Releases of these repositories; sections 2
to 7 build the same programs from them:

| Repository | What |
|---|---|
| `https://github.com/senxiu-official/tethys-une-core` | TethysUNE Core, the daemon (`cutex`, `cutex-mcp` in 0.3.1), the signed release manifest, the signed bootstrap installer when the release provides it, and the optional components |
| `https://github.com/senxiu-official/cute-codex` | the Codex agent runtime (`codex-app-server`, `codex`, `codex-code-mode-host`, `codex-exec-server`) |
| `https://github.com/senxiu-official/tethys-une` | the desktop app (this repository) |

Use the versions this guide names for all three (section B; section 2 names the branch or tag to
build): they are published and tested together. If one of them is missing, stop and report it (open
an issue on https://github.com/senxiu-official/tethys-une/issues) instead of using another version.

### Rules for an AI agent following this guide

1. Run the steps in order and check the result of each step before going on. If a check fails, stop
   and report the exact command and output; do not improvise workarounds.
2. Never print, log or paste tokens or API keys (the contents of `~/.tethys-une/config.json`,
   `~/.tethys-une/profiles/*/auth.json`). Sign-ins and API keys are entered by the person, in the desktop
   (section 8).
3. Ask the person before anything that needs administrator rights (`sudo`, an elevated shell,
   installing system packages) and before changing a system setting.
4. Do not touch an existing `~/.tethys-une` or `~/.cutex` without asking: it may hold someone's agents. This guide
   assumes a fresh machine. To upgrade an existing install, use section 9 instead.
5. Placeholders look like `<this>`. Most agent shell tools start a new shell for every command,
   so variables and `PATH` changes from one block are gone in the next. Section B therefore writes
   its settings to a file in B.1, and every later block starts by loading it
   (`. ~/release-download/release-install.env`; Windows: the `Invoke-Expression` line). In sections 2 to 7,
   each block sets what it needs at its top; if a block uses a variable it does not set, rerun the
   lines that set it in the same command.
6. Start the desktop app detached (as the commands below do), never as a foreground command: a GUI
   started in the foreground keeps the shell tool waiting until it times out, which usually kills
   the app. The signed bootstrap installer (B.2a, when the release provides it) is a command-line program: run it in the
   foreground, but give it a long timeout and do not interrupt it.
7. **Before you start, ask the person which optional components they want**, and write the answers
   into your final report:
   - **Claude Code agents** (Claude models such as Opus or Sonnet)? If yes, install the Claude runtime
     (section 6.1), or let the person install **Claude support** from Get started when they pick
     **Claude account** (section 8). The signed component bundles what Claude Code needs; the person
     still needs a Claude subscription or API key. Do not skip it silently.
   - **Long-running jobs** (Linux only)? If yes, install the Job Service (section 6.2).
   An install is finished only when every component the person asked for passes its check.

## 1. Prerequisites

### Every platform

- Outbound network access (HTTPS) to github.com, api.github.com and GitHub's download hosts (the
  release files, the desktop's update check, the signed component list). From source also crates.io
  and static.crates.io (Rust crates), the npm registry (registry.npmjs.org) and Electron's download
  (GitHub releases). A proxy that blocks any of these makes a step fail.
- Section 7 needs a graphical desktop session to start the app, and sections 7.3 and 8 need the
  person at the screen.

### Linux

- git, curl, python3, a C/C++ toolchain and pkg-config. Ubuntu / Debian:

  ```sh
  sudo apt install -y git curl python3 build-essential pkg-config libssl-dev
  ```

  A binary install (section B) needs only `curl` and `python3` from this list.
- bubblewrap (`bwrap`) and Linux 5.3 or newer: the Codex runtime's sandbox needs them. Ubuntu / Debian: `sudo apt install -y bubblewrap`
  (ask the person: it needs sudo). Check: `bwrap --version` and `uname -r`.
- From source only: Rust via rustup (<https://rustup.rs>). The toolchain is the one
  `codex-rs/rust-toolchain.toml` names in the cute-codex commit you build: section 3 reads it from
  there and installs it, and section 4 builds TethysUNE Core with the same one:

  ```sh
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
  . "$HOME/.cargo/env"
  ```

- From source only (the desktop of section 7): Node.js 24 with corepack. If `node --version` does
  not print `v24.x`, install it with nvm (no sudo; it adds a few lines to `~/.bashrc`):

  ```sh
  curl -fsSL -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
  . "$HOME/.nvm/nvm.sh"
  nvm install 24
  node --version
  ```

  Check: `node --version` prints `v24.x`. If `nvm install 24` instead warns that `~/.npmrc` has a
  `prefix` (or `globalconfig`) setting that is incompatible with nvm, `node` stays the old version.
  Do not delete that setting without asking (global npm tools may live there); instead tell the
  desktop install which Node to use, in the shell of section 7.1:

  ```sh
  export CUTEX_DEV_NODE_DIR=$(ls -d ~/.nvm/versions/node/v24.*/bin | sort -V | tail -n 1)
  "$CUTEX_DEV_NODE_DIR/node" --version
  ```

  (`nvm use --delete-prefix 24` also works, but it removes the `prefix` line from `~/.npmrc` for
  good, so global npm tools installed under that prefix drop off PATH.)
- `~/.local/bin` on PATH (B.2 and section 5.2 put `cutex` there). Ubuntu's `~/.profile` adds it only
  if the directory existed at login; check and add it if needed:

  ```sh
  mkdir -p ~/.local/bin
  case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.profile; export PATH="$HOME/.local/bin:$PATH" ;; esac
  ```

- A systemd user session (`systemctl --user status` works). To keep TethysUNE Core running after you log out:
  `loginctl enable-linger "$USER"` (asks for your password via polkit on some distributions).

### Windows

- Python 3 (`py --version`), used to write the settings checks of section B and the runtime manifest
  (B.3 / section 5.3). `curl.exe` and `tar` ship with Windows 10 / 11.
- From source only: Git for Windows (<https://git-scm.com>); Visual Studio 2022 Build Tools with the
  workload **Desktop development with C++** (MSVC and a Windows SDK), building in a **Developer
  PowerShell for VS 2022** (or after `Launch-VsDevShell.ps1 -Arch amd64`) so `cl.exe` and `link.exe`
  are on PATH; Rust via rustup-init.exe (<https://rustup.rs>), default host `x86_64-pc-windows-msvc`;
  Node.js 24 (the official installer or nvm-windows; corepack ships with it).
- Work under your user profile (for example `%USERPROFILE%\src`). TethysUNE Core insists that its state is
  private to your user; directories elsewhere (for example a shared drive) can fail with
  `os error 5`.
- From source: configure git **before cloning** so the sources keep LF line endings (the native build
  embeds database migrations whose checksums depend on the exact bytes):

  ```powershell
  git config --global core.autocrlf false
  ```

### macOS (desktop only)

- From a release package (section B): minisign (B.1); `curl`, `ditto` and `codesign` ship with macOS.
- From source (section 7): Xcode command line tools (`xcode-select --install`: git, codesign) and
  Node.js 24 with corepack.
- SSH access, with a key and no password prompt, to the Linux or Windows machine that runs TethysUNE Core.

Skip to B.1 (desktop parts only) and B.4, or to section 7, on a Mac.

## B. Install from release binaries

This path installs the same programs as sections 2 to 7 without compiling anything. It needs no Rust,
no C/C++ toolchain and no Node.js. Prerequisites:

- **Linux**: `curl`, `python3`, bubblewrap, a systemd user session and `~/.local/bin` on PATH
  (section 1), and minisign (B.1).
- **Windows**: Python 3 (`py`, section 1) and minisign (B.1).
- **macOS** (desktop only): minisign (B.1).

Section 0's rules apply unchanged.

**Choose a path.**

| | Steps |
|---|---|
| Windows / Linux, fresh host, when the release provides the bootstrap installer | B.1 (minisign, settings, desktop download) → **B.2a** (the signed bootstrap installer sets up TethysUNE Core) → B.3 or Get started (the Codex runtime) → section 6 (check) → B.4 (the desktop) |
| Windows / Linux, by hand | B.1 (everything) → B.2 → B.3 → section 6 → B.4 |
| macOS (desktop only) | B.1 (minisign, settings, desktop download) → B.4 → section 7.4 |

The GitHub Releases carry binaries built by GitHub Actions from the tagged commit of each
repository:

| Release | Files (`<platform>` = `linux-x64` or `windows-x64`) |
|---|---|
| `senxiu-official/tethys-une-core` → `cutex-<version>` | `manifest.json` (+ `.minisig`), the signed release manifest; the TethysUNE Core archive it names (`cutex`, `cutex-mcp`); when the release provides it, `cutex-bootstrap-windows-x64.exe` and `cutex-bootstrap-linux-x64` (+ `.minisig`), the signed bootstrap installer (B.2a) |
| the release the manifest names for Native (on `senxiu-official/tethys-une-core`; the same archives are on `senxiu-official/cute-codex`) | the native archive: `codex-app-server`, `codex`, `codex-code-mode-host`, `codex-exec-server`, the protocol schema, `cute-codex-build.json` with its `version` and `commit`, and `LICENSE`, `NOTICE` and `THIRD_PARTY_NOTICES.md` |
| `senxiu-official/tethys-une` → `v<version>` | `cutex-desktop-<version>-linux-x64.tar.gz`, `-windows-x64.zip`, `-macos-arm64.zip` (Apple silicon), `-macos-x64.zip` (Intel), each with a `.minisig`; `SHA256SUMS` (+ `.minisig`) |

The signed manifest is what makes a TethysUNE Core install trustworthy: it names the TethysUNE Core release and commit,
the Native version and commit, and the file name, size and SHA-256 of every archive, for each
platform. B.1 verifies the manifest's signature and then checks each archive against it, which is
what TethysUNE Core itself does for backend updates.

Signatures use minisign with the TethysUNE release key. The public key (key id `00A0BD016183F447`) is
the one TethysUNE Core itself trusts for backend updates (`src/upgrade/keys.rs` in the TethysUNE Core repository) and
the desktop trusts for its own updates; it is published as `docs/install/cutex-release.pub` in this
repository:

```text
RWRH9INhAb2gACJAg/h5EBjbudos2LXj6K+5hRBEGeVLDKaKzE+FICmS
```

The spare key `D12869DA9D6F784E` (`docs/install/cutex-release-spare.pub`) is trusted too, for a key
rotation. A file whose signature does not verify with one of them must not be used.

The commands below use this release set: desktop 0.3.1 (on the Releases page of
`senxiu-official/tethys-une`) and TethysUNE Core
0.3.1 (release `cutex-0.3.1`), which names cute-codex Native
0.177.3-r86. Optional host components in this set are the Claude runtime
claude-r83 and the Job Service 0.1.5; install whichever the
person asked for (section 0, rule 7).

| | Linux / Windows | macOS (desktop only) |
|---|---|---|
| `VERSION` (TethysUNE Core release) | `0.3.1` | not used |
| `DESKTOP_VERSION` (desktop) | `0.3.1` | `0.3.1` |

Never mix a newer backend with files copied from an older native directory. Existing agents keep
their pinned runtime files unless the person explicitly chooses to change them. Never overwrite or
delete an older pinned runtime.

For an existing installation, update instead of reinstalling (B.5). The desktop and each host update
separately. Read the backend release notes before applying an update; if an update reports a one-way
migration, keep the pre-upgrade backup it makes.

### B.1 Download and verify

**Install minisign** (it checks the signatures):

- **Ubuntu / Debian**: `sudo apt install minisign` (ask the person: it needs sudo). Without sudo,
  unpack the distribution's own package for your user only (the settings file below puts this
  directory on PATH):

  ```sh
  mkdir -p ~/.local/opt/minisign && cd ~/.local/opt/minisign && apt download minisign && dpkg -x minisign_*.deb . && cd -
  ~/.local/opt/minisign/usr/bin/minisign -v
  ```

- **Windows**: `winget install jedisct1.minisign`. winget adds it to PATH for shells started
  afterwards only; the settings file below also adds winget's link directory
  (`%LOCALAPPDATA%\Microsoft\WinGet\Links`) to the PATH of each block. Check with `minisign -v`
  after loading it; if it is still not found, ask the person to open a new terminal (or restart the
  agent) and try again.
- **macOS**: `brew install minisign`. Without Homebrew, download `minisign-<version>-macos.zip` from
  https://github.com/jedisct1/minisign/releases, unzip it and copy the `minisign` program from it to
  `~/.local/bin` (the macOS settings file below puts that directory on PATH). Check with
  `minisign -v`.

A file whose signature does not verify must not be used: stop and report it.

**Write the install settings.** Every later block of section B starts by loading this file, so
the values survive between commands (rule 5). It only holds versions and paths, no secrets. Once the
signed manifest is downloaded (below), loading the file also reads the archive names and the Native
version from it.

Linux:

```sh
mkdir -p ~/release-download
cat > ~/release-download/release-install.env <<'ENV'
VERSION=0.3.1 DESKTOP_VERSION=0.3.1 PLATFORM=linux-x64
CUTEX_TAG=cutex-$VERSION
PUB=RWRH9INhAb2gACJAg/h5EBjbudos2LXj6K+5hRBEGeVLDKaKzE+FICmS
U=https://github.com/senxiu-official/tethys-une-core/releases/download
# the default install base of a fresh TethysUNE Core: $TETHYS_UNE_INSTALL_BASE (only when that is unset,
# $CUTEX_INSTALL_BASE), else $XDG_DATA_HOME/tethys-une-core (only when it is an absolute path), else
# ~/.local/share/tethys-une-core
case "${XDG_DATA_HOME:-}" in /*) DATA_HOME=$XDG_DATA_HOME ;; *) DATA_HOME=$HOME/.local/share ;; esac
if [ -n "${TETHYS_UNE_INSTALL_BASE+set}" ]; then CORE_BASE=${TETHYS_UNE_INSTALL_BASE:-$DATA_HOME/tethys-une-core}
else CORE_BASE=${CUTEX_INSTALL_BASE:-$DATA_HOME/tethys-une-core}; fi
RELEASE_DIR=$CORE_BASE/releases/$VERSION
DESKTOP_BASE=$HOME/Applications/cutex-desktop
export PATH="$HOME/.local/bin:$HOME/.local/opt/minisign/usr/bin:$PATH"
# archive names, download URLs and the Native version, from the signed manifest once B.1 has verified it
if [ -f "$HOME/release-download/manifest.json" ]; then
  eval "$(python3 -c 'import json, shlex, sys
m = json.load(open(sys.argv[1])); p, u = sys.argv[2], sys.argv[3]; tag = "cutex-" + m["cutex"]["release"]
out = {"CUTEX_ARCHIVE": m["cutex"]["artifacts"][p]["name"],
       "CUTEX_ARCHIVE_URL": u + "/" + (m["cutex"]["artifacts"][p].get("tag") or tag) + "/" + m["cutex"]["artifacts"][p]["name"]}
if m.get("native"):
    a = m["native"]["artifacts"][p]
    out.update(NATIVE=m["native"]["version"], NATIVE_ARCHIVE=a["name"], NATIVE_ARCHIVE_URL=u + "/" + (a.get("tag") or tag) + "/" + a["name"])
print(" ".join(k + "=" + shlex.quote(v) for k, v in out.items()))' "$HOME/release-download/manifest.json" "$PLATFORM" "$U")"
  N=$CORE_BASE/natives/$NATIVE
fi
if [ -n "$N" ] && [ -f "$N/cute-codex-build.json" ]; then
  NATIVE_COMMIT=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["commit"])' "$N/cute-codex-build.json")
fi
export N RELEASE_DIR NATIVE_COMMIT
ENV
. ~/release-download/release-install.env && echo "settings ok: TethysUNE Core $VERSION, base $CORE_BASE"
```

Windows (PowerShell; the file is loaded with `Invoke-Expression`, which works under any script
execution policy):

```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\release-download" | Out-Null
@'
$Version = '0.3.1'; $DesktopVersion = '0.3.1'; $Platform = 'windows-x64'
$CutexTag = "cutex-$Version"
$Pub = 'RWRH9INhAb2gACJAg/h5EBjbudos2LXj6K+5hRBEGeVLDKaKzE+FICmS'
$U = 'https://github.com/senxiu-official/tethys-une-core/releases/download'
$Dl = "$env:USERPROFILE\release-download"
# the default install base of a fresh TethysUNE Core: $env:TETHYS_UNE_INSTALL_BASE, else $env:CUTEX_INSTALL_BASE, else %LOCALAPPDATA%\tethys-une-core
$CoreBase = if ($env:TETHYS_UNE_INSTALL_BASE) { $env:TETHYS_UNE_INSTALL_BASE } elseif ($env:CUTEX_INSTALL_BASE) { $env:CUTEX_INSTALL_BASE } else { "$env:LOCALAPPDATA\tethys-une-core" }
$env:RELEASE_DIR = "$CoreBase\releases\$Version"
$DesktopBase = "$env:LOCALAPPDATA\Programs\cutex-desktop-app"
foreach ($d in "$CoreBase\bin", "$env:LOCALAPPDATA\Microsoft\WinGet\Links") {
  if (($env:Path -split ';') -notcontains $d) { $env:Path = "$d;$env:Path" }
}
# archive names, download URLs and the Native version, from the signed manifest once B.1 has verified it
if (Test-Path "$Dl\manifest.json") {
  $m = Get-Content -Raw "$Dl\manifest.json" | ConvertFrom-Json
  $tag = "cutex-$($m.cutex.release)"
  $a = $m.cutex.artifacts.$Platform
  $CutexArchive = $a.name; $CutexArchiveUrl = "$U/$(if ($a.tag) { $a.tag } else { $tag })/$($a.name)"
  if ($m.native) {
    $a = $m.native.artifacts.$Platform
    $Native = $m.native.version; $NativeArchive = $a.name
    $NativeArchiveUrl = "$U/$(if ($a.tag) { $a.tag } else { $tag })/$($a.name)"
    $env:N = "$CoreBase\natives\$Native"
  }
}
if ($env:N -and (Test-Path "$env:N\cute-codex-build.json")) {
  $env:NATIVE_COMMIT = (Get-Content "$env:N\cute-codex-build.json" | ConvertFrom-Json).commit
}
'@ | Set-Content -Encoding UTF8 "$env:USERPROFILE\release-download\release-install.env.ps1"
Invoke-Expression (Get-Content -Raw "$env:USERPROFILE\release-download\release-install.env.ps1")
"settings ok: TethysUNE Core $Version, base $CoreBase"
```

macOS (the desktop only):

```sh
mkdir -p ~/release-download
cat > ~/release-download/release-install.env <<'ENV'
DESKTOP_VERSION=0.3.1
PUB=RWRH9INhAb2gACJAg/h5EBjbudos2LXj6K+5hRBEGeVLDKaKzE+FICmS
# hw.optional.arm64 is 1 on Apple silicon, also in a Rosetta terminal (where uname -m says x86_64)
ARCH=$( [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ] && echo arm64 || echo x64 )
DESKTOP_BASE=$HOME/Applications/cutex-desktop
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
ENV
. ~/release-download/release-install.env && echo "settings ok: desktop $DESKTOP_VERSION macos-$ARCH"
```

Check: the last line prints `settings ok: …`. If you later need another release, edit the version
line of this file; nothing else stores the versions.

**Download and verify the desktop** (every path). Linux:

```sh
. ~/release-download/release-install.env
cd ~/release-download
F=cutex-desktop-$DESKTOP_VERSION-$PLATFORM.tar.gz
curl -fsSLO --retry 3 https://github.com/senxiu-official/tethys-une/releases/download/v$DESKTOP_VERSION/$F &&
curl -fsSLO --retry 3 https://github.com/senxiu-official/tethys-une/releases/download/v$DESKTOP_VERSION/$F.minisig &&
minisign -Vm "$F" -P "$PUB" && echo "desktop verified" || echo "STOP: $F did not download or verify; do not use it"
```

Windows (PowerShell):

```powershell
Invoke-Expression (Get-Content -Raw "$env:USERPROFILE\release-download\release-install.env.ps1")
Set-Location $Dl
$F = "cutex-desktop-$DesktopVersion-$Platform.zip"
curl.exe -fsSL --retry 3 -o $F "https://github.com/senxiu-official/tethys-une/releases/download/v$DesktopVersion/$F"
if ($LASTEXITCODE -ne 0) { throw "STOP: $F download failed; do not use a previous file" }
curl.exe -fsSL --retry 3 -o "$F.minisig" "https://github.com/senxiu-official/tethys-une/releases/download/v$DesktopVersion/$F.minisig"
if ($LASTEXITCODE -ne 0) { throw "STOP: $F signature download failed" }
minisign -Vm $F -P $Pub
if ($LASTEXITCODE -ne 0) { throw "STOP: $F did not verify; do not use it" }
"desktop verified"
```

macOS:

```sh
. ~/release-download/release-install.env
cd ~/release-download
F=cutex-desktop-$DESKTOP_VERSION-macos-$ARCH.zip
curl -fsSLO --retry 3 https://github.com/senxiu-official/tethys-une/releases/download/v$DESKTOP_VERSION/$F &&
curl -fsSLO --retry 3 https://github.com/senxiu-official/tethys-une/releases/download/v$DESKTOP_VERSION/$F.minisig &&
minisign -Vm "$F" -P "$PUB" && echo "desktop verified" || echo "STOP: $F did not download or verify; do not use it"
```

Check: `Signature and comment signature verified`, then `desktop verified`. (The package's own
`.minisig` is what proves it; the release's `SHA256SUMS` and `SHA256SUMS.minisig` are an extra listing
for people who check hashes by hand.)

**Download and verify the host files** (Windows / Linux, by-hand path only; skip this with B.2a).
First the signed manifest. Linux:

```sh
. ~/release-download/release-install.env
cd ~/release-download
curl -fsSL --retry 3 -O "$U/$CUTEX_TAG/manifest.json" &&
curl -fsSL --retry 3 -O "$U/$CUTEX_TAG/manifest.json.minisig" &&
minisign -Vm manifest.json -P "$PUB" && echo "manifest verified" || echo "STOP: manifest.json did not download or verify"
```

Then the archives it names, each checked against the manifest's size and SHA-256 (load the
settings again first: it now reads the names from the verified manifest):

```sh
. ~/release-download/release-install.env
cd ~/release-download
if [ -z "$CUTEX_ARCHIVE" ] || [ -z "$NATIVE_ARCHIVE" ]; then echo "STOP: the manifest names no $PLATFORM cutex or native archive"; else
curl -fsSL --retry 3 -o "$CUTEX_ARCHIVE" "$CUTEX_ARCHIVE_URL" &&
curl -fsSL --retry 3 -o "$NATIVE_ARCHIVE" "$NATIVE_ARCHIVE_URL" &&
python3 - manifest.json "$VERSION" "$PLATFORM" <<'PY'
import hashlib, json, os, sys
m = json.load(open(sys.argv[1]))
assert m["cutex"]["release"] == sys.argv[2], "STOP: unexpected backend release"
for part in ("cutex", "native"):
    a = m[part]["artifacts"][sys.argv[3]]
    h = hashlib.sha256()
    with open(a["name"], "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    assert os.path.getsize(a["name"]) == a["size"] and h.hexdigest() == a["sha256"].lower(), \
        "STOP: " + a["name"] + " does not match the signed manifest; do not use it"
print("host archives match the signed manifest; native", m["native"]["version"])
PY
fi
```

Windows (PowerShell):

```powershell
Invoke-Expression (Get-Content -Raw "$env:USERPROFILE\release-download\release-install.env.ps1")
Set-Location $Dl
curl.exe -fsSL --retry 3 -o manifest.json "$U/$CutexTag/manifest.json"
if ($LASTEXITCODE -ne 0) { throw 'STOP: manifest.json download failed' }
curl.exe -fsSL --retry 3 -o manifest.json.minisig "$U/$CutexTag/manifest.json.minisig"
if ($LASTEXITCODE -ne 0) { throw 'STOP: manifest.json.minisig download failed' }
minisign -Vm manifest.json -P $Pub
if ($LASTEXITCODE -ne 0) { throw 'STOP: manifest.json did not verify; do not use it' }
"manifest verified"
```

```powershell
Invoke-Expression (Get-Content -Raw "$env:USERPROFILE\release-download\release-install.env.ps1")
Set-Location $Dl
if (-not $CutexArchive -or -not $NativeArchive) { throw "STOP: the manifest names no $Platform cutex or native archive" }
$m = Get-Content -Raw manifest.json | ConvertFrom-Json
if ($m.cutex.release -cne $Version) { throw 'STOP: unexpected backend release' }
foreach ($pair in @(@($CutexArchive, $CutexArchiveUrl, $m.cutex.artifacts.$Platform), @($NativeArchive, $NativeArchiveUrl, $m.native.artifacts.$Platform))) {
  $name, $url, $a = $pair
  curl.exe -fsSL --retry 3 -o $name $url
  if ($LASTEXITCODE -ne 0) { throw "STOP: $name download failed; do not use a previous file" }
  $hash = (Get-FileHash -Algorithm SHA256 $name).Hash.ToLower()
  if ((Get-Item $name).Length -ne $a.size -or $hash -ne $a.sha256.ToLower()) { throw "STOP: $name does not match the signed manifest; do not use it" }
}
"host archives match the signed manifest; native $($m.native.version)"
```

Check: `manifest verified` (after minisign's `Signature and comment signature verified`), then
`host archives match the signed manifest; native <version>`.

### B.2 Install TethysUNE Core

(Windows / Linux. For a fresh host you can use the signed bootstrap installer instead when the release provides it: **B.2a**.)

First check the host and create `~/.tethys-une` with its tokens exactly as in **section 5.1** (the
same rules apply: no older data, `TETHYS_UNE_HOME` / `CUTEX_HOME` unset, nothing else added to the
directory). Then unpack TethysUNE Core next to its `manifest.json` and let `cutex service install` copy
both into the install base and register `~/.tethys-une` as this host's instance. The signed manifest
makes this a managed install of release `$VERSION` (sequence and commit recorded), which is what
Settings → Updates → **Host backend updates** needs later.

Linux:

```sh
. ~/release-download/release-install.env
cd ~/release-download
mkdir -p cutex-$VERSION && tar -xzf "$CUTEX_ARCHIVE" -C cutex-$VERSION
cp manifest.json manifest.json.minisig cutex-$VERSION/
cutex-$VERSION/cutex --version            # tethys-une-core $VERSION (<release>, <build commit>)
if cutex-$VERSION/cutex service install --channel release --no-start; then
  ls "$RELEASE_DIR"                        # cutex  cutex-mcp  manifest.json  manifest.json.minisig
  mkdir -p ~/.local/bin; L=~/.local/bin/cutex
  [ -e "$L" ] || [ -L "$L" ] || ln -s "$CORE_BASE/current/cutex" "$L"
  if [ "$(readlink "$L")" != "$CORE_BASE/current/cutex" ]; then echo "STOP: $L already exists; report it, do not replace it"
  else
    cutex service status
    cutex service status | python3 -c 'import json,sys; b=json.load(sys.stdin)["base"]; print("base ok" if b == sys.argv[1] else "STOP: base is " + b)' "$CORE_BASE"
    cutex upgrade status
    cutex instance show
  fi
else echo "STOP: service install failed; report its output"; fi
```

Windows:

```powershell
Invoke-Expression (Get-Content -Raw "$env:USERPROFILE\release-download\release-install.env.ps1")
Set-Location $Dl
New-Item -ItemType Directory -Force "cutex-$Version" | Out-Null
tar -xzf $CutexArchive -C "cutex-$Version"
Copy-Item manifest.json, manifest.json.minisig "cutex-$Version\"
& ".\cutex-$Version\cutex.exe" --version
if (Get-Process -Name runtime-host -ErrorAction SilentlyContinue) {
  throw 'STOP: runtime-host already exists; report the existing installation instead of replacing it'
}
& ".\cutex-$Version\cutex.exe" service install --channel release --no-start
if ($LASTEXITCODE -ne 0) { throw 'STOP: service install failed; do not retry with --force' }
Get-ChildItem $env:RELEASE_DIR
# put cutex on PATH for your user (new terminals pick it up; the settings file covers later blocks)
$UserPath = [Environment]::GetEnvironmentVariable('Path', 'User')
if (($UserPath -split ';') -notcontains "$CoreBase\bin") {
  [Environment]::SetEnvironmentVariable('Path', ((@($UserPath -split ';' | Where-Object { $_ }) + "$CoreBase\bin") -join ';'), 'User')
}
cutex service status
$b = (cutex service status | ConvertFrom-Json).base; if ($b -eq $CoreBase) { "base ok" } else { "STOP: base is $b" }
cutex upgrade status
cutex instance show
```

Check:

- `base ok`. If it prints `STOP: base is …`, TethysUNE Core installed somewhere other than the settings
  file says: stop and report both paths.
- `cutex service status` (Linux): `units` shows `ActiveState: inactive` for both services. If
  either is already `active`, another TethysUNE Core on this account owns these unit names: stop and ask the
  person (rule 4).
- `cutex upgrade status` prints `installed  <VERSION>`; `cutex upgrade status --json` shows
  `"managed": true`. (Its `serviceManager` field may say `none` while `cutex service status` says
  `systemd`; that is fine.)
- `cutex instance show` prints `default instance` and `home:` your `~/.tethys-une`.
- If `service install` stopped with an error, nothing was copied: see section 11 and report it; do
  not delete or edit files in `~/.tethys-une` to get past it. If it failed later, run the same
  command again (section 5.2).

The services are installed but not started yet. If Windows reports an existing runtime-host
installation, stop and report it; do not replace it or retry with `--force`.

### B.2a The signed bootstrap installer (instead of B.2)

(Windows x64 and Linux x64 with systemd user services only.) The signed bootstrap installer is one
program, `cutex-bootstrap-windows-x64.exe` or `cutex-bootstrap-linux-x64`, with its `.minisig`.
**Use this section only when the installer is attached to the release `cutex-<version>` of
`senxiu-official/tethys-une-core` that you install** (check the release's file list). If it is not there, use
B.2 instead. It takes no arguments, accepts no URL or key override, and works for the current user
only:

- **On a host without TethysUNE Core data** it sets up a managed TethysUNE Core: it downloads the signed manifest and
  the TethysUNE Core archive of its own release, checks the archive's size and SHA-256 against the manifest,
  checks the new binary's version, commit and self-test, installs it into the install base (the same
  base as B.2: `%LOCALAPPDATA%\tethys-une-core`, `~/.local/share/tethys-une-core`, `$XDG_DATA_HOME/tethys-une-core` for an
  absolute `XDG_DATA_HOME`, or `TETHYS_UNE_INSTALL_BASE`, or `CUTEX_INSTALL_BASE` when that is unset),
  creates the data directory `~/.tethys-une` with its tokens, registers the services (the systemd user units
  `tethys-une-agent-bus.service` and `tethys-une-management-api.service`, or the Task Scheduler task
  `\TethysUNE\tethys-une-supervisor`), starts them and waits until the management service answers with that
  release. It does not install the desktop or the Codex runtime (B.3 or Get started adds that).
- **It only does fresh installs.** It refuses, before starting any service or touching any data,
  when an install base or data directory already exists, or when a data directory (`~/.tethys-une`,
  `~/.cutex`, or the one `TETHYS_UNE_HOME` / `CUTEX_HOME` names) or a legacy `~/.codez-cli` /
  `~/.codex-codez` directory is not empty.
  So a hand-deployed host cannot use it: keep upgrading such a host the way you have been (section 9).
- **On an older managed install** (one made with `cutex service install` on the public `release`
  channel) it upgrades to its release instead, for when the update in Settings → Updates → Host backend updates
  can't be used or failed: it waits until no agent is working, takes online agents offline for a
  moment, backs up, switches, brings them back online and verifies. It refuses a one-way migration, a
  downgrade, a release below the installed one's upgrade floor, and a failed preflight; nothing is
  changed then. **Every upgrade from a 0.2.x release to 0.3.1 is one-way** (the migration
  `instance-and-runtime-state-030`), so the 0.3.1 installer refuses a 0.2.x install. Upgrade such a
  host in Settings → Updates → Host backend updates, where you type the release name to confirm a
  one-way update, or on the host with `cutex upgrade check`, `cutex upgrade stage` and
  `cutex upgrade apply --confirm-one-way 0.3.1`.

**Verify the `.minisig` before you run it**, with the release key above. Windows shows no publisher
for the 0.3.1 installer (it has no Windows code signature), and a SmartScreen prompt is not a
signature check. The installer checks its own signature again against the release before it
installs anything, but a program cannot establish its own first trust: an unverified download must
not be run.

Run it on the host itself, with the account that will own TethysUNE Core. A fresh install waits up to 90
seconds for the services; an upgrade can wait much longer for busy agents. Do not interrupt it
(rule 6).

Linux:

```sh
. ~/release-download/release-install.env
mkdir -p ~/release-download/bootstrap && cd ~/release-download/bootstrap
B=cutex-bootstrap-linux-x64
curl -fsSLO --retry 3 "$U/$CUTEX_TAG/$B" &&
curl -fsSLO --retry 3 "$U/$CUTEX_TAG/$B.minisig" &&
minisign -Vm "$B" -P "$PUB" && chmod +x "$B" && ./"$B" || echo "STOP: $B did not download, verify or finish; report its output"
```

Windows (PowerShell):

```powershell
Invoke-Expression (Get-Content -Raw "$env:USERPROFILE\release-download\release-install.env.ps1")
New-Item -ItemType Directory -Force "$Dl\bootstrap" | Out-Null
Set-Location "$Dl\bootstrap"
$B = 'cutex-bootstrap-windows-x64.exe'
curl.exe -fsSL --retry 3 -o $B "$U/$CutexTag/$B"
if ($LASTEXITCODE -ne 0) { throw "STOP: $B download failed" }
curl.exe -fsSL --retry 3 -o "$B.minisig" "$U/$CutexTag/$B.minisig"
if ($LASTEXITCODE -ne 0) { throw "STOP: $B.minisig download failed" }
minisign -Vm $B -P $Pub
if ($LASTEXITCODE -ne 0) { throw "STOP: $B did not verify; do not run it" }
& ".\$B"
if ($LASTEXITCODE -ne 0) { throw "STOP: $B did not finish; report its output" }
```

(The desktop's Host backend updates page shows the same steps with `minisign -V -p cutex-release.pub
-m <file>`, which reads the key from the file `docs/install/cutex-release.pub`; both forms check the
same key. When its input is a terminal, for example when it is started from Explorer, the Windows
installer waits for Enter before its window closes.)

The installer prints its progress in Chinese. On success the last line is
`TethysUNE Core 后端已就绪。请返回桌面重新连接。` ("The TethysUNE Core backend is ready. Go back to
the desktop and reconnect."). An upgrade also prints a run ID and each phase. Section 11 lists the
refusals.

After a **fresh install** the installer has already put the commands on PATH: on Linux the entries
`cutex` and `tethys-une-core` (and `tethys1` when that name is free) in `~/.local/bin`, on Windows
`<install base>\bin` on the user PATH. It skips an entry whose name another program already uses,
and on Linux all of them when `~/.local/bin` is a symbolic link; it prints what it skipped. Do not
add or replace these entries by hand. New terminals pick them up; the settings file covers the
blocks of this guide. Check the result.

Linux:

```sh
. ~/release-download/release-install.env
cutex service status | python3 -c 'import json,sys; b=json.load(sys.stdin)["base"]; print("base ok" if b == sys.argv[1] else "STOP: base is " + b)' "$CORE_BASE"
cutex upgrade status
python3 -c 'import json,os; c=json.load(open(os.path.expanduser("~/.tethys-une/config.json"))); print("token ok" if c.get("management_api_token") else "no management token")'
```

Windows:

```powershell
Invoke-Expression (Get-Content -Raw "$env:USERPROFILE\release-download\release-install.env.ps1")
$b = (cutex service status | ConvertFrom-Json).base; if ($b -eq $CoreBase) { "base ok" } else { "STOP: base is $b" }
cutex upgrade status
py -c "import json,os; c=json.load(open(os.path.join(os.environ['USERPROFILE'], '.tethys-une', 'config.json'), encoding='utf-8')); print('token ok' if c.get('management_api_token') else 'no management token')"
```

Check: `base ok`; `cutex upgrade status` prints `installed  <VERSION>`; the last line prints
`token ok` (the desktop on this computer finds TethysUNE Core through `management_api_token` in
`~/.tethys-une/config.json`). If any check fails, stop and report the installer's output; do not create
the token or the data directory by hand.

Then add the Codex runtime (B.3, or let the person install **Codex support** from Get started when
the host offers it, section 8), check TethysUNE Core with **section 6** (the services are already running),
and install the desktop (B.4).

### B.3 Install the runtime files

Unpack cute-codex into its own `natives/<version>` directory (never over an existing one: agents pin
these files), then write and select the runtime manifest (the same steps as section 5.3, with the
paths of a binary install).

(When the host supports runtime setup, Get started and Settings → Agent programs can install the
Codex runtime instead, from the signed public component list: the way to use AI the person picks
shows **Needs an install** and an **Install** button. If you leave it to them, skip this step and
say so in your report.)

Linux:

```sh
. ~/release-download/release-install.env
if [ -e "$N/codex-app-server" ]; then echo "natives $NATIVE already installed, not unpacked"; else
  mkdir -p "$N" && tar -xzf ~/release-download/"$NATIVE_ARCHIVE" -C "$N"
fi
"$N/codex-app-server" --version
```

Windows:

```powershell
Invoke-Expression (Get-Content -Raw "$env:USERPROFILE\release-download\release-install.env.ps1")
if (Test-Path "$env:N\codex-app-server.exe") { "natives $Native already installed, not unpacked" } else {
  New-Item -ItemType Directory -Force $env:N | Out-Null
  tar -xzf "$Dl\$NativeArchive" -C $env:N
}
& "$env:N\codex-app-server.exe" --version
```

Check: `codex-app-server --version` reports the Native version the manifest names, and
`cute-codex-build.json` records that version and the native commit from the signed manifest.

Now save the Python script of section 5.3 (the block under "Write the manifest") as
`~/release-download/write-manifest.py` (Windows: `%USERPROFILE%\release-download\write-manifest.py`).
It reads `N`, `RELEASE_DIR` and `NATIVE_COMMIT`, which the settings file sets (`NATIVE_COMMIT` from
the unpacked `cute-codex-build.json`, so load the file again after unpacking, as below). Then run it
and select the manifest:

```sh
. ~/release-download/release-install.env
python3 - "$HOME/release-download/manifest.json" "$N/cute-codex-build.json" "$VERSION" <<'PY'
import json, sys
m, b = (json.load(open(p)) for p in sys.argv[1:3])
assert m["cutex"]["release"] == sys.argv[3], "STOP: unexpected backend release"
assert m["native"]["version"] == b["version"], "STOP: native version mismatch"
assert m["native"]["commit"] == b["commit"], "STOP: native commit mismatch"
print("native commit ok")
PY
if [ "$?" -ne 0 ]; then echo "STOP: native identity did not match"; else
  python3 ~/release-download/write-manifest.py &&
  cutex human install-runtime "$RELEASE_DIR/manifests/default.json" &&
  grep '"home"' ~/.tethys-une/archive/fresh-agent-permissions/migration.json
fi
```

```powershell
Invoke-Expression (Get-Content -Raw "$env:USERPROFILE\release-download\release-install.env.ps1")
$manifest = Get-Content -Raw "$Dl\manifest.json" | ConvertFrom-Json
$nativeBuild = Get-Content -Raw "$env:N\cute-codex-build.json" | ConvertFrom-Json
if ($manifest.cutex.release -cne $Version) { throw 'STOP: unexpected backend release' }
if ($manifest.native.version -cne $nativeBuild.version) { throw 'STOP: native version mismatch' }
if ($manifest.native.commit -cne $nativeBuild.commit) { throw 'STOP: native commit mismatch' }
$env:NATIVE_COMMIT = $nativeBuild.commit
"native commit ok"
py "$Dl\write-manifest.py"
cutex human install-runtime "$env:RELEASE_DIR\manifests\default.json"
Select-String '"home"' "$env:USERPROFILE\.tethys-une\archive\fresh-agent-permissions\migration.json"
```

Check: `native commit ok`; the script prints `<install base>/releases/<VERSION>/manifests/default.json`;
`install-runtime` prints `native_home` = `~/.tethys-une/codex-home` and `bundle_manifest` = that same
file. It verifies every pinned file, so an error here names the file that is wrong. After B.2 the
last line prints `"home": "fresh"` (section 5.3 explains the record).

(After B.2a the host has no `~/release-download/manifest.json` yet: download and verify it with the
"host files" blocks of B.1 first. The release directory is the one the installer made,
`<install base>/releases/<VERSION>`.)

Then start TethysUNE Core and check it: **section 6**.

### B.4 Install the desktop

The package is the same portable layout as section 7, without the `src/` checkout. Installed as
below (`releases/<version>` + `current`, channel `release`), it can update itself from the GitHub
Releases (B.5).

Linux:

```sh
. ~/release-download/release-install.env
mkdir -p "$DESKTOP_BASE/releases/$DESKTOP_VERSION"
tar -xzf ~/release-download/cutex-desktop-$DESKTOP_VERSION-linux-x64.tar.gz -C "$DESKTOP_BASE/releases/$DESKTOP_VERSION" --strip-components=1
ln -sfn "$DESKTOP_BASE/releases/$DESKTOP_VERSION" "$DESKTOP_BASE/current"
echo release > "$DESKTOP_BASE/channel"
test -x "$DESKTOP_BASE/current/cutex" && echo "desktop ok"
sysctl kernel.apparmor_restrict_unprivileged_userns 2>/dev/null
```

If the last line prints `= 1` (Ubuntu 23.10 and later), the app needs an AppArmor profile before its
first start (section 7.1 explains why). The package carries a script that checks this install and,
when needed, writes the profile and prints the commands to load it. It never runs sudo itself:

```sh
. ~/release-download/release-install.env
bash "$DESKTOP_BASE/current/scripts/lib/linux-apparmor.sh" "$DESKTOP_BASE"
```

The profile file is always `$DESKTOP_BASE/apparmor-cutex-desktop`. It allows both program names this
release line uses, `releases/*/cutex` (0.3.1) and `releases/*/tethys-une` (0.3.2 and later), under
the real path of this install, so it stays valid across updates and the rename. It is installed as
`/etc/apparmor.d/<name>` with profile name `cutex-desktop`, or `cutex-desktop-<suffix>` when another
install already uses that name.

- Exit status 0: nothing is needed, or a matching profile is already installed and loaded. Go on.
- Exit status 1: the person has to act. Pass on exactly what the script printed:
  - an older profile this install manages, not edited by hand, allows only `releases/*/cutex`: it
    prints the commands that replace it with the two-name profile
    (`sudo install -m 644 "$DESKTOP_BASE/apparmor-cutex-desktop" /etc/apparmor.d/<name>` and
    `sudo apparmor_parser -r /etc/apparmor.d/<name>`), or the same two commands for a first install;
  - the two-name profile is installed but not loaded: it prints only the reload command
    (`sudo apparmor_parser -r /etc/apparmor.d/<name>`);
  - the profile was edited by hand, its path clashes, or it is unclear which install owns it: it
    prints no overwrite command, only what to check. Ask the person to look at it; do not replace it.

  Then run the script again until it exits 0.
- Exit status 2: wrong arguments. Check that the command passes the install directory as its only
  argument.

If the app later aborts at start with `The SUID sandbox helper binary was found, but is not
configured correctly`, the profile is missing or not loaded: run the script above again.

Start the app detached, in the graphical session (rule 6):

```sh
. ~/release-download/release-install.env
setsid -f "$DESKTOP_BASE/current/cutex" >/dev/null 2>&1 </dev/null
```

If no window appears, your shell may not belong to the graphical session (`echo
"$DISPLAY$WAYLAND_DISPLAY"` prints nothing): ask the person to run the same command in a terminal
of their desktop session.

The Linux package adds no app-menu entry by itself. Optionally (ask the person; if
`~/.local/share/applications/cutex-desktop.desktop` already exists, leave it alone), add one for
your user so TethysUNE can be started from the app menu after a reboot. It points at `current`, so it
stays valid across updates (the app later keeps its icon in step with Settings → Appearance, and
changes nothing else in it):

```sh
. ~/release-download/release-install.env
LAUNCHER=~/.local/share/applications/cutex-desktop.desktop
if [ -e "$LAUNCHER" ]; then echo "launcher already exists, not changed"; else
  mkdir -p ~/.local/share/applications
  cat > "$LAUNCHER" <<LAUNCHER_END
[Desktop Entry]
Type=Application
Name=TethysUNE
Exec="$DESKTOP_BASE/current/cutex"
Icon=$DESKTOP_BASE/current/resources/app/resources/icons/icon-256.png
Terminal=false
Categories=Development;
LAUNCHER_END
  echo "launcher ok"
fi
```

Without it, start the app again with the `setsid` line above (or `"$DESKTOP_BASE/current/cutex"`
in a terminal).

Windows:

```powershell
Invoke-Expression (Get-Content -Raw "$env:USERPROFILE\release-download\release-install.env.ps1")
$Rel = "$DesktopBase\releases\$DesktopVersion"
New-Item -ItemType Directory -Force "$DesktopBase\releases" | Out-Null
Expand-Archive "$Dl\cutex-desktop-$DesktopVersion-windows-x64.zip" -DestinationPath "$DesktopBase\releases\unpack-$DesktopVersion"
Move-Item "$DesktopBase\releases\unpack-$DesktopVersion\cutex-desktop-$DesktopVersion-windows-x64" $Rel
Remove-Item "$DesktopBase\releases\unpack-$DesktopVersion"
if (Test-Path "$DesktopBase\current") { (Get-Item "$DesktopBase\current").Delete() }
New-Item -ItemType Junction -Path "$DesktopBase\current" -Target $Rel | Out-Null
Set-Content -Path "$DesktopBase\channel" -Value release
Get-ChildItem "$DesktopBase\current\cutex.exe"
Start-Process "$DesktopBase\current\cutex.exe"
```

The first start creates the Start-menu shortcut **TethysUNE** (start the app from there afterwards) and
registers TethysUNE under the current user's **Installed apps**, where it can be uninstalled (section 12).
If you downloaded the zip with a browser, Windows SmartScreen may warn on the first start (B.6).

macOS (the desktop only; connect to your TethysUNE Core machine as in section 7.4). The app lives in
`~/Applications/cutex-desktop/releases/<version>.noindex/Cutex.app` (`.noindex`: Spotlight lists only
the launcher); on its first start it creates `~/Applications/Cutex.app`, a copy it keeps on the
current version, which is the one to start (and pin to the Dock) from then on:

```sh
. ~/release-download/release-install.env
cd ~/release-download
F=cutex-desktop-$DESKTOP_VERSION-macos-$ARCH.zip
minisign -Vm "$F" -P "$PUB"                # downloaded in B.1; verify again before unpacking
REL="$DESKTOP_BASE/releases/$DESKTOP_VERSION.noindex"
mkdir -p "$DESKTOP_BASE/releases"
ditto -x -k "$F" "$DESKTOP_BASE/releases/unpack-$DESKTOP_VERSION"
mv "$DESKTOP_BASE/releases/unpack-$DESKTOP_VERSION/cutex-desktop-$DESKTOP_VERSION-macos-$ARCH" "$REL"
rm -r "$DESKTOP_BASE/releases/unpack-$DESKTOP_VERSION"
xattr -dr com.apple.quarantine "$REL/Cutex.app"
codesign --verify --deep --strict "$REL/Cutex.app" && echo "signature ok"
ln -sfn "$REL" "$DESKTOP_BASE/current"
echo release > "$DESKTOP_BASE/channel"
open "$DESKTOP_BASE/current/Cutex.app"
```

Check: `signature ok`, and about 20 seconds after the window appears `~/Applications/Cutex.app`
exists. If `~/Applications/Cutex.app` already existed (an earlier install that copied the app there
by hand), the app leaves it alone and it stays on its old version: quit TethysUNE, move that copy to the
Trash, and start `"$DESKTOP_BASE/current/Cutex.app"` once more. If macOS still blocks the first start,
see B.6.

Then go on with **section 7.3** (first start) and **section 8** (first account and agent).

### B.5 Updating a binary install

- **TethysUNE Core** (and the Codex runtime it brings): Settings → Updates → **Host backend updates**; select
  the host first. What the page offers depends on that host:
  - **A managed host** (installed with `cutex service install` or the signed bootstrap installer):
    check, download and verify, then **Update**; after you confirm, the host waits until every agent
    is idle (**Wait at most** sets how long; if one is still busy then, the update is deferred and
    nothing changes). The same page has **Roll back** (to the release kept on the host; session data
    are not rolled back) and **History**. If this update can't be used or fails, the signed bootstrap
    installer (B.2a, when the release provides it) can upgrade TethysUNE Core on an older managed install: the
    same full upgrade, except that existing agents stay on their current runtime. The installer refuses a
    one-way update, and every update from 0.2.x to 0.3.1 is one-way: for those, this page (it asks you
    to type the release name) is the way, and it does not offer the installer.
  - **Maintenance upgrade**: when a verified build plan is on the host, the same page also has this
    section. It pauses every agent on the host, switches to the verified backend build and brings
    everything back in two stages; you can cancel at any time before the switch.
  - **A hand-deployed host** shows **This host can't be updated from here**: the desktop does not
    check, download or change anything on it. The page shows the commands that make it a managed
    install (run them with `--dry-run` first); otherwise keep upgrading it the way it was installed.

  From the CLI on the host: `cutex upgrade check`, then `cutex upgrade stage` to download, verify and
  preflight the release, then `cutex upgrade apply` after reviewing the result
  (`cutex upgrade apply --confirm-one-way <release>` for a one-way migration you have reviewed;
  `--max-wait <secs>` ends the wait if agents stay busy). `cutex upgrade status`, `cutex upgrade
  history` and `cutex upgrade rollback --dry-run` show the state. See the
  backend upgrade guide, `docs/backend-upgrade.md` in the TethysUNE Core repository.
  Update each host separately; desktop features that need a newer backend appear only on hosts that
  support them.
- **The desktop** (Linux, Windows, macOS): Settings → Updates → **Desktop updates & diagnostics**.
  The app asks `api.github.com` for the latest release of `senxiu-official/tethys-une` (at most
  once an hour in the background; **Check now** asks at once). GitHub's "latest release" is the newest
  regular release: drafts and pre-releases are never offered in the app; install such a release by
  hand (below). When a newer version is offered, an **Update** button appears next to Settings and
  the page shows **New version <version>**. **Update** (confirm with **Update and restart**) downloads
  the platform package with its `.minisig`, `SHA256SUMS` and `SHA256SUMS.minisig` into
  `<desktop base>/.update-download` (only from github.com and GitHub's download hosts), verifies both
  signatures with the release key above (or the spare key) and the package's SHA-256 against the
  signed `SHA256SUMS`, unpacks it into `releases/<new version>` (macOS: `<new version>.noindex`,
  unpacked with `ditto`, the quarantine mark removed and the app's signature checked with
  `codesign --verify --deep --strict`, then `~/Applications/Cutex.app` refreshed), points `current`
  at it and restarts. If anything does not verify, nothing changes and the button says **Retry
  update**. If the new version does not come up within 25 seconds, `current` is switched back to the
  previous release by itself. Older releases are tidied up as in section 9 (Old releases). Desktop
  settings and enabled modules are not stored in the install folder, so they survive an update.
  It needs network access to github.com, nothing else (no git, no Node.js). It uses the computer's
  proxy settings the way Chrome does (Windows / macOS system proxy including automatic configuration,
  Linux desktop proxy settings or `HTTPS_PROXY`). A proxy that asks for a user name and password is not
  supported: the page then says **Unable to connect to the update source** (update by hand, below).
  Only the standard portable layout of B.4 can update itself.

  The same by hand (a pre-release, no network access from the app, or a package not in the B.4
  layout): download and verify the new package (B.1, with the new `DESKTOP_VERSION`), unpack it next
  to the old one as `releases/<new version>` and point `current` at it (Linux: the `ln -sfn` line of
  B.4; Windows: the junction lines of B.4; macOS: the lines of B.4 from `REL=` to `ln -sfn`), then
  quit the app from the tray and start it again.

### B.6 Unsigned app warnings

The binaries are signed with the minisign key above, but not with a paid code-signing certificate
(no Apple Developer ID or notarization, no Windows Authenticode), so the operating system does not
know the publisher:

- **Windows**: if the zip came through a browser (which marks downloads; `curl.exe` as in B.1 does
  not), SmartScreen says "Windows protected your PC" on the first start: click
  **More info → Run anyway**. To clear the download mark for the whole folder instead:
  `Get-ChildItem -Recurse "$DesktopBase\releases\$DesktopVersion" | Unblock-File`. The same applies to
  the bootstrap installer (B.2a), but only after its `.minisig` has verified.
- **macOS**: "TethysUNE cannot be opened because the developer cannot be verified" (or "Apple could not
  verify…"). Open the app once, then open System Settings → Privacy & Security and click **Open
  Anyway**, and confirm. On older macOS versions, Control-click `Cutex.app` → **Open** → **Open** also
  works. The keychain prompt of section 10 applies too.
- **Linux**: nothing beyond the AppArmor step of B.4.

The TethysUNE Core and cute-codex command-line programs get no such warnings when started from a terminal.

### B.7 Known issues

The current list of known issues (with workarounds) is
[docs/KNOWN-ISSUES.md](../KNOWN-ISSUES.md);
the app shows the same list under Settings → About (关于) → Known issues. Read it before reporting a
problem. Among them: phone pairing and push notifications are unavailable (there is no public mobile
app); the Job Service and NCI remote jobs run on Linux hosts only; the macOS desktop has no local
backend and connects to a Windows or Linux host; the Linux Codex runtime needs system bubblewrap,
Linux 5.3 or newer and a host policy that allows its sandbox; TethysUNE cannot verify the telemetry of
third-party runtimes (Claude Code, Kimi Code, Google Antigravity); and Claude Code started by TethysUNE
turns off some features that depend on remote feature flags.

<!-- ======== §2–§6 come from the source-build draft ======== -->

## 2. Get the sources

Sections 2 to 7 are the from-source path. Skip them if you installed from the release binaries
(section B).

Build the TethysUNE Core and cute-codex sources of this release: they are published and tested together.
Each repository tags its releases (TethysUNE Core: `v0.3.1`; cute-codex:
`cute-codex-v0.177.3-r86`). Clone exactly those tags; if a tag does not
exist, stop and report it (open an issue on https://github.com/senxiu-official/tethys-une/issues)
instead of using another branch or tag.

Linux:

```sh
CUTEX_REF='v0.3.1'
NATIVE_REF='cute-codex-v0.177.3-r86'
mkdir -p ~/src && cd ~/src
git clone --branch "$CUTEX_REF" https://github.com/senxiu-official/tethys-une-core.git cutex
git clone --branch "$NATIVE_REF" https://github.com/senxiu-official/cute-codex.git
```

Windows (PowerShell; `core.autocrlf` must already be `false`, section 1):

```powershell
$CutexRef = 'v0.3.1'
$NativeRef = 'cute-codex-v0.177.3-r86'
New-Item -ItemType Directory -Force "$env:USERPROFILE\src" | Out-Null
Set-Location "$env:USERPROFILE\src"
git clone --branch $CutexRef https://github.com/senxiu-official/tethys-une-core.git cutex
git clone --branch $NativeRef https://github.com/senxiu-official/cute-codex.git
```

Check: `git -C cute-codex log -1 --oneline` and `git -C cutex log -1 --oneline` both print a commit
(git also says the checkout is in "detached HEAD" state; that is expected for a tag).

## 3. Build cute-codex (the agent runtime)

You need these files from cute-codex, all built from the same commit. They are the files of a
cute-codex release archive, and the commands below are the cargo runs of its release build script
(`.github/cute-codex/build-natives.sh` in the cute-codex repository), which wins if this guide and
the script ever disagree:

| File (Windows: `.exe`) | Built by |
|---|---|
| `codex-app-server` | `cargo build -p codex-app-server` |
| `codex` (the terminal UI; also the Job Service's sandbox launcher) | `cargo build -p codex-cli` |
| `codex-exec-server` (shipped in the release archive; TethysUNE Core does not pin it) | `cargo build -p codex-exec-server-cli` |
| `codex-code-mode-host` | `cargo build -p codex-code-mode-host` (needs a V8 download, 3.2) |
| `codex_app_server_protocol.schemas.json` | generated by the `codex` you built (end of 3.1) |

Build from an **LF export** of the commit (`git archive`), not from the working copy: the runtime
embeds SQL migrations whose checksums must match the bytes in git.

**Toolchain.** Use the Rust toolchain that `codex-rs/rust-toolchain.toml` names in the commit you
build; the blocks below read it from there (Linux and Windows) and install it.

**Linux only, once.** The cute-codex release build installs these development packages, and agents'
sandboxed commands need bubblewrap (`bwrap`) on PATH: neither a source build nor the release archive
ships one. Ask the person first (rule 3; this needs `sudo`). On Ubuntu / Debian:

```sh
sudo apt install -y pkg-config libssl-dev libcap-dev liblzma-dev libbz2-dev libzstd-dev zlib1g-dev bubblewrap
bwrap --version
```

Check: `bwrap --version` prints a version.

### 3.1 Export and build the app-server and the CLI

Linux:

```sh
cd ~/src
NATIVE_COMMIT=$(git -C cute-codex rev-parse HEAD)
mkdir -p ~/src/build
rm -rf ~/src/build/native
git -C cute-codex -c core.autocrlf=false archive --format=tar --prefix=native/ "$NATIVE_COMMIT" | tar -x -C ~/src/build
cd ~/src/build/native/codex-rs
export RUSTUP_TOOLCHAIN=$(sed -n 's/^channel = "\(.*\)"$/\1/p' rust-toolchain.toml)
rustup toolchain install "$RUSTUP_TOOLCHAIN" --profile minimal --component clippy --component rustfmt --component rust-src
export CARGO_NET_GIT_FETCH_WITH_CLI=true
cargo fetch --locked
cargo build --locked --release -p codex-cli -p codex-app-server -p codex-exec-server-cli --bin codex --bin codex-app-server --bin codex-exec-server
rm -rf ~/src/build/native-schema
target/release/codex app-server generate-json-schema --out ~/src/build/native-schema --experimental
ls ~/src/build/native-schema/codex_app_server_protocol.schemas.json
```

Windows (Developer PowerShell):

```powershell
Set-Location "$env:USERPROFILE\src"
$NativeCommit = (git -C cute-codex rev-parse HEAD).Trim()
New-Item -ItemType Directory -Force "$env:USERPROFILE\src\build" | Out-Null
if (Test-Path "$env:USERPROFILE\src\build\native") { Remove-Item -Recurse -Force "$env:USERPROFILE\src\build\native" }
git -C cute-codex -c core.autocrlf=false archive --format=tar --prefix=native/ -o "$env:USERPROFILE\src\build\native.tar" $NativeCommit
tar -xf "$env:USERPROFILE\src\build\native.tar" -C "$env:USERPROFILE\src\build"
Set-Location "$env:USERPROFILE\src\build\native\codex-rs"
$env:RUSTUP_TOOLCHAIN = (Select-String -Path rust-toolchain.toml -Pattern '^channel = "(.*)"$').Matches[0].Groups[1].Value
rustup toolchain install $env:RUSTUP_TOOLCHAIN --profile minimal --component clippy --component rustfmt --component rust-src
$env:CARGO_NET_GIT_FETCH_WITH_CLI = 'true'
cargo fetch --locked
cargo build --locked --release -p codex-cli -p codex-app-server -p codex-exec-server-cli --bin codex --bin codex-app-server --bin codex-exec-server
$Schema = "$env:USERPROFILE\src\build\native-schema"
if (Test-Path $Schema) { Remove-Item -Recurse -Force $Schema }
.\target\release\codex.exe app-server generate-json-schema --out $Schema --experimental
Get-Item "$Schema\codex_app_server_protocol.schemas.json"
```

Check: `target/release/codex-app-server --version` prints `codex-app-server <version>` (for example
`codex-app-server 0.177.3-r86`). Remember that version; section 5 uses it. The
last line lists the generated schema. Compiler `warning:` lines are expected in this and the other
builds; only `error:` lines (and a non-zero exit) mean the build failed. If the Windows build fails
with a path that is too long, run `git config --global core.longpaths true` (ask first, rule 3) and
run the block again.

The schema must be the one the `codex` you built generates with `--experimental` (as the release
build does), not the `codex_app_server_protocol.schemas.json` checked into the source tree: that one
leaves out the experimental methods and fields TethysUNE Core uses.

### 3.2 Build the code-mode host

`codex-code-mode-host` links V8 with its sandbox feature. The prebuilt V8 archive for that build
is published by OpenAI on the `rusty-v8-v<version>` release of `openai/codex`, not by
`denoland/rusty_v8` (a plain `cargo build` fails with a 404 download error). The source tree pins
the checksum of each per-target checksum file in
`third_party/v8/rusty_v8_<version>_release_manifests.sha256`, so the download is verified before
use (the same checks as the release build script and `.github/actions/setup-rusty-v8`).

Linux:

```bash
cd ~/src/build/native
V8=$(awk '/^name = "v8"$/{getline; gsub(/[^0-9.]/,""); print; exit}' codex-rs/Cargo.lock)
T=x86_64-unknown-linux-gnu
P=ptrcomp_sandbox_release
BASE=https://github.com/openai/codex/releases/download/rusty-v8-v$V8
mkdir -p ~/src/build/v8 && cd ~/src/build/v8
for f in rusty_v8_${P}_$T.sha256 librusty_v8_${P}_$T.a.gz src_binding_${P}_$T.rs; do
  curl -fsSL --retry 3 -o "$f" "$BASE/$f"
done
# the checksum file must match the pin in the source tree, and the two files must match the checksum file
grep -F "  rusty_v8_${P}_$T.sha256" ~/src/build/native/third_party/v8/rusty_v8_${V8//./_}_release_manifests.sha256 | sha256sum --check -
tr -d '\r' < rusty_v8_${P}_$T.sha256 | sha256sum --check -
export RUSTY_V8_ARCHIVE=$PWD/librusty_v8_${P}_$T.a.gz RUSTY_V8_SRC_BINDING_PATH=$PWD/src_binding_${P}_$T.rs
cd ~/src/build/native/codex-rs
export RUSTUP_TOOLCHAIN=$(sed -n 's/^channel = "\(.*\)"$/\1/p' rust-toolchain.toml)
export CARGO_NET_GIT_FETCH_WITH_CLI=true
cargo build --locked --release -p codex-code-mode-host --bin codex-code-mode-host
```

Windows (Developer PowerShell):

```powershell
Set-Location "$env:USERPROFILE\src\build\native"
$V8 = (Select-String -Path codex-rs\Cargo.lock -Pattern '^name = "v8"$' -Context 0,1).Context.PostContext[0] -replace '[^0-9.]', ''
$T = 'x86_64-pc-windows-msvc'; $P = 'ptrcomp_sandbox_release'
$Base = "https://github.com/openai/codex/releases/download/rusty-v8-v$V8"
$V8Dir = "$env:USERPROFILE\src\build\v8"; New-Item -ItemType Directory -Force $V8Dir | Out-Null
$Manifest = "rusty_v8_${P}_$T.sha256"; $Archive = "rusty_v8_${P}_$T.lib.gz"; $Binding = "src_binding_${P}_$T.rs"
foreach ($f in $Manifest, $Archive, $Binding) { curl.exe -fsSL --retry 3 -o "$V8Dir\$f" "$Base/$f" }
$pins = "third_party\v8\rusty_v8_$($V8 -replace '\.', '_')_release_manifests.sha256"
$expected = ((Get-Content $pins | Where-Object { $_ -like "*  $Manifest" }) -split '\s+')[0]
if ((Get-FileHash -Algorithm SHA256 "$V8Dir\$Manifest").Hash.ToLower() -ne $expected) { throw 'V8 checksum file mismatch' }
foreach ($line in Get-Content "$V8Dir\$Manifest" | Where-Object { $_.Trim() }) {
  $hash, $name = $line.Trim() -split '\s+', 2
  if ((Get-FileHash -Algorithm SHA256 "$V8Dir\$name").Hash.ToLower() -ne $hash) { throw "$name checksum mismatch" }
}
$env:RUSTY_V8_ARCHIVE = "$V8Dir\$Archive"; $env:RUSTY_V8_SRC_BINDING_PATH = "$V8Dir\$Binding"
$env:CARGO_NET_GIT_FETCH_WITH_CLI = 'true'
Set-Location codex-rs
$env:RUSTUP_TOOLCHAIN = (Select-String -Path rust-toolchain.toml -Pattern '^channel = "(.*)"$').Matches[0].Groups[1].Value
cargo build --locked --release -p codex-code-mode-host --bin codex-code-mode-host
```

Check: `target/release/codex-code-mode-host` (`.exe`) exists. Any checksum mismatch: stop, do not
build with an unverified download.

## 4. Build TethysUNE Core

TethysUNE Core has no toolchain file of its own: build it with the toolchain section 3 used, the one
`codex-rs/rust-toolchain.toml` names in your cute-codex commit.

Linux:

```sh
cd ~/src/cutex
TC=$(sed -n 's/^channel = "\(.*\)"$/\1/p' ~/src/cute-codex/codex-rs/rust-toolchain.toml)
rustup toolchain install "$TC" --profile minimal
CUTEX_COMMIT=$(git rev-parse HEAD) CUTEX_CHANNEL=release cargo +"$TC" build --locked --release --bin cutex --bin cutex-mcp
./target/release/cutex --version
```

Windows (Developer PowerShell):

```powershell
Set-Location "$env:USERPROFILE\src\cutex"
$TC = (Select-String -Path "$env:USERPROFILE\src\cute-codex\codex-rs\rust-toolchain.toml" -Pattern '^channel = "(.*)"$').Matches[0].Groups[1].Value
rustup toolchain install $TC --profile minimal
$env:CUTEX_COMMIT = (git rev-parse HEAD).Trim(); $env:CUTEX_CHANNEL = 'release'
cargo "+$TC" build --locked --release --bin cutex --bin cutex-mcp
.\target\release\cutex.exe --version
```

Check: `cutex --version` prints `tethys-une-core <version> (<first 7 characters of the commit you built>)`
(warnings during the build are expected; only `error:` matters). `CUTEX_COMMIT` names the install
(`dev-<commit>`, section 5.2); on a managed install of a published release, TethysUNE Core also compares it
with the commit in that release's signed manifest before it installs components. `CUTEX_CHANNEL=release`
makes `release` the default channel: the one `cutex service install` uses unless you pass
`--channel`, and so the channel whose update manifest the host fetches.

## 5. Set up the TethysUNE Core home and the runtime

### 5.1 Create `~/.tethys-une` with its tokens

TethysUNE Core keeps all state in `~/.tethys-une` (Windows: `%USERPROFILE%\.tethys-une`). The desktop finds the local
daemon through `management_api_token` in `~/.tethys-une/config.json`; a fresh TethysUNE Core does not create that
token, so create it now (two different random tokens, never printed).

This section and the next set up a **new** host: one without TethysUNE Core data. Leave
`TETHYS_UNE_HOME` and `CUTEX_HOME` unset (with either set, `cutex service install` refuses with
`this CUTEX_HOME is not an initialized cutex instance; …`: a separate named instance is not
covered by this guide). First check that the host has no older data; if a line starting with `STOP`
appears, stop and report it (rule 4):

Linux:

```sh
for d in ~/.cutex ~/.codez-cli ~/.codex-codez; do [ -e "$d" ] && echo "STOP: $d exists"; done
[ -e ~/.tethys-une ] && ls -A ~/.tethys-une | grep -vxE 'codex-home|config\.json' && echo "STOP: ~/.tethys-une already holds data"
```

Windows (PowerShell):

```powershell
foreach ($d in '.cutex', '.codez-cli', '.codex-codez') { if (Test-Path "$env:USERPROFILE\$d") { "STOP: $d exists" } }
if (Get-ChildItem -Force "$env:USERPROFILE\.tethys-une" -ErrorAction SilentlyContinue | Where-Object Name -notin 'codex-home', 'config.json') { 'STOP: .tethys-une already holds data' }
```

Then create the directory and the tokens:

Linux:

```sh
mkdir -p ~/.tethys-une/codex-home && chmod 700 ~/.tethys-une ~/.tethys-une/codex-home
touch ~/.tethys-une/codex-home/config.toml
python3 - <<'PY'
import json, os, secrets
p = os.path.expanduser("~/.tethys-une/config.json")
c = json.load(open(p)) if os.path.exists(p) else {}
c.setdefault("agent_bus_enabled", True)
c.setdefault("agent_bus_token", secrets.token_hex(32))
c.setdefault("management_api_token", secrets.token_hex(32))
assert c["agent_bus_token"] != c["management_api_token"]
fd = os.open(p, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(fd, "w") as f:
    json.dump(c, f, indent=2)
print("config.json ok:", sorted(c))
PY
```

Windows (PowerShell):

```powershell
$CoreHome = "$env:USERPROFILE\.tethys-une"
New-Item -ItemType Directory -Force "$CoreHome\codex-home" | Out-Null
if (-not (Test-Path "$CoreHome\codex-home\config.toml")) { New-Item -ItemType File "$CoreHome\codex-home\config.toml" | Out-Null }
@'
import json, os, secrets
p = os.path.join(os.environ["USERPROFILE"], ".tethys-une", "config.json")
c = json.load(open(p, encoding="utf-8")) if os.path.exists(p) else {}
c.setdefault("agent_bus_enabled", True)
c.setdefault("agent_bus_token", secrets.token_hex(32))
c.setdefault("management_api_token", secrets.token_hex(32))
assert c["agent_bus_token"] != c["management_api_token"]
json.dump(c, open(p, "w", encoding="utf-8"), indent=2)
print("config.json ok:", sorted(c))
'@ | py -
```

Check: the script prints `config.json ok: ['agent_bus_enabled', 'agent_bus_token', 'management_api_token']`.

Change nothing in `~/.tethys-une` until `cutex service install` (5.2, or B.2) has run. The install
registers this directory as the host's TethysUNE Core instance only while it holds exactly what this section
wrote: `config.json` with these three keys and an empty `codex-home/config.toml`. Another key, text
in `config.toml`, any other file, or a second data directory next to it (`~/.cutex`, `~/.codez-cli`,
`~/.codex-codez`) makes the install refuse before it copies anything (section 11).

If you edit `config.json` by hand later, keep it valid JSON: TethysUNE Core silently falls back to all defaults
(and loses the token) when it cannot parse the file.

**A token is missing after the install** (the desktop says TethysUNE Core is not installed, section 11):
do not redo this whole section, its first check stops on an installed host. First run
`cutex instance show` and go on only if `home:` is your `~/.tethys-une`; if it is not (for example
on a host upgraded from an older release), STOP and report it. Otherwise ask the person, stop
the services (section 6), run only the script above that creates the tokens (it keeps every key
that is already there and adds the missing ones), then start the services again. If `config.json`
is not valid JSON, report it instead of overwriting it.

### 5.2 Install the services

`cutex service install` copies the `cutex` and `cutex-mcp` you just built into an install base and
registers the background services:

| | Install base | Services |
|---|---|---|
| Linux | `~/.local/share/tethys-une-core` (or `$XDG_DATA_HOME/tethys-une-core`) | systemd user units `tethys-une-agent-bus.service`, `tethys-une-management-api.service` |
| Windows | `%LOCALAPPDATA%\tethys-une-core` | Task Scheduler task `\TethysUNE\tethys-une-supervisor` (runs at logon, no admin rights) |

The Management API also runs the notification worker (webhook delivery and the notification states
the desktop shows), so there is no separate `cutex notify run` service to set up. On Windows, the
Services page of the `cutex` TUI starts and stops both services through the
`\TethysUNE\tethys-une-supervisor` task.

Install without starting yet (the runtime is selected first):

Linux:

```sh
CORE_BASE=~/.local/share/tethys-une-core
if ~/src/cutex/target/release/cutex service install --channel release --no-start; then
  ls "$CORE_BASE/releases"          # one directory: dev-<commit>
  mkdir -p ~/.local/bin; L=~/.local/bin/cutex
  [ -e "$L" ] || [ -L "$L" ] || ln -s "$CORE_BASE/current/cutex" "$L"
  if [ "$(readlink "$L")" != "$CORE_BASE/current/cutex" ]; then echo "STOP: $L already exists; report it, do not replace it"
  else
    cutex service status
    cutex instance show
  fi
else echo "STOP: service install failed; report its output"; fi
```

Windows:

```powershell
& "$env:USERPROFILE\src\cutex\target\release\cutex.exe" service install --channel release --no-start
$CoreBase = "$env:LOCALAPPDATA\tethys-une-core"
Get-ChildItem "$CoreBase\releases"   # one directory: dev-<commit>
# put cutex on PATH for your user (new shells pick it up)
$UserPath = [Environment]::GetEnvironmentVariable('Path', 'User')
if (($UserPath -split ';') -notcontains "$CoreBase\bin") {
  [Environment]::SetEnvironmentVariable('Path', ((@($UserPath -split ';' | Where-Object { $_ }) + "$CoreBase\bin") -join ';'), 'User')
}
if (($env:Path -split ';') -notcontains "$CoreBase\bin") { $env:Path += ";$CoreBase\bin" }
cutex service status
cutex instance show
```

Check:

- `cutex service status` prints a JSON document about both services. They are installed but not
  started yet, so `inactive` (Linux `ActiveState`) is correct here; section 6 starts them. On Linux
  the install may also print a hint to run `loginctl enable-linger <user>` (section 1).
- `cutex instance show` prints `default instance` and `home:` your `~/.tethys-une`. The install
  registered the directory of 5.1 as this host's instance (it also adds `~/.cutex` as a link to it for
  older tools; leave the link in place).
- If the install stopped with an error instead, nothing was copied: see section 11 and report it.
  Do not delete or edit files in `~/.tethys-une` to get past it. If it failed later (while copying
  files or registering the services), run the same `service install` command again; it continues
  with the instance it already registered.

These are the names a new install gets. A host installed by an older release keeps its
`cutex-agent-bus.service` / `cutex-management-api.service` units or its `\Cutex\cutex-supervisor` task,
also after updates; use those names on such a host.

Note: the desktop app's own executable is also called `cutex` (`cutex.exe`). Only the install base
above goes on PATH, never the desktop's folder.

### 5.3 Select the runtime for new agents

New agents start from a **runtime bundle manifest**: a JSON file that pins the cute-codex files and
the `cutex-mcp` tool facade by path and SHA-256. TethysUNE Core checks every pinned file before it starts an
agent and refuses one that changed, so copy the cute-codex files to a directory you will not rebuild
into: `natives/<version>/` of the install base, the place a backend update also uses.

Linux (the release build carries debug info; `strip -o` copies the binaries without it, as the
cute-codex release build does):

```sh
CORE_BASE=~/.local/share/tethys-une-core
NATIVE_COMMIT=$(git -C ~/src/cute-codex rev-parse HEAD)      # the commit built in 3.1
RELEASE_DIR="$CORE_BASE/releases/dev-$(git -C ~/src/cutex rev-parse HEAD | cut -c1-7)"
test -x "$RELEASE_DIR/cutex-mcp" && echo "release dir ok: $RELEASE_DIR"
NATIVE_VERSION=$(~/src/build/native/codex-rs/target/release/codex-app-server --version | awk '{print $2}')
N="$CORE_BASE/natives/$NATIVE_VERSION"
# Existing agents pin the files of $N: never overwrite them. Copy only into a new version.
if [ -e "$N/codex-app-server" ]; then echo "natives $NATIVE_VERSION already installed, not copied"; else
  mkdir -p "$N"
  for f in codex-app-server codex codex-code-mode-host codex-exec-server; do
    strip -o "$N/$f" ~/src/build/native/codex-rs/target/release/$f
  done
  cp ~/src/build/native-schema/codex_app_server_protocol.schemas.json "$N/"
fi
"$N/codex-app-server" --version && du -sh "$N"
export N RELEASE_DIR NATIVE_COMMIT
```

`RELEASE_DIR` is the release `cutex service install` made from the TethysUNE Core you built in section 4
(`dev-<first 7 characters of its commit>`); the check line must print `release dir ok`. These lines
recompute everything, so they also work in a new shell.

Windows:

```powershell
$CoreBase = "$env:LOCALAPPDATA\tethys-une-core"
$NativeVersion = ((& "$env:USERPROFILE\src\build\native\codex-rs\target\release\codex-app-server.exe" --version) -split ' ')[1]
$env:N = "$CoreBase\natives\$NativeVersion"
# Existing agents pin the files of $env:N: never overwrite them. Copy only into a new version.
if (Test-Path "$env:N\codex-app-server.exe") { "natives $NativeVersion already installed, not copied" } else {
  New-Item -ItemType Directory -Force $env:N | Out-Null
  foreach ($f in 'codex-app-server.exe', 'codex.exe', 'codex-code-mode-host.exe', 'codex-exec-server.exe') { Copy-Item "$env:USERPROFILE\src\build\native\codex-rs\target\release\$f" $env:N }
  Copy-Item "$env:USERPROFILE\src\build\native-schema\codex_app_server_protocol.schemas.json" $env:N
}
$env:RELEASE_DIR = "$CoreBase\releases\dev-" + (git -C "$env:USERPROFILE\src\cutex" rev-parse HEAD).Trim().Substring(0, 7)
if (-not (Test-Path "$env:RELEASE_DIR\cutex-mcp.exe")) { throw "no release dir $env:RELEASE_DIR" }
$env:NATIVE_COMMIT = (git -C "$env:USERPROFILE\src\cute-codex" rev-parse HEAD).Trim()
```

Write the manifest (`python3` on Linux, `py` on Windows; the same script):

```python
import hashlib, json, os, sys
exe = ".exe" if os.name == "nt" else ""
n, rel, commit = os.environ["N"], os.environ["RELEASE_DIR"], os.environ["NATIVE_COMMIT"]
def pin(path):
    path = os.path.realpath(path)
    with open(path, "rb") as f:
        return {"path": path, "sha256": hashlib.sha256(f.read()).hexdigest()}
manifest = {
    "version": 4,
    "upstream_commit": commit,          # informational for version 4
    "native_patch_commit": commit,
    "executable": pin(os.path.join(n, "codex-app-server" + exe)),
    "cli": pin(os.path.join(n, "codex" + exe)),
    "code_mode_host": pin(os.path.join(n, "codex-code-mode-host" + exe)),
    "facade": pin(os.path.join(rel, "cutex-mcp" + exe)),
    "schema": pin(os.path.join(n, "codex_app_server_protocol.schemas.json")),
    "shared_config": pin(os.path.join(os.path.expanduser("~"), ".tethys-une", "codex-home", "config.toml")),
}
out = os.path.join(rel, "manifests", "default.json")
os.makedirs(os.path.dirname(out), exist_ok=True)
with open(out, "w") as f:
    json.dump(manifest, f, indent=2)
print(out)
```

Save it as `~/src/write-manifest.py` (Windows: `%USERPROFILE%\src\write-manifest.py`), run it, then
select the manifest:

```sh
python3 ~/src/write-manifest.py
cutex human install-runtime "$RELEASE_DIR/manifests/default.json"
grep '"home"' ~/.tethys-une/archive/fresh-agent-permissions/migration.json
```

```powershell
py "$env:USERPROFILE\src\write-manifest.py"
cutex human install-runtime "$env:RELEASE_DIR\manifests\default.json"
Select-String '"home"' "$env:USERPROFILE\.tethys-une\archive\fresh-agent-permissions\migration.json"
```

Check: `install-runtime` prints the selection (`bundle_manifest`, `native_home` =
`~/.tethys-une/codex-home`). It verifies every pinned file, so an error here names the file that is wrong.

The first command that opens the new home (here `install-runtime`; `service install`, `service
status`, `upgrade status` and `instance show` do not) decides once whether new agents get the
**Auto** default (a fresh home) or keep full access (a home from an older install) and records it in
`~/.tethys-une/archive/fresh-agent-permissions/migration.json` (Windows: `%USERPROFILE%\.tethys-une\...`).
The last line must print `"home": "fresh"`. If it says `"existing"`, or a command printed
`cutex fresh-agent-permissions: existing home keeps full access for new agents (...)` to stderr,
TethysUNE Core took this home for an old one and wrote the old full-access defaults into `config.json`
(older TethysUNE Core builds did that for a home made with section 5.1); section 8 shows how to undo it.

The optional components come after TethysUNE Core runs: the Claude runtime for Claude Code agents (section
6.1), on Linux the Job Service for long-running jobs (section 6.2), and the other agent programs
(section 6).

## 6. Start TethysUNE Core and check it

After a binary install (section B), begin each block of sections 6 and 6.1 / 6.2 with the line
that loads the settings file (`. ~/release-download/release-install.env`; Windows: the
`Invoke-Expression` line of B.1), so `cutex` is on PATH in that shell.

Linux:

```sh
systemctl --user daemon-reload
systemctl --user enable --now tethys-une-agent-bus.service tethys-une-management-api.service
systemctl --user --no-pager status tethys-une-management-api.service
curl -fsS http://127.0.0.1:24270/ && echo
cutex human doctor --check
```

Windows:

```powershell
schtasks /Run /TN "\TethysUNE\tethys-une-supervisor"
Start-Sleep 5
cutex service status
curl.exe -fsS http://127.0.0.1:24270/
cutex human doctor --check
```

Check: `GET /` answers `ok` (it is the unauthenticated health check) and `doctor --check` reports
no errors. The management API listens on `127.0.0.1` only; do not change that to a network address.

What TethysUNE Core does by itself once running: it fetches a public model price list for the usage page's
cost estimates (once a day by default), and it creates agent scratch directories under
`~/.tethys-une/agents-scratch` for agents created without a working directory.

**Other agent programs.** Besides Codex agents (section 5.3) and Claude Code agents (6.1), TethysUNE Core can
run agents on Kimi Code, DeepSeek Harness and Google Antigravity through the optional components
`kimi-runtime`, `dsh-runtime` and `antigravity-runtime` (Linux x64 and Windows x64). Each one runs a
program the person installs themselves (Node.js 24 and the vendor's CLI; the component README in
`components/<name>/README.md` of the TethysUNE Core repository lists the exact versions and steps). Install
them only if the person asks for them; on a source install use
`cutex component install <name> --from-source ~/src/cutex` (Windows:
`--from-source "$env:USERPROFILE\src\cutex"`), then `cutex component status <name>`. The desktop's
**Settings → 智能体程序 / Agent programs** page shows every agent program of the host with its state
and install action.

### 6.1 Optional: Claude Code agents (the Claude runtime)

Do this if the person asked for Claude Code agents (rule 7 of section 0); skip it otherwise.
The Claude runtime component carries a standalone CPython 3.13, the Claude Code CLI, the Python SDK
and the adapter. It does not use a global Claude CLI or a Python environment of yours. The Python of
section 5.3 that wrote the native manifest is a separate install-tool prerequisite; it is not the
Claude runtime's Python.

Use the bundled Claude Code by default. An already installed Claude Code can be selected explicitly
(the Management setting `claudeCli` = `system`, see the component's README) if the person wants it;
do not substitute a random CLI found inside another SDK installation. The person still needs their
own Claude subscription or API credentials; packaging the CLI does not sign them in.

Install the component. A binary install (section B) downloads the signed archive that belongs to the
installed TethysUNE Core release:

```sh
cutex component install claude-runtime
cutex component status claude-runtime
```

A source install builds it from the checkout instead. That needs a Python 3.11 or newer on PATH
(only to run the download scripts; Ubuntu 22.04's `python3` is 3.10, so install `python3.11` there,
asking first) and network access to GitHub (the pinned standalone Python) and PyPI (the
hash-pinned wheels):

```sh
cutex component install claude-runtime --from-source ~/src/cutex
cutex component status claude-runtime
```

```powershell
cutex component install claude-runtime --from-source "$env:USERPROFILE\src\cutex"
cutex component status claude-runtime
```

A source-built version is named `<version>-source-<hash>`. Without `--from-source`, a source install
answers `component_source_only`; when that error names a verified component version, you may install
that signed version instead with `cutex component install claude-runtime --version <that version>`.

The desktop offers the same install when someone adds a Claude account (账号) or creates a Claude
agent on a host that has no Claude runtime yet, and on **Settings → 智能体程序 / Agent programs**.

`status` reports `state`. `needsUser` lists the remaining `steps`, which you follow and then install
again (the prepared environment is reused):

| Code in `detail.needsUser.code` | What to do |
|---|---|
| `python_missing`, `python_too_old`, `python_venv_missing`, `claude_cli_missing` | For the bundled runtime, report the exact missing bundled file and failed component check; do not silently switch to an external runtime. An explicitly selected system Claude Code, or a `CUTEX_CLAUDE_PYTHON` override, needs those installed separately. |
| `codex_runtime_missing` | Select the Codex runtime first (section 5.3 / B.3) |
| `claude_login_required` | Log in (below); the runtime itself is ready |

Log in once. Either use a Claude subscription: `cutex human claude account login default` runs the
official `claude auth login` for TethysUNE Core's own Claude home (not your `~/.claude`). Or use an API key:
`cutex human claude account add <label> --api --api-key-stdin` and paste the key on stdin. Then add
a Claude account (账号) in the desktop (section 8) and create an agent on it.

Check: `cutex component status claude-runtime` says `ready`, and
`cutex human claude account list` shows the account as logged in. Anything else means the Claude
runtime is **not** installed: report it, do not end the install as done.

An install that finds an incomplete version directory in its way (an earlier attempt that stopped
half-way) moves it aside to `<version>.incomplete-<UTC time>` by itself, keeps it, and unpacks the
version again. If an install says `<dir> exists but was not unpacked from the manifest's archive;
move it away`, move that directory away yourself (do not delete it; keep it for the bug report) and
install again:

```sh
mv "<install base>/components/claude-runtime/<version>" ~/claude-runtime-<version>.broken
cutex component install claude-runtime
cutex component status claude-runtime
```

`<install base>` is the one of section 5.2 (Linux default `~/.local/share/tethys-une-core`; Windows
`%LOCALAPPDATA%\tethys-une-core`), `<version>` the one named in the error (for example `claude-rN`).

Updates and removal: a backend update (section 9) also installs the Claude runtime version that
belongs to the new TethysUNE Core release and selects it for **new** Claude agents. Existing agents keep the
version they started on, and `versions[].pinnedBy` counts them. `cutex component remove claude-runtime`
only deselects it; `cutex component prune claude-runtime` deletes versions no agent uses. The
component's README (`components/claude-runtime/README.md` in the TethysUNE Core repository) documents the
selected `~/.tethys-une/runtime/claude/deployment.json` and the foreground TUI (`cutex human claude attach <id>`).

### 6.2 Optional: long-running jobs (the Job Service, Linux)

Skip this unless you want agents to start long-running commands (builds, tests, training runs)
that keep going after their turn ends and report back when they finish: the desktop's **Jobs**
page. The Job Service is an optional TethysUNE Core component, Linux only, run as the systemd user unit
`cutex-job-service.service`. It needs nothing beyond what sections B / 2 to 6 installed: the Codex
runtime selected in 5.3 / B.3 (its `codex` CLI is the jobs' sandbox launcher).

Install it on a binary install (section B), which downloads the signed archive that belongs to the
installed TethysUNE Core release:

```sh
cutex component install job-service
cutex component status job-service
```

A source install builds it from the checkout instead (`cargo build --release --locked` in
`components/job-service`). That build uses rustup's default toolchain, and section 4 does not set
one, so the command names the toolchain of section 4:

```sh
RUSTUP_TOOLCHAIN=$(sed -n 's/^channel = "\(.*\)"$/\1/p' ~/src/cute-codex/codex-rs/rust-toolchain.toml) \
  cutex component install job-service --from-source ~/src/cutex
cutex component status job-service
```

The desktop's **Jobs** page shows an install card with the same **Install** button when the host
has no Job Service yet.

Check: `cutex component status job-service` says `ready`. Agents created from now on get the job
tools. If it says `needsUser`, the `steps` name what is missing: no Codex runtime is selected for new
agents, or the selected one has no `codex` CLI. Fix that (5.3 / B.3), then install again.

Updates and removal: a backend update (section 9) installs the Job Service version that belongs to
the new TethysUNE Core release; a restart that would interrupt a running job waits until the job has
finished (`restartPending`). `cutex component remove job-service` stops it and keeps the job
records and output (it refuses while jobs run, or while an agent or tool still uses it, unless you add `--force`); `cutex component prune
job-service` deletes versions nothing uses.

NCI remote jobs uses the Linux Job Service. Enable the desktop module if you use Gadi.
See [Optional desktop modules](OPTIONAL-MODULES.md#nci-remote-jobs) for setup.

## 7. Install the desktop

The desktop is a self-updating portable install. Built from source, its layout is:

```text
<desktop base>/
  src/                  git clone of tethys-une (branch release); the updater pulls and builds here
  releases/<hash>/      the release in use and the previous one (the rollback target);
                        macOS names them <hash>.noindex
  old-releases/<hash>/  older releases, moved here after each update; deleted 30 days after the move
  current               link to the release in use (Windows: junction; Linux / macOS: symlink)
  channel               one line: release
```

A release package (B.4) has the same layout without `src/`, with `releases/<version>`.

On macOS the app you open is `~/Applications/Cutex.app`: a copy of `current/Cutex.app` (an APFS
clone, so it takes no extra space) that the install script and the app replace on every update.
Spotlight and the Apps picker list only this one, and a Dock icon kept from it survives updates.

Default bases: Linux and macOS `~/Applications/cutex-desktop`, Windows
`%LOCALAPPDATA%\Programs\cutex-desktop-app`.

### 7.1 Linux and macOS

```sh
DESKTOP_BASE=~/Applications/cutex-desktop
git clone --branch release https://github.com/senxiu-official/tethys-une.git "$DESKTOP_BASE/src"
"$DESKTOP_BASE/src/scripts/install-portable.sh" --base "$DESKTOP_BASE" --channel release
git -C "$DESKTOP_BASE/src" status --porcelain --untracked-files=no
```

The script uses `node` from PATH, or the Node 24 in `CUTEX_DEV_NODE_DIR` if set (section 1), and
the pnpm version the repository pins (through corepack, so do not install another pnpm). Check: the
last command prints nothing. A modified checkout (for example a changed `pnpm-lock.yaml`) makes
every later update refuse to run (section 9).

**Linux, Ubuntu 23.10 and later**: Ubuntu blocks the unprivileged user namespaces that Electron's
sandbox needs (`sysctl kernel.apparmor_restrict_unprivileged_userns` prints `= 1`), and the app then
aborts at start with `The SUID sandbox helper binary was found, but is not configured correctly`.
In that case the install script has written an AppArmor profile for this install to
`$DESKTOP_BASE/apparmor-cutex-desktop` and printed two commands. They need sudo, so ask the person
to run them once, before the first start. Use the exact commands the script printed (the profile name
differs when another install already owns `cutex-desktop`). When the profile was edited by hand or
belongs to another install, the script prints no overwrite command; ask the person to check it
instead. Typically:

```sh
sudo install -m 644 "$DESKTOP_BASE/apparmor-cutex-desktop" /etc/apparmor.d/cutex-desktop
sudo apparmor_parser -r /etc/apparmor.d/cutex-desktop
```

The profile covers both program names (`releases/*/cutex` and `releases/*/tethys-une`) in every
`releases/*` directory, so it stays valid across updates and the 0.3.2 rename. If the app still
does not start, rerun `install-portable.sh`: it prints exactly what is missing. Do not use
`--no-sandbox`. (Making `<release>/chrome-sandbox` root-owned with mode
4755 also works, but only for that one release directory: it is lost on every update, and the
updater's restart then fails.)

Start it detached, in the graphical session (rule 6): Linux
`setsid -f "$DESKTOP_BASE/current/cutex" >/dev/null 2>&1 </dev/null` (the same command starts it
later; for an app-menu entry see the optional launcher step of B.4); macOS
`open ~/Applications/Cutex.app` (the script prints the exact command; keep it in the Dock from the
running icon: Options → Keep in Dock). If `~/Applications/Cutex.app` already belonged to another
install, the script leaves it alone and prints `open "$DESKTOP_BASE/current/Cutex.app"` instead.

### 7.2 Windows

```powershell
$DesktopBase = "$env:LOCALAPPDATA\Programs\cutex-desktop-app"
git clone --branch release https://github.com/senxiu-official/tethys-une.git "$DesktopBase\src"
powershell -ExecutionPolicy Bypass -File "$DesktopBase\src\scripts\install-portable.ps1" -Base $DesktopBase -Channel release
```

The script needs Node 24 on PATH (or `CUTEX_DEV_NODE_DIR` pointing at a Node 24 directory). It
creates the Start-menu shortcut **TethysUNE**; start the app from there.

### 7.3 First start

The app opens on **Get started** (开始使用).

- **Connected**: the first screen asks **How would you like to chat with AI?** (想用什么和 AI 聊？).
  Go on with section 8.
- **"TethysUNE Core is not installed on this computer"** (Get started: **Install the TethysUNE background service
  to get started.**): `~/.tethys-une/config.json` or its `management_api_token` is missing (section 5.1, and on a host
  that is already installed its last paragraph; after B.2a, see the checks there). The desktop never installs TethysUNE Core by itself.
- **"TethysUNE Core is not running"**: the management service does not answer (section 6). The app retries
  every few seconds; there is no need to restart it.
- **"TethysUNE Core refused the access token"**: TethysUNE Core runs but refused the desktop's token, typically right
  after TethysUNE Core was installed or reinstalled; reconnecting reads the new token.

Closing the window hides it to the tray (menu bar on macOS); quit from the tray menu. Change this
under Settings → General → **When closing the window** if you prefer.

### 7.4 macOS: connect to your TethysUNE Core machine

On a Mac the app starts with no host. In Get started choose **Connect a host** → **SSH remote** (or
use the host switcher → **Add SSH host…**) and enter `user@machine` for the Linux or Windows computer
where you installed TethysUNE Core. The app uses your existing SSH keys and `~/.ssh/config`, tunnels the
connection over SSH and pairs with that TethysUNE Core by itself; no port needs to be opened. Only connect to
machines you own.

**A Windows TethysUNE Core machine** needs the OpenSSH server, which Windows ships but does not turn on.
Ask the person before these steps: they need an elevated PowerShell (Run as administrator) on the
Windows machine.

```powershell
Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0
Start-Service sshd
Set-Service -Name sshd -StartupType Automatic
Get-NetFirewallRule -Name *OpenSSH-Server* | Select-Object Name, Enabled   # the installer adds an inbound rule for port 22
```

Then put the Mac's public key (`~/.ssh/id_ed25519.pub`) into the Windows account's
`%USERPROFILE%\.ssh\authorized_keys`. For an account in the Administrators group, OpenSSH reads
`C:\ProgramData\ssh\administrators_authorized_keys` instead; that file must be writable only by
Administrators and SYSTEM:
`icacls C:\ProgramData\ssh\administrators_authorized_keys /inheritance:r /grant "Administrators:F" /grant "SYSTEM:F"`.

The app runs `cutex management client-token issue` over SSH to pair; that needs
`management_api_token` in the host's `~/.tethys-une/config.json` (section 5.1, or the checks after
B.2a). It first runs the command set for the host (`cutex` by default, found on the account's PATH).
If that is not found, it looks in these places in order and pairs with the first program it finds:

- **Linux or macOS host:** what a login shell finds (`command -v cutex` in your login shell, then in
  `bash -l`); `~/Resources/Shortcuts/cutex`; the entries `cutex` and `tethys-une-core` in
  `~/.local/bin` (a link that points nowhere is skipped); then the program in `current` of the
  install base, first `<data>/tethys-une-core/current/`, then `<data>/cutex/current/` (an install
  from before 0.3.0), each time `tethys-une-core` (the program's name from 0.3.2) before `cutex`
  (0.3.1 and before); last `~/.cargo/bin/cutex`. `<data>` is `$XDG_DATA_HOME` when that is an absolute path,
  otherwise `~/.local/share`.
- **Windows host:** `%LOCALAPPDATA%\tethys-une-core\bin\cutex.exe` (0.3.0 and later), then
  `%LOCALAPPDATA%\cutex\bin\cutex.exe` (an install from before 0.3.0). A path with a space in it, for
  example under an account name with a space, is not used. Such an account relies on the first step:
  OpenSSH runs the command in `cmd.exe` with the account's **user** PATH, which B.2 / B.2a / 5.2 extend
  with `<install base>\bin`, so `cutex` is found there before any fallback; restart the service
  (`Restart-Service sshd`, elevated) after changing PATH so new sessions see it.

If none of them has it, the error lists every place that was tried (under the actual data directory
when `XDG_DATA_HOME` is set). Check from the Mac: `ssh user@machine cutex --version` prints the
TethysUNE Core version; if it does not and the app reports nothing found, fix the PATH.

### 7.5 The same identity on another computer

Each desktop makes its own person identity (an Ed25519 key) on first start; hosts use it to
recognise who a paired device belongs to (it grants no access by itself). To be the same person on a
second computer:

1. On the first computer: Settings → You → **Use this identity on other devices** → **Copy identity
   key**. The key (`cutex-id-…`, one line) is now on the clipboard; the app clears it after 60
   seconds if it is still there.
2. Move the string to the other computer yourself (a password manager, or type it). Whoever has it
   is you: never paste it into a chat, an issue or an AI agent, and never send it to anyone.
3. On the second computer: Settings → You → **Use this identity on other devices** → **Paste identity
   key…**, paste, **Continue**, and confirm the replacement. A cut-off or mistyped key is refused.

Older desktops moved the identity as a file (`cutex-identity-<fingerprint>.json`); **Legacy identity
file: Import…** in the same place still reads it. An AI agent following this guide never handles
this key.

## 8. First account and first agent

An **account** (账号; older versions called it a Profile) is how an agent reaches a model: a
subscription sign-in or an API key, with its endpoint and model defaults. Agents cannot run without
one, and a fresh TethysUNE Core has none.

**An AI agent following this guide stops here and asks the person to do this section**: sign-ins and
keys must not pass through the agent.

1. Get started asks **How would you like to chat with AI?** with four choices:
   - **ChatGPT account**: sign in with ChatGPT in the browser window that opens; the page checks the
     result by itself.
   - **Claude account**: uses a Claude subscription. If the sign-in asks for a code, **Need a code?
     Sign in using a terminal** shows a command to run on the computer that runs TethysUNE Core.
   - **API key**: OpenAI, Anthropic or a compatible service. Paste the key (and, for a compatible
     service, its public HTTPS address). When the host supports it, **Verify key** checks the key
     on the spot before it is saved, and shows the provider's balance when it reports one. An older host says **This host can't
     verify keys. You can try the key after saving.** and offers **Save without verification**.
   - **Chinese models**: DeepSeek or Kimi, with an API key. The card lists only the providers the host
     offers.
   The key is saved in TethysUNE Core on the host (`~/.tethys-une/profiles/<id>/auth.json`) and never shown again.
2. If the chosen way needs an agent program the host does not have yet (for example **Codex
   support** or **Claude support**), Get started shows **Needs an install** with an **Install**
   button, when the host supports runtime setup. It installs the version from the signed public
   component list and checks its signature. A program from another company that TethysUNE Core does not
   download is shown as **Needs a program**, with a link to its official instructions. On a
   hand-deployed host, components cannot be installed from here.
3. Choose the folder to work in and the model, write the first message and click **Create and send**.
   On this computer an empty folder means TethysUNE Core creates a temporary folder. This creates the first
   agent; it appears in the sidebar from then on.

On a **fresh desktop install** Get started also asks **Which features do you want on this
computer?**: **Minimal** (core only: chat, projects, archive and storage), **Standard** or
**Custom**. This only decides which desktop modules are on; it changes nothing on the host, and
**Undo selection** reverts it. A desktop **upgraded from an earlier version** keeps its modules and
settings and says **Existing modules and settings were kept. No new installation preset was
applied.** Get started can be reopened any time from Settings → **Help**.

Accounts can also be added later: Settings → **Accounts** → **New account**, pick the **Kind**
(**ChatGPT subscription**, **Claude** or **API key**; for an API key the **Provider** preset, or
**Custom (relay / self-hosted)** with its **Base URL**), **Create**. The account opens so you can sign
in or paste the key there. The programs behind the accounts (Codex, Claude Code, Kimi and others) are
installed, checked and upgraded under Settings → **Agent programs** (智能体程序; older versions
called this page Runtimes).

**Know the defaults before you start**: on a fresh install a new agent runs in **Auto** mode: it
may write inside its working directory and use the network, and asks you before anything beyond that
(sandbox workspace-write, approval on request). A data directory that already existed before this TethysUNE Core (`~/.tethys-une`, or `~/.cutex` from an older install)
keeps the older default, **full access without asking** (it can read, write and run anything your
user can); so does a TethysUNE Core older than this behaviour. Change the default under Settings → **New
agent defaults** (新建默认), or one agent's mode from the menu under its message box.

If the check in 5.3 said `"existing"` on a home you set up new with this guide (an earlier version
of this guide caused that), TethysUNE Core wrote `sandbox: danger-full-access`, `approval: never` and
`network_access: false` into `config.json` → `new_thread_defaults.agent`. Picking **Auto** under
Settings → New agent defaults fixes it. To restore the built-in defaults instead, remove exactly the
keys TethysUNE Core wrote (they are listed under `written` in the migration record; TethysUNE Core never writes them
again). Ask the person first, then, with the services stopped (Linux:
`systemctl --user stop tethys-une-management-api.service tethys-une-agent-bus.service`; Windows:
`schtasks /End /TN "\TethysUNE\tethys-une-supervisor"`), run this with `python3` (Windows: `py`):

```python
import json, os
home = os.path.join(os.path.expanduser("~"), ".tethys-une")
record = json.load(open(os.path.join(home, "archive", "fresh-agent-permissions", "migration.json")))
path = os.path.join(home, "config.json")
config = json.load(open(path, encoding="utf-8"))
agent = (config.get("new_thread_defaults") or {}).get("agent") or {}
removed = [k for k, v in record.get("written", {}).items() if k in agent and agent[k] == v]
for k in removed:
    del agent[k]
with open(path, "w", encoding="utf-8") as f:
    json.dump(config, f, indent=2)
print("removed:", removed)
```

Then start the services again (section 6). Agents created before keep their mode; change it from
the menu under each one's message box.

## 9. Updating

### The desktop

A desktop installed from a release package (section B) has no `src/` checkout: it updates from the
GitHub Releases (the **Update** button, **B.5**), which offers only the latest regular release. A
package outside the `releases/<version>` + `current` layout of B.4 cannot replace itself; Settings →
Desktop updates & diagnostics then says **Installed from a release package. To update, download the
new package from the Releases page and replace this one** and links to the Releases page: download,
verify and switch by hand as at the end of B.5, or reinstall it as in B.4 to get in-app updates. The
rest of this part is about a desktop built from source (section 7).

Settings → Updates → **Desktop updates & diagnostics** shows the version, the update channel
(**Release**) and the update state. When the `release` branch moves, an **Update** button appears
next to Settings: it pulls `<desktop base>/src`, builds a new release, switches `current` and
restarts. If the new version does not come up, it switches back by itself. It fetches from the
`origin` remote of `<desktop base>/src` (GitHub, for a clone made in section 7) and builds with the
Node 24 the install was built with, so it needs git and network access to that remote. Behind a
proxy, git (for an `https://` remote) and the build's downloads use the computer's proxy settings
unless git's `http.proxy` or `HTTPS_PROXY` already name one; `ssh` remotes are left to ssh. It
refuses to run while `src` has local changes (see the check in 7.1).

By hand (the same thing):

```sh
git -C "$DESKTOP_BASE/src" pull --ff-only origin release
"$DESKTOP_BASE/src/scripts/install-portable.sh" --base "$DESKTOP_BASE"
```

```powershell
git -C "$DesktopBase\src" pull --ff-only origin release
powershell -ExecutionPolicy Bypass -File "$DesktopBase\src\scripts\install-portable.ps1" -Base $DesktopBase
```

**Old releases.** Each release takes a few hundred MB. After an update has started fine (and at
every start of the app, and at the end of the install script), every release except the one in use
and the previous one is moved from `releases/` to `<desktop base>/old-releases/`. Nothing in
`releases/` is deleted. Releases in `old-releases/` are deleted automatically 30 days after the move.
Settings → Desktop updates & diagnostics → **Old versions** shows how many there are and their size;
**Delete old versions** (then **Confirm delete**) deletes them now. By hand, with the app running or
not:

```sh
rm -rf "$DESKTOP_BASE/old-releases"
```

```powershell
Remove-Item -LiteralPath "$DesktopBase\old-releases" -Recurse -Force
```

Never delete inside `releases/` by hand while the app runs. On Windows a release with a file still
in use cannot be moved; it stays in `releases/` and is moved at a later start.

### TethysUNE Core and cute-codex

Settings → Updates → **Host backend updates** updates a managed install (every install made with
`cutex service install` or the bootstrap installer) from the signed releases of
`senxiu-official/tethys-une-core`, host by host (B.5 describes the three cases). After a binary install that is
the way to update; it also brings the Codex runtime and installed optional components (6.1, 6.2) to
the versions the new release names. If it can't be used or fails on an older managed install, and
the new release provides the signed bootstrap installer, it can upgrade TethysUNE Core on that host (B.2a).
That path is the same full upgrade (the Codex runtime for new sessions and the installed optional
components move too), except that existing agents stay on their current runtime. The installer
refuses a one-way update, so it cannot take a 0.2.x install to 0.3.1 (one-way): use the page, which
asks you to type the release name, or `cutex upgrade apply --confirm-one-way 0.3.1` on the host. A
hand-deployed host keeps its own upgrade path.

A TethysUNE Core built from source can use the same page; or update from source:

1. Wait until no agent is working (a restart never loses agents, but do not cut a running turn).
2. Update both checkouts to the versions section 2 names, rebuild TethysUNE Core (section 4) and, if cute-codex
   changed, the native files (section 3).
3. Run `cutex service install --channel release --no-start` **from the new build**
   (`~/src/cutex/target/release/cutex`): it adds `releases/dev-<new commit>` and points the services
   at it.
4. If cute-codex changed: copy the new files into `natives/<new version>` (5.3).
5. Rerun the variable lines of 5.3 (they pick the new `RELEASE_DIR` and, if cute-codex changed,
   the new `N`), write a new manifest and run `cutex human install-runtime` on it (5.3). This selects
   the new runtime for **new** agents; existing agents keep the files they were started with, so keep
   old `releases/` and `natives/` directories.
6. Restart the services. Linux:
   `systemctl --user restart tethys-une-agent-bus.service tethys-une-management-api.service`.
   Windows: sign out and back in (the logon task starts the new build), or end and rerun the task:
   `schtasks /End /TN "\TethysUNE\tethys-une-supervisor"` then `schtasks /Run /TN "\TethysUNE\tethys-une-supervisor"`.
7. Check with `cutex --version` and section 6.
8. Optional components installed from source (6.1, 6.2): run their
   `cutex component install <name> --from-source ~/src/cutex` again to pick up a newer version.

## 10. Unsigned app warnings

For the downloaded release packages and the bootstrap installer see **B.6**. The packages you build
yourself are not signed by a publisher either.

- **Windows SmartScreen** normally stays quiet for a program you built yourself (it has no
  "downloaded from the internet" mark). If you copy a package to another computer and SmartScreen
  says "Windows protected your PC", click **More info → Run anyway**, or unblock the folder:
  `Get-ChildItem -Recurse <folder> | Unblock-File`.
- **macOS Gatekeeper**: packages are ad-hoc signed and not notarized. A package built on your own
  Mac carries no quarantine attribute and normally opens directly. If macOS blocks it, open System
  Settings → Privacy & Security and click **Open Anyway**.
- **macOS keychain prompt** "Cutex wants to use … Cutex Safe Storage": the app keeps host tokens
  encrypted in your keychain. Click **Always Allow**. Ad-hoc signed packages count as a new program
  after every update, so it asks again. To stop that for a desktop built from source, create a
  self-signed code-signing certificate in Keychain Access (Certificate Assistant → Create a
  Certificate…, type **Code Signing**, for example named `TethysUNE Local Signing`) and reinstall once
  with
  `CUTEX_DESKTOP_CODESIGN_IDENTITY="TethysUNE Local Signing" "$DESKTOP_BASE/src/scripts/install-portable.sh" --base "$DESKTOP_BASE"`;
  later updates reuse that identity.

## 11. Troubleshooting

| Symptom | Cause and fix |
|---|---|
| Desktop: "TethysUNE Core is not installed on this computer" / Get started: "Install the TethysUNE Core background service to get started." | No `~/.tethys-une/config.json`, or it has no `management_api_token`, or it is not valid JSON. Before the install: 5.1. On an installed host: the last paragraph of 5.1 (after B.2a: the token check there). |
| Desktop: "TethysUNE Core is not running" | Linux: `systemctl --user status tethys-une-management-api.service`, logs `journalctl --user -u tethys-une-management-api.service -n 100` (add `--since "1 hour ago"` to hide an older install's history under the same unit name). Windows: `cutex service status`, logs `%USERPROFILE%\.tethys-une\runtime\services\management.log` and `agent-bus.log`. |
| Desktop: "TethysUNE Core refused the access token" | TethysUNE Core was installed or reinstalled and has a new token. Reconnect; if it persists, check that only one TethysUNE Core runs on this home. |
| `address already in use` on 24270 / 24260 | Another TethysUNE Core (or something else) uses the port. Stop it; do not run two TethysUNE Core daemons on one home. |
| Creating an agent fails with `No local runtime installed` or `Windows requires a local v4 runtime deployment` | No Codex runtime is selected: B.3 / section 5.3 was skipped or failed, or Codex support was not installed from Get started. |
| `stock reference changed`, or an agent no longer starts after a rebuild | A pinned file was overwritten. Never rebuild into `natives/<version>` or `releases/<label>`; write a new manifest and run `install-runtime` again (5.3). |
| `stock companion must be beside executable` | `codex-code-mode-host` is not in the same directory as `codex-app-server`. |
| Linux: a Codex agent's sandbox refuses to start | bubblewrap is missing, the kernel is older than 5.3, or the host's policy (for example AppArmor's user-namespace restriction) blocks the sandbox. See section 1 and the known issues (B.7). |
| `cutex service install`: `existing instance needs identity recovery` | The data directory is not the untouched one of section 5.1 (it has more files or keys, or data from an earlier TethysUNE Core), or the install base already exists. Nothing was copied. Report it with `ls -A ~/.tethys-une` (names only, never the file contents) and `ls -d "<install base>"` (whether it exists); do not delete or edit anything to get past it (rule 4). |
| `cutex service install`: `another instance path exists` | Next to the data directory there is another one (`~/.cutex`, `~/.tethys-une`, `~/.codez-cli` or `~/.codex-codez`). Nothing was copied. Stop and ask the person (rule 4). |
| `cutex service install`: `identity file too large` | `codex-home/config.toml` is not empty. Before the install it must stay empty (section 5.1); empty it only if you wrote that text yourself, otherwise report it. |
| `cutex service install`: `this CUTEX_HOME is not an initialized cutex instance; …` | `TETHYS_UNE_HOME` or `CUTEX_HOME` is set. Unset it and use the default data directory (section 5.1). |
| `cutex service install` failed after it started copying or registering | The instance is already registered. Run the same command again; it continues. Do not delete `instance-id` or other files. |
| B.1: `STOP: … does not match the signed manifest` | A damaged or wrong download. Delete that file and download again; never use it. |
| Bootstrap: `引导程序签名无效，请从官方发布页重新下载` | The installer's signature does not match the release. Download it again from the release page and verify its `.minisig`. |
| Bootstrap: `数据目录 … 已有数据。已停止新装，…` | The host already has backend data (`~/.tethys-une`, `~/.cutex`, the directory `TETHYS_UNE_HOME` / `CUTEX_HOME` names, or a legacy `~/.codez-cli` / `~/.codex-codez`). Nothing was started or migrated. A hand-deployed host keeps its own upgrade path; otherwise back up that data yourself and ask the person before choosing an empty data directory (rule 4). |
| Bootstrap: `数据目录 … 有上次新装失败的残留。请保留现场并核对原运行码。` | An earlier fresh install with this installer failed and left its files in place. Report the output and the run ID; do not delete anything. |
| Bootstrap: `已有安装或数据目录，请先核对原实例` | An install base or data directory already exists but is not one this installer can take over. Report it; do not delete it. |
| Bootstrap: `systemd unit already registered: …` (Linux) | A service of another installation (new or old name, section 5.2) already exists for this user. Stop and ask the person. |
| Bootstrap: `安装失败，现场保留在原址。请核对安装记录后修复。` | A fresh install failed after it started. The install base and the data directory were left where they are, with a marker; nothing was deleted or moved. Report the output and the run ID before retrying. |
| Bootstrap: `目标包含不可回退的迁移，未执行升级`, `请先升级到最低兼容版本 …`, `升级预检失败，原服务未停止。…` | The upgrade was refused before anything changed (one-way migration, a too-old installed release, or a failed preflight). Use Settings → Updates → Host backend updates or the CLI of B.5, which can confirm a reviewed one-way migration. |
| Bootstrap: `上次升级需要恢复，请先核对运行码 …` or `升级未完成，状态 …，运行码 …` | An earlier upgrade needs attention. Report the run ID; retry later with the same installer. |
| The model answers 401 / `invalid api key` | Re-enter the key in the account (Settings → Accounts). A key change applies to agents started afterwards. |
| `rate_limit` / quota errors | The provider's limit. Settings → Accounts → the account → **Quota readers** shows what the provider reports. |
| Linux: the window vanished after closing it | Close-to-tray without a visible tray (GNOME needs the AppIndicator extension). Start the app again to show the window; set Settings → General → When closing the window → **Quit**. |
| Linux (Ubuntu 23.10+): the app does not start, mentioning the sandbox / `chrome-sandbox` | The AppArmor step of B.4 / section 7.1 was skipped, or its profile is not loaded. Run the script in B.4 and pass on what it prints: the `sudo` commands, or what to check when the profile was edited by hand or belongs to another install. |
| Something that looks like a bug but may be known (no phone pairing or push, no Jobs on Windows / macOS, no local backend on macOS) | See the known issues (B.7). |
| `nvm install 24` leaves `node --version` at an older version | `~/.npmrc` sets `prefix`; see the Node 24 item in section 1. |
| `git pull`: "divergent branches" / "unrelated histories", or `git fetch --tags`: "would clobber existing tag" | The published `release` branch was replaced instead of moved forward. Keep your old state under another name and follow the new one: `git branch -m release old-release`, `git fetch --force --tags origin`, `git switch -c release --track origin/release`. For the desktop `src`, then rerun the install script (9). |
| Desktop updates & diagnostics: "Installed from a release package. To update, download the new package …" | A release package that is not in the `releases/<version>` + `current` layout of B.4 (e.g. unpacked somewhere else, or `Cutex.app` dragged to `/Applications`), so it cannot replace itself. Reinstall it as in B.4 to get in-app updates, or update by hand (B.5). |
| Desktop updates & diagnostics: "This installation is not in the <folder>/releases/<version> layout and does not support automatic updates." | The app was not started from `<desktop base>/current`. Start it from `current`, or reinstall with B.4 / section 7. |
| Desktop updates & diagnostics: "The update source has no branch for this channel yet" | The `release` branch is not published on the repository `src` was cloned from. Wait for it, or check `git -C <desktop base>/src remote -v`. |
| A published desktop release is not offered in the app | The in-app updater offers only GitHub's latest regular release; drafts and pre-releases are skipped. Install it by hand (B.5). |
| Host backend updates: "This host can't be updated from here" | A hand-deployed TethysUNE Core (not installed with `cutex service install`). Keep upgrading it the way it was installed, or make it a managed install with the commands the page shows (`--dry-run` first). |
| Host backend updates: "This version of TethysUNE Core build has no release signing key built in, …" (`no_trusted_keys`) | A TethysUNE Core built without the release keys (a fork). Update it from source once (section 9). |
| Disk full of `<desktop base>/releases/*` (tens of GB) | An install from before old releases were tidied up. Update once (or rerun the install script): everything but the release in use and the previous one moves to `old-releases/`; then delete it (section 9, **Old releases**). |
| macOS: Spotlight / the Apps picker lists several **Cutex** | Releases from before `~/Applications/Cutex.app` existed. Update once; open `~/Applications/Cutex.app` from then on and delete `old-releases/` (section 9). Remove a Dock icon of an old release (Options → Remove from Dock) and keep the running one instead. |
| macOS: `~/Applications/Cutex.app` is missing after an update | It is never created over a `Cutex.app` from another install. Check `update.log` (lines starting with `launcher`), move the other app away, and restart the desktop. |
| Something else in the desktop | Settings → Desktop updates & diagnostics → **Open log folder**: `logs/errors.jsonl` and `update.log` (Linux `~/.config/Cutex`, Windows `%APPDATA%\Cutex`, macOS `~/Library/Application Support/Cutex`). |

When you report a problem, include the desktop version (Settings → Desktop updates & diagnostics),
the TethysUNE Core version (`cutex --version`), your OS, the steps and the relevant log lines. Never include
API keys, tokens, `config.json` or `auth.json`, and remove paths or names you do not want to share.

## 12. Uninstall

**From the desktop (Windows, Linux).** Settings → About → **Uninstall TethysUNE…** (on Windows also the
**TethysUNE** entry under Installed apps). Choose **The desktop and TethysUNE Core on this computer**
or **The desktop only** (the backend and its data stay, and agents keep running). Before anything
happens the app lists the services that stop, the files that are deleted with their size, and what is
kept. Personal data is kept unless ticked: **Delete desktop settings** and **Delete backend data**
(conversations, agents, accounts and their sign-ins, project memory, scheduled tasks and the TethysUNE Core
configuration) are separate choices, and deleting is permanent. Project folders and TethysUNE Core on other
computers are never touched. The app then quits and a separate cleaner finishes; it writes a receipt,
and only a receipt marked completed means everything was removed (a failed one says how to retry).

What it leaves for you: a `src/` checkout in the desktop base, the download folder of section B
(`~/release-download`, Windows `%USERPROFILE%\release-download`), the `<install base>\bin` entry you added
to the Windows user PATH (remove it under "Edit environment variables for your account"), and the
Linux AppArmor profile (section 7.1), if installed:
`sudo apparmor_parser -R /etc/apparmor.d/cutex-desktop && sudo rm /etc/apparmor.d/cutex-desktop`.
On Linux it removes the `cutex`, `tethys-une-core` and `tethys1` entries in `~/.local/bin` only if they point at this backend.

**On the host, from the command line.** `cutex uninstall` (or `cutex uninstall --dry-run`) previews;
`cutex uninstall --apply` stops the verified services and removes the managed install; only with
`--remove-data` does it also delete the data directory (`~/.tethys-une`, or `~/.cutex` for an install from before 0.3.0). `cutex service uninstall` still only removes the
services (never data) and renames the install record; after it, remove the rest by hand (below).

**macOS** cannot uninstall from the desktop yet (the row's ⓘ lists the steps): quit TethysUNE, including
its menu bar icon; delete `~/Applications/cutex-desktop` (the portable install); move
`~/Applications/Cutex.app` to the Bin and remove its Dock icon. Delete
`~/Library/Application Support/Cutex` only if you want the desktop settings gone.

**By hand** (any platform):

- Desktop: quit it from the tray, then delete `<desktop base>` (with `releases/` and
  `old-releases/`) and, if wanted, its data folder (`~/.config/Cutex`, `%APPDATA%\Cutex`,
  `~/Library/Application Support/Cutex`). Windows: also delete the Start-menu shortcut **TethysUNE** and
  unpin it from the taskbar.
- Only the old releases: `old-releases/` can be deleted at any time (section 9).
- TethysUNE Core: `cutex service uninstall` removes the services (never data). On Windows it leaves
  the empty Task Scheduler folder `\TethysUNE`; that is normal and you can delete it in Task Scheduler.
  Then delete the install base
  (`~/.local/share/tethys-une-core` or `%LOCALAPPDATA%\tethys-une-core`) and `~/.local/bin/cutex` (and `tethys-une-core` / `tethys1` there if they point at this install).
- Optional components (6.1, 6.2): their versions live under `<install base>/components/<name>` and go
  with the install base. Job Service: `cutex component remove job-service` before
  `cutex service uninstall` stops its unit; its job records are under `~/.tethys-une/runtime/job-service`.
- `~/.tethys-une` holds every agent, conversation, account and credential. Delete it only if you want all
  of that gone, and then also the `~/.cutex` link to it. `~/.cutex` is the same data, not an old
  copy: never delete it on its own. Delete only the link itself (Linux: `[ -L ~/.cutex ] && rm ~/.cutex`,
  without `-r` or a trailing slash; Windows:
  `$l = Get-Item -Force "$env:USERPROFILE\.cutex"; if ($l.LinkType -eq 'Junction') { $l.Delete() }`,
  never `Remove-Item -Recurse`, which can delete what the junction points to).

Download leftovers of a binary install (section B): `~/release-download` (Windows
`%USERPROFILE%\release-download`) can go once B.4 is done; everything in it was unpacked or copied into
the install bases. Keep only `release-install.env` (`.ps1`) if you want its paths for later.

Build leftovers (Linux paths; Windows uses the same names under `%USERPROFILE%`). After section 5.3
the binaries are copied, so these can go right after the install, but keeping the sources makes
the next update (section 9) shorter:

- `~/src/build` (the cute-codex export: its `codex-rs/target` is about 11 GB, plus the V8
  downloads), `~/src/cutex/target` (about 1 GB), `~/src/write-manifest.py`, and the clones in `~/src`.
- `<install base>/natives/<version>`: old versions only once no agent uses them; they go with the
  install base on uninstall.
- Toolchains, if nothing else uses them: Rust `rustup self uninstall` (removes `~/.rustup` and
  `~/.cargo`, about 5 GB, and the line rustup added to `~/.profile` / `~/.bashrc`); nvm: delete `~/.nvm`
  and the `NVM_DIR` lines it added to `~/.bashrc`.
- Caches: `~/.cache/electron` and `~/.cache/node/corepack` (Windows `%LOCALAPPDATA%\electron\Cache`
  and `%LOCALAPPDATA%\node\corepack`).

## 13. Optional: this manual for your own coding agent

The desktop repository contains a short usage manual written for AI agents: the skill
`skills/cutex-docs` (a `SKILL.md` plus `references/` on concepts, install and upgrade, and known
issues; in Chinese, and the agent answers in the person's language). Every desktop package carries a
copy (`<desktop base>/current/skills/cutex-docs`; 0.3.1 packages also carry it as
`skills/tethysune-docs`, either copy works), and a desktop built from source has it in
`<desktop base>/src/skills/cutex-docs`. With it, the person can ask their own coding agent "how do I …
in TethysUNE?" or "what does this error mean?". It is optional and changes nothing in TethysUNE Core or the
desktop.

If the person wants it, copy the whole folder into their agent's personal skills directory:

| Agent | Directory |
|---|---|
| Claude Code | `~/.claude/skills/cutex-docs` |
| Codex CLI (and cute-codex) | `~/.agents/skills/cutex-docs` (older Codex versions read `~/.codex/skills`) |
| Any other agent | that agent's skills directory; check its documentation |

This release rewrote the manual and removed several old files, so replace an earlier copy instead of
copying over it.

Linux / macOS (`DESKTOP_BASE` as in B.4 or section 7; after a binary install, first load the
settings file: `. ~/release-download/release-install.env`):

```sh
mkdir -p ~/.claude/skills
SKILL="$DESKTOP_BASE/current/skills/cutex-docs"
[ -d "$SKILL" ] || SKILL="$DESKTOP_BASE/src/skills/cutex-docs"
rm -rf ~/.claude/skills/cutex-docs && cp -R "$SKILL" ~/.claude/skills/
```

Windows:

```powershell
# after a binary install: Invoke-Expression (Get-Content -Raw "$env:USERPROFILE\release-download\release-install.env.ps1")
# after a source install: $DesktopBase = "$env:LOCALAPPDATA\Programs\cutex-desktop-app"
New-Item -ItemType Directory -Force "$env:USERPROFILE\.claude\skills" | Out-Null
$Skill = "$DesktopBase\current\skills\cutex-docs"
if (-not (Test-Path $Skill)) { $Skill = "$DesktopBase\src\skills\cutex-docs" }
if (Test-Path "$env:USERPROFILE\.claude\skills\cutex-docs") { Remove-Item -Recurse -Force "$env:USERPROFILE\.claude\skills\cutex-docs" }
Copy-Item -Recurse $Skill "$env:USERPROFILE\.claude\skills\"
```

(Use the Codex directory from the table instead if that is the person's agent.) The copy does not
update itself: after a desktop update, replace the folder again to refresh it. Note that cute-codex
also reads `~/.agents/skills`, so TethysUNE Core agents on that machine may see the skill too; that is harmless.

## Optional desktop modules

What the desktop shows is made of modules. On a fresh install, Get started asks **Which features do
you want on this computer?** (**Minimal**, **Standard** or **Custom**; section 8); an upgraded
desktop keeps the modules it had. Either way, **Settings → Modules** turns individual modules on or
off later. Modules marked **Optional** start off on new installations; a module marked
**Optional · not downloaded** offers **Download**: choose it first, then turn the module on. Some
modules also need something on the host (for example NCI remote jobs need a Linux host with the Job
Service).

See [Optional desktop modules](OPTIONAL-MODULES.md) for setup and host requirements.
