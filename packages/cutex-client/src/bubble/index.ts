// Chat bubble skins, the pure part (Waveline BUBBLE-PLAN.md; docs/design/bubble-format.md): the `cutex-bubble` v1
// pack check, opening a `.cutexbubble`, the two-layer render styles with the contrast fallback, one frame clock,
// error words through an injected `t`. No React, no DOM: cutex-mobile (and the desktop module) bring the components.
export * from "./manifest";
export * from "./pack";
export * from "./render";
export * from "./clock";
export * from "./words";
export * from "./api";
export * from "./colors";
