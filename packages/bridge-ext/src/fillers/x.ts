import { ensureDesktopEditor } from "../drivers/desktop-window";
import { injectFill } from "./inject";
import { uploadImages } from "./images";
import type { FillPayload, FillResult } from "./types";

/** X 网页发帖框。没有单独的标题栏，标题写在正文前面。 */
export const X_COMPOSE_URL = "https://x.com/compose/post";

export function isXComposeUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== "x.com" && parsed.hostname !== "twitter.com") return false;
    return parsed.pathname === "/compose/post" || parsed.pathname.startsWith("/compose/");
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

/**
 * Write the post text. This function is injected into the page,
 * so it must not call other module functions and must not click Post.
 */
export function applyXDraft(payload: FillPayload, root: ParentNode = document): FillResult | Promise<FillResult> {
  const selectors = ['[data-testid="tweetTextarea_0"]', 'div[role="textbox"]'];
  const dialog = root.querySelector('[role="dialog"]');
  if (payload.images?.length && typeof location !== "undefined" && location.pathname.startsWith("/compose/") && !dialog) {
    return { ok: false, reason: "等待 X 发帖弹窗" };
  }
  const scope = dialog ?? root;
  let box: Element | null = null;
  for (const selector of selectors) {
    box = scope.querySelector(selector);
    if (box) break;
  }
  if (!box) return { ok: false, reason: "未找到 X 发帖输入框" };

  const heading = payload.title.trim();
  const body = payload.markdown;
  const text = heading.length === 0 || body.trimStart().startsWith(heading) ? body : `${heading}\n\n${body}`;

  const node = box as HTMLElement & { value?: string };
  if ((node.value || node.innerText || "").trim()) return { ok: false, reason: "X 编辑器已有内容，已停止写入" };
  if (node.isContentEditable && typeof node.focus === "function" && typeof DataTransfer !== "undefined") {
    const pasteOnce = async (): Promise<FillResult> => {
      node.focus();
      const data = new DataTransfer();
      data.setData("text/plain", text.trimEnd());
      node.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
      const normalize = (s: string) => s.replace(/[\u200b\ufeff]/g, "").replace(/\s+/g, " ").trim();
      for (let i = 0; i < 10; i++) {
        await new Promise(resolve => self.setTimeout(resolve, 250));
        const current = scope.querySelector<HTMLElement>(selectors[0]!) ?? node;
        const value = current.innerText ?? "";
        if (i >= 2 && normalize(value) === normalize(text) &&
            (!text.trim().includes("\n") || value.trim().includes("\n"))) return { ok: true };
      }
      return { ok: false, reason: "X 内容或换行读回异常，请核对编辑器，勿重复分发" };
    };
    return pasteOnce();
  }
  const paragraphHtml = (value: string): string => {
    const normalized = value.replace(/\r\n/g, "\n").replace(/^\n+|\n+$/g, "");
    const blocks = normalized ? normalized.split(/\n{2,}/) : [""];
    const esc = (part: string) => part.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return blocks.map((block) => `<p>${esc(block).replace(/\n/g, "<br>") || "<br>"}</p>`).join("");
  };
  if (node.tagName === "INPUT" || node.tagName === "TEXTAREA") {
    const inputCtor = typeof HTMLInputElement === "undefined" ? undefined : HTMLInputElement;
    const areaCtor = typeof HTMLTextAreaElement === "undefined" ? undefined : HTMLTextAreaElement;
    const Proto = node.tagName === "TEXTAREA" ? areaCtor : inputCtor;
    const setter = Proto ? Object.getOwnPropertyDescriptor(Proto.prototype, "value")?.set?.bind(node) : undefined;
    if (setter) setter(text);
    else node.value = text;
  } else {
    const html = paragraphHtml(text);
    // paragraphHtml escapes each line before adding p/br elements.
      const content = new DOMParser().parseFromString("<html><body>"+html+"</body></html>", "text/html");
      node.replaceChildren(...Array.from(content.body.childNodes));
  }
  if (typeof node.dispatchEvent === "function") {
    node.dispatchEvent(new Event("input", { bubbles: true }));
    node.dispatchEvent(new Event("change", { bubbles: true }));
  }
  return { ok: true };
}

export async function openXEditorTab(tabs: EditorTabs, reuse = true): Promise<number> {
  const desktop = await ensureDesktopEditor(X_COMPOSE_URL);
  if (desktop !== undefined) return desktop;
  if (reuse) {
    const existing = await tabs.query({ url: ["https://x.com/compose/*", "https://twitter.com/compose/*"] });
    const found = existing.find((tab) => tab.id !== undefined && !!tab.url && isXComposeUrl(tab.url));
    if (found?.id !== undefined) {
      await tabs.update(found.id, { active: true });
      return found.id;
    }
  }
  const created = await tabs.create({ url: X_COMPOSE_URL, active: true });
  if (created.id === undefined) throw new Error("未能打开 X 发帖框");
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

/** Text first: the composer must exist before X lets images attach to the post. */
export async function fill(tabId: number, payload: FillPayload): Promise<FillResult> {
  try {
    const text = await injectFill(tabId, applyXDraft, payload, "未找到 X 发帖输入框");
    if (!text.ok) return text;
    if (payload.images && payload.images.length > 0) {
      return uploadImages(tabId, payload.images, "未找到 X 图片上传入口");
    }
    return text;
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : "无法在 X 页面执行填表" };
  }
}
