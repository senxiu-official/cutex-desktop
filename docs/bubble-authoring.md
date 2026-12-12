# Make a chat bubble pack

[简体中文](bubble-authoring.zh-CN.md)

A `.cutexbubble` file is a ZIP with a manifest and your artwork. Cutex reads the pack from the chosen host. The Chat bubbles module ships without bundled packs.

## Start with an original example

From the repository root, run this with Python 3. The script draws a blue rounded rectangle on a transparent background and writes a new archive. It uses the Python standard library.

```sh
python docs/design/bubble-format/make-example.py example-blue.cutexbubble
```

On Windows, use `py -3` in place of `python` if you use the Python launcher.

```text
bubble.json
body.png
```

`body.png` has a source size of 64 × 40 pixels, with `density: 2` for a minimum size of 32 × 20 CSS pixels. The archive uses 12 source pixels per side for the nine-slice cuts, which draws each border at 6 CSS pixels. Open the archive and edit `bubble.json` or replace `body.png` to start your own design. Use your own ID before sharing it.

## Write the manifest

| Field | Use |
| --- | --- |
| `format`, `formatVersion` | Set to `"cutex-bubble"` and `1`. |
| `id`, `name`, `version` | Use a lowercase ID of up to 64 characters beginning with a letter or digit, then letters, digits, dots or hyphens. The name is a string or locale map. Use a semantic version such as `1.0.0`. |
| `density`, `side`, `mirror` | Density is 1–4 source pixels per CSS pixel. Draw the art for `right` or `left` and set `mirror: "none"` if the art contains text. Defaults are `right` and `flip`. |
| `light`, `dark` | Provide a light variant with `body`, `padding` and `text.color`. A dark variant can replace fields from the light variant. |
| `preview`, `author`, `source`, `private` | Optional preview image and descriptive metadata. `private` has no effect on access to the host library. |

`body.image` points to a relative image path. Use `body.nine` to place the four cuts around corners that should keep their shape. The image dimensions and cuts must be multiples of `density`. Opposite cuts must leave at least one source pixel between them.

Use `padding` for the distance from the artwork to the text, `safe` for optional extra space around a decoration, and `outset` to extend the art beyond the message box. Each uses CSS pixels. The host decides whether to apply `safe` and may reduce `outset` on narrow screens. Set `surface` to the centre colour for contrast checking. Preview short and long messages in both light and dark mode.

## Add an optional animation

Save still frame images such as `frames/0001.png` and `frames/0002.png`. Every frame must match the body dimensions and use the same file extension. Add an `anim` object to the variant, for example

```json
{
  "frames": { "dir": "frames", "count": 2 },
  "frameMs": 160,
  "loops": 0,
  "cover": 1,
  "layer": "under"
}
```

`frameMs` is 40–1000. `loops: 0` repeats continuously. `cover` is the frame shown when playback is off and starts at 1. Use `under` between the body and text, or `over` to place the frames above the text.

## Validate and import

- Use still PNG or WebP and match the filename extension to the encoded format. An archive can hold 300 files and up to 4 MiB. Each image can be up to 512 KiB and 1024 pixels per side. The preview can be up to 256 pixels per side. A variant can have up to 120 frames.
- Keep paths relative, place `bubble.json` at the archive root and omit external URLs, links and encrypted entries. Use a standard ZIP and name it `.cutexbubble`. [Format and error codes](design/bubble-format.md)
- In a repository checkout with dependencies installed, use the same validation code as Desktop before accessing a host. Set `CUTEX_BUBBLE_CHECK_FILE` to an absolute path and run the local pack check.

```sh
CUTEX_BUBBLE_CHECK_FILE="$PWD/example-blue.cutexbubble" pnpm --filter @cutex-desktop/cutex-client exec vitest run test/bubble.test.ts -t "validates a local bubble pack"
```

In PowerShell, set `$env:CUTEX_BUBBLE_CHECK_FILE = (Resolve-Path ./example-blue.cutexbubble).Path` before running the same `pnpm` command.

In Desktop, choose the target host in Settings and enable **Chat bubbles** in **Modules** if needed. Open **Appearance → My chat bubble → Manage bubble library → Import from file…** and choose the archive. Desktop validates the pack before upload, and the host validates it again. Assign the imported pack separately from **My chat bubble** or a personal assistant's **Chat bubble** settings. Each host has its own library.
