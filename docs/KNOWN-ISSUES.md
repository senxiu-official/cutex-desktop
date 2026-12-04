# Known issues

Applies to **Cutex Desktop 0.2.11** with **cutex 0.2.7** and **Native 0.172.0-r74**.
Update the desktop and each host separately. The [backend upgrade guide](https://github.com/senxiu-official/cutex/blob/release/docs/backend-upgrade.md)
covers the one-way 0.2.6 to 0.2.7 migration and backups.

These entries appear in **Settings → About → Known issues**. See
[NCI remote jobs](install/OPTIONAL-MODULES.md#nci-remote-jobs) for setup.

## Phone pairing and push notifications unavailable

A public mobile app is not available. Phone pairing and mobile push notifications are unavailable.

- Workaround: None available.
- Fix schedule: not scheduled.

## Job Service and NCI remote jobs require Linux

The Job Service component (needed by the Jobs page and NCI remote jobs) runs only on Linux cutex hosts.

- Workaround: Run these from a Linux host.
- Fix schedule: not scheduled.

## macOS requires a remote cutex host

Cutex Desktop is available on macOS for Apple silicon and Intel. The local macOS backend and Native runtime will be available after the fix.

- Use Cutex Desktop to connect to a compatible Windows or Linux host running cutex.
- Fix schedule: not scheduled.

## Linux Native sandbox requires system bubblewrap

The Linux Native 0.172.0-r74 package requires system bubblewrap (bwrap), pidfd_open (Linux 5.3 or newer), and a host policy that permits sandbox startup. AppArmor rules that block user namespaces can prevent transparent TCP proxy mode from starting.

- Workaround: Use a Linux host that meets these requirements.
- Fix schedule: not scheduled.
