# TethysUNE known issues

Applies to **TethysUNE 0.3.1** and the TethysUNE Core backend and Native runtime released with it.
Update the desktop and each host separately. The [backend upgrade guide](https://github.com/senxiu-official/tethys-une-core/blob/release/docs/backend-upgrade.md)
covers backend upgrades and backups.

These entries appear in **Settings → About → Known issues**.
They cover problems in released features; platform support is described in the README.

## Fedora: masking the user-service timeout drop-in blocks service mode

Fedora ships `/usr/lib/systemd/user/service.d/10-timeout-abort.conf` for every user service. TethysUNE Core 0.3.1 accepts that file, but if it is masked with a symbolic link to `/dev/null` in `/etc/systemd/user/service.d/`, service install and start are refused, and the error names that path.

- Workaround: Remove the mask (the symbolic link), then retry as described in the next entry.
- Fix schedule: planned for TethysUNE Core 0.3.2.

## A plain re-install after a refused service install leaves the services disabled

When `service install` is refused (for example by a drop-in it names), the unit files and the install record are already written. Running `service install` again reports success but does not enable or start the services.

- Workaround: Fix the reported cause, then run `cutex service uninstall` followed by `cutex service install`.
- Fix schedule: planned for TethysUNE Core 0.3.2.

## Service mode inside containers or rootless namespaces

Service mode checks that systemd drop-ins are owned by root. Inside a container or a rootless user namespace, ownership is not what it is on the host, so service mode may be refused there.

- Workaround: Install and manage service mode on the host itself.
- Fix schedule: not scheduled.

## Codex sandbox on Linux needs bubblewrap installed

Native 0.177.3-r86 for Linux does not include bubblewrap, so Codex agents on a Linux host use the system bwrap. If bwrap is not installed, or the host policy (for example AppArmor) does not let it create user namespaces, commands that run in the sandbox cannot start. Transparent TCP proxy mode also needs network namespaces, IPv6, read/write access to /dev/net/tun, and Linux 5.3 or newer (pidfd_open).

- Workaround: Install bubblewrap (for example `sudo apt install bubblewrap`) and make sure the host lets it create user namespaces. Explicit proxy mode working on a host does not mean transparent TCP mode will.
- Fix schedule: not scheduled.

## Telemetry of third-party runtimes could not be verified

TethysUNE cannot verify the telemetry behaviour of third-party runtimes such as Claude Code, Kimi Code and Google Antigravity, so it does not report their telemetry as off.

- Workaround: Review each vendor's documentation for its telemetry settings.
- Fix schedule: not scheduled.

## Some remote Claude Code features are affected in managed processes

Claude Code processes started by TethysUNE turn off telemetry, error reporting and non-essential background requests. Features that depend on remote feature flags are affected, including remote control, channels, file transfer in some connectors, and automatic skill and plugin sync. MCP tasks are unavailable in non-interactive sessions and subagents, and the advisor tool depends on the provider and version. A fast mode you have chosen is kept unless your organization disables it. Your global Claude settings are not changed.

- Workaround: Run Claude Code on its own, outside TethysUNE, when you need these features.
- Fix schedule: not scheduled.
