# Visual language

Application surfaces use neutral colors and shared typography, spacing, corner-radius and elevation tokens; color is reserved mainly for avatars and status. Menus, popovers and other floating surfaces share one opaque panel style rather than acrylic, and the application draws its own tooltips in place of native `title` tooltips. Icons come from one vocabulary with a single stroke weight and five sizes (12, 14, 16, 20 and 24 px).

Avatars identify agents and accounts. Portrait, emoji and initials styles can be selected for the application, and an account can override that choice; changing the style does not silently replace existing pinned avatars. Avatar state is shown by brightness, shape and motion rather than by hue: a running agent has an accent progress ring, a connecting agent is dimmed, and an offline agent is dimmed further with a hollow background. Where a provider-colored frame is shown, it keeps its color in every state. In the sidebar, the running ring can be limited to turns the owner started, and unread completions are marked at the avatar's corner.

The sidebar provides a roster layout (the default) and an optional Now / All layout. Appearance settings describe their device, host or account scope.

See [Architecture](../DESIGN.md), [UI terminology](../GLOSSARY.md) and [Module contracts](../desktop-modules.md) for related interfaces.
