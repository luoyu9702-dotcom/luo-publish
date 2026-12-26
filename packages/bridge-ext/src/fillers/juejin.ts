import { applyTitleAndBody, injectRich } from "./rich-text";
import type { FillPayload, FillResult } from "./types";

/** 掘金编辑器（新版草稿入口）。 */
export const JUEJIN_EDITOR_URL = "https://juejin.cn/editor/drafts/new";

export function isJuejinEditorUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.hostname === "juejin.cn" && parsed.pathname.startsWith("/editor");
  } catch {
    return false;
  }
}

type EditorTab = { id?: number; url?: string; status?: string };
type EditorTabs = {
  query(queryInfo: { url: string | string[] }): Promise<EditorTab[]>;
  update(tabId: number, updateProperties: { active: boolean }): Promise<EditorTab>;
  create(createProperties: { url: string; active: boolean }): Promise<EditorTab>;
  get?(tabId: number): Promise<EditorTab>;
  onUpdated: {
    addListener(listener: (tabId: number, info: { status?: string }) => void): void;
    removeListener(listener: (tabId: number, info: { status?: string }) => void): void;
  };
};

const TITLE_SELECTORS = [
  ".title-input input",
  "input[placeholder*='标题']",
  "textarea[placeholder*='标题']",
];
const BODY_SELECTORS = [
  ".bytemd-editor .CodeMirror",
  ".CodeMirror",
  "div[contenteditable='true']",
  ".bytemd-editor [contenteditable='true']",
];

export function applyJuejinDraft(payload: FillPayload, root: ParentNode = document): FillResult {
  return applyTitleAndBody(payload, root, {
    titleSelectors: TITLE_SELECTORS,
    bodySelectors: BODY_SELECTORS,
    missingReason: "未找到掘金标题或正文编辑区",
  });
}

export async function openJuejinEditorTab(tabs: EditorTabs, reuse = true): Promise<number> {
  if (reuse) {
    const existing = await tabs.query({ url: ["https://juejin.cn/editor/*"] });
    const found = existing.find((tab) => tab.id !== undefined && !!tab.url && isJuejinEditorUrl(tab.url));
    if (found?.id !== undefined) {
      await tabs.update(found.id, { active: true });
      return found.id;
    }
  }
  const created = await tabs.create({ url: JUEJIN_EDITOR_URL, active: true });
  if (created.id === undefined) throw new Error("未能打开掘金编辑器");
  return created.id;
}

export function waitForTabComplete(tabId: number, tabs: EditorTabs, timeoutMs = 15000): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      tabs.onUpdated.removeListener(listener);
      resolve();
    };
    const listener = (id: number, info: { status?: string }) => {
      if (id === tabId && info.status === "complete") finish();
    };
    tabs.onUpdated.addListener(listener);
    void tabs.get?.(tabId).then((tab) => {
      if (tab.status === "complete") finish();
    });
    self.setTimeout(finish, timeoutMs);
  });
}

export async function fill(tabId: number, payload: FillPayload): Promise<FillResult> {
  return injectRich(tabId, payload, {
    titleSelectors: TITLE_SELECTORS,
    bodySelectors: BODY_SELECTORS,
    missingReason: "未找到掘金标题或正文编辑区",
  }, "juejin");
}
