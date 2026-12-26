import { setIcon } from "obsidian";

export const BOAT_ICON = "gaozhou-sail";
export const BOAT_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100"><path fill="currentColor" d="M9 56 51 4v46zm49-31 23 23-23 2zM3 63l94-9-28 33H29z"/><circle cx="77" cy="19" r="11" fill="currentColor"/></svg>';

export function brandLine(root: HTMLElement, title: string) {
  const bar = root.createDiv({ cls:"gz-brand" });
  const mark = bar.createSpan({cls:"gz-mark"});
  setIcon(mark, BOAT_ICON);
  mark.setAttr("aria-hidden","true");
  bar.createSpan({ text:title, cls:"gz-brand-title" });
  return bar;
}
