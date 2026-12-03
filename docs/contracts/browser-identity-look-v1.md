# Browser identity appearance synchronization

The `browser-identity-look-v1` capability makes browser identity colors and icons available on other desktop clients connected to the same host. Image uploads stay local.

- With the capability, the host accepts supported named colors and lowercase hex matching `^#[0-9a-f]{6}$`.
- Create and update accept `look` as `{kind: "initial"}` or `{kind: "icon", icon: string}`. Omitting `look` from an update leaves it alone. Icon identifiers match `^[a-z0-9-]{1,32}$`. Clients display the identity initial for an unknown icon.
- Color and look synchronize independently. Older hosts receive a compatible named color and omit `look`. A desktop preserves unsupported local appearance options.
