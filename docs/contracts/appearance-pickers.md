# Appearance picker capabilities

The desktop shares a 31-color palette and supports custom colors where the destination accepts `#rrggbb`. The desktop sends lowercase hex. Settings that accept only named values continue to show their supported choices.

| Capability | Compatible host | Earlier host |
|---|---|---|
| `project-color-hex` | Project colors support the shared palette and custom hex. | The project picker offers the six compatible named colors. |
| `agent-badge-tint-hex` | Agent badge tint accepts custom hex. | The picker offers the named badge colors. |
| `project-icon` | Project icons use the catalog accepted by the host. | The desktop uses local presentation state. |
| `human-agent-avatar-mode` | Agent creation can set `avatarMode: "inherit"`. | Agent creation uses the existing avatar settings. |
| `browser-identity-look-v1` | Browser identity icons and full colors synchronize. | The desktop keeps unsupported presentation details locally. |
