// The example's strings (owner 2026-12-03): a dev-preview module must not ship text in release catalogs, so these are
// not ./i18n*.ts (modules/i18nCatalog* collect those into every build). main.tsx registers them when the preview
// loads the module (i18n registerModuleMessages, the signed-pack path: own prefix only). Not part of MessageKey.
import type { MessageKey } from "../../i18n";

const zhCN = {
  "project-addon-example.title": "项目扩展示例",
  "project-addon-example.description": "只在预览里加载：演示模块怎样给项目页加一张概览卡片和一页（契约 1.35）",
  "project-addon-example.card": "示例扩展",
  "project-addon-example.page": "示例",
  "project-addon-example.members": "{n} 位成员，{online} 位在线",
  "project-addon-example.director": "{{Director}}：{name}",
  "project-addon-example.noDirector": "没有{{director}}",
  "project-addon-example.openPage": "打开示例页",
  "project-addon-example.pageTitle": "模块拿到的项目摘要",
  "project-addon-example.pageHint": "只读的公开信息；模块不能调用主机，也读不到应用状态。",
  "project-addon-example.field.name": "名称",
  "project-addon-example.field.badge": "徽标",
  "project-addon-example.field.color": "颜色",
  "project-addon-example.field.members": "成员",
  "project-addon-example.field.director": "{{Director}}",
  "project-addon-example.field.host": "主机",
  "project-addon-example.field.layout": "布局",
  "project-addon-example.layout.narrow": "窄（一栏）",
  "project-addon-example.layout.wide": "宽",
  "project-addon-example.backToOverview": "回到概览",
};
type ExampleKey = keyof typeof zhCN;

const en: Record<ExampleKey, string> = {
  "project-addon-example.title": "Project add-on example",
  "project-addon-example.description": "Preview only: shows how a module adds an Overview card and a page to a project (contract 1.35)",
  "project-addon-example.card": "Example add-on",
  "project-addon-example.page": "Example",
  "project-addon-example.members": "{n} members, {online} online",
  "project-addon-example.director": "{{Director}}: {name}",
  "project-addon-example.noDirector": "No {{director}}",
  "project-addon-example.openPage": "Open the example page",
  "project-addon-example.pageTitle": "The project summary a module gets",
  "project-addon-example.pageHint": "Read-only public information; a module cannot call the host or read the app's state.",
  "project-addon-example.field.name": "Name",
  "project-addon-example.field.badge": "Badge",
  "project-addon-example.field.color": "Colour",
  "project-addon-example.field.members": "Members",
  "project-addon-example.field.director": "{{Director}}",
  "project-addon-example.field.host": "Host",
  "project-addon-example.field.layout": "Layout",
  "project-addon-example.layout.narrow": "Narrow (one column)",
  "project-addon-example.layout.wide": "Wide",
  "project-addon-example.backToOverview": "Back to Overview",
};

// zh-Hant-CN (OpenCC s2t of zh-CN, mainland terms kept); also used for the regional Traditional locales.
const zhHant: Record<ExampleKey, string> = {
  "project-addon-example.title": "項目擴展示例",
  "project-addon-example.description": "只在預覽裏加載：演示模塊怎樣給項目頁加一張概覽卡片和一頁（契約 1.35）",
  "project-addon-example.card": "示例擴展",
  "project-addon-example.page": "示例",
  "project-addon-example.members": "{n} 位成員，{online} 位在線",
  "project-addon-example.director": "{{Director}}：{name}",
  "project-addon-example.noDirector": "沒有{{director}}",
  "project-addon-example.openPage": "打開示例頁",
  "project-addon-example.pageTitle": "模塊拿到的項目摘要",
  "project-addon-example.pageHint": "只讀的公開信息；模塊不能調用主機，也讀不到應用狀態。",
  "project-addon-example.field.name": "名稱",
  "project-addon-example.field.badge": "徽標",
  "project-addon-example.field.color": "顏色",
  "project-addon-example.field.members": "成員",
  "project-addon-example.field.director": "{{Director}}",
  "project-addon-example.field.host": "主機",
  "project-addon-example.field.layout": "佈局",
  "project-addon-example.layout.narrow": "窄（一欄）",
  "project-addon-example.layout.wide": "寬",
  "project-addon-example.backToOverview": "回到概覽",
};

export const EXAMPLE_MESSAGES = { "zh-CN": zhCN, en, "zh-Hant-CN": zhHant, "zh-Hant-TW": zhHant, "zh-Hant-HK": zhHant, "zh-Hant-MO": zhHant };

/** A key of this example as the app's key type (its text comes from EXAMPLE_MESSAGES once registered). */
export const k = (key: ExampleKey): MessageKey => key as unknown as MessageKey;
