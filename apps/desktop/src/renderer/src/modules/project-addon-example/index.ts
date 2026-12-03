// 项目扩展示例 (contract 1.35, docs/desktop-modules.md §32; owner 2026-12-03 agreed that others may later build add-ons
// for the project page): the smallest module using `project.overviewCard` and `project.page`. Not in registry.ts —
// main.tsx adds it only in the mock preview (`?projectAddon`), so it never ships turned on.
import { ICONS } from "@cutex-desktop/ui-icons";
import { defineModule } from "../slots";
import { ExampleCard, ExamplePage } from "./ExampleViews";
import { EXAMPLE_PAGE } from "./ids";
import { k } from "./messages";

export { EXAMPLE_MESSAGES } from "./messages";

export default defineModule({
  id: "project-addon-example",
  titleKey: k("project-addon-example.title"),
  descriptionKey: k("project-addon-example.description"),
  contributes: {
    "project.overviewCard": [{ id: "project-addon-example.card", order: 100, titleKey: k("project-addon-example.card"), link: { page: EXAMPLE_PAGE }, Body: ExampleCard }],
    "project.page": [{ id: "project-addon-example.page", page: EXAMPLE_PAGE, order: 100, titleKey: k("project-addon-example.page"), icon: ICONS.tool, Body: ExamplePage }],
  },
});
