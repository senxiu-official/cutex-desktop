# Appearance picker capabilities

The desktop shares a 31-color palette and supports custom colors where the destination accepts `#rrggbb`. The desktop sends lowercase hex. Settings that accept only named values continue to show their supported choices.

| Capability | Compatible host | Earlier host |
|---|---|---|
| `project-color-hex` | Project colors support the shared palette and custom hex. | The project picker offers the six compatible named colors. |
| `agent-badge-tint-hex` | Agent badge tint accepts custom hex. | The picker offers the named badge colors. |
| `project-icon` | Project icons use the catalog accepted by the host. | The desktop uses local presentation state. |
| `human-agent-avatar-mode` | Agent creation can set `avatarMode: "inherit"`. | Agent creation uses the existing avatar settings. |
| `browser-identity-look-v1` | Browser identity icons and full colors synchronize. | The desktop keeps unsupported presentation details locally. |

Shelf page icons and colors need no host capability; they are stored in the local Shelf layout. The page icon picker uses the same grouped, searchable icon set as project icons, plus Auto, which follows what the page shows. Icons from earlier releases that are not in the grouped set remain available. Page colors use the shared palette, custom colors, or no tint. A color tints only the page's icons on the Rail (each pane icon of a multi-pane page) and is adjusted to keep at least 4.5:1 contrast against the Rail in light and dark themes.
