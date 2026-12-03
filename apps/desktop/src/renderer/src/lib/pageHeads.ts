// A page's own title-bar content (project page v2, owner 2026-12-03: 「面包屑的项目选择器和页面切换应该直接放进这条顶栏，
// 不要再叠一行」). A core page may register a head: wherever the page is shown — a Shelf pane (components/side/SideCard),
// a conversation column (components/PageHeader) or the whole window (components/TitleBar) — that bar draws the head in
// place of the page's breadcrumb (PageItem.useTitle, which still names the page in tabs, menus and tooltips). App-only,
// not part of the module contract. Shell file: no feature names here.
import type { ComponentType } from "react";
import type { PageParams } from "../modules/slots";

export interface PageHeadProps {
  params: PageParams;
  /** Which bar it is in: a Shelf pane's (24 px controls), a column page header's, or the window bar's. */
  where: "shelf" | "column" | "window";
}

const heads = new Map<string, ComponentType<PageHeadProps>>();

/** Registers the head of the `main.page` item `page` (returns the unregister). */
export function registerPageHead(page: string, Head: ComponentType<PageHeadProps>): () => void {
  heads.set(page, Head);
  return () => {
    if (heads.get(page) === Head) heads.delete(page);
  };
}

/** The head registered for `page`, or null (the bar shows the breadcrumb). */
export function pageHeadOf(page: string): ComponentType<PageHeadProps> | null {
  return heads.get(page) ?? null;
}
