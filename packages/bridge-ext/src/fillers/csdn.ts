import { injectFill } from "./inject";
import type { FillPayload, FillResult } from "./types";

/**
 * CSDN Markdown 编辑器。创作中心的富文本编辑器不会解析整段 Markdown，
 * 代码围栏会变成普通文本、缩进会被 contenteditable 折叠；Markdown 编辑器
 * 用 CodeMirror 原样保存围栏与缩进，发布时由 CSDN 渲染成代码块。
 */
export const CSDN_EDITOR_URL = "https://editor.csdn.net/md/";
export const CSDN_EDITOR_QUERY = "https://editor.csdn.net/md*";

export function isCsdnEditorUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.hostname === "mp.csdn.net" && parsed.pathname.startsWith("/mp_blog/creation/editor")) return true;
    if (parsed.hostname === "editor.csdn.net" && (parsed.pathname === "/md" || parsed.pathname.startsWith("/md/"))) {
      return true;
    }
    return false;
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
 * Write the title and markdown body. This function is injected into the page,
 * so it must not call other module functions and must not click 发布.
 *
 * Assumptions for the current creator editor and the older markdown editor:
 * - mp.csdn.net title is `#title-input` or `.input__title textarea`. Body is `.editor-content`,
 *   CodeMirror (`.cm-content` / `.CodeMirror`), or a same-origin CKEditor iframe.
 * - editor.csdn.net markdown mode still uses `input.article-bar__title--input` and `pre.editor__inner`.
 *   The visible title is sometimes a display node; clicking it reveals the input and is not 发布.
 */
export function applyCsdnDraft(payload: FillPayload, root: ParentNode = document): FillResult {
  const display = root.querySelector(".article-bar__title-display");
  if (display && typeof (display as HTMLElement).click === "function") {
    (display as HTMLElement).click();
  }

  const titleSelectors = [
    "#title-input",
    ".input__title textarea",
    ".input__title input",
    "input.article-bar__title--input",
    "input.article-bar__title",
    ".article-bar__title input",
    "textarea[placeholder*='请输入文章标题']",
    "input[placeholder*='请输入文章标题']",
    "textarea[placeholder*='标题']",
    "input[placeholder*='标题']",
  ];
  const bodySelectors = [
    ".cm-content",
    ".CodeMirror",
    "pre.editor__inner",
    "textarea.editor__inner",
    ".editor__inner textarea",
    ".cledit-section",
    "div.editor__inner[contenteditable='true']",
    ".editor-content[contenteditable='true']",
    ".editor-content",
    ".cke_editable",
  ];

  const queryAll = (scope: ParentNode, selector: string): Element[] => {
    const fn = (scope as { querySelectorAll?: (value: string) => ArrayLike<Element> }).querySelectorAll;
    if (typeof fn !== "function") return [];
    try {
      return Array.from(fn.call(scope, selector));
    } catch {
      return [];
    }
  };
  const roots: ParentNode[] = [root];
  for (const frame of queryAll(root, "iframe")) {
    try {
      const doc = (frame as HTMLIFrameElement).contentDocument;
      if (doc && doc !== root) roots.push(doc);
    } catch {
      // Cross-origin frame. A separate injection covers it.
    }
  }
  const first = (selectors: string[]): Element | null => {
    for (const scope of roots) {
      for (const selector of selectors) {
        let found: Element | null = null;
        try {
          found = scope.querySelector(selector);
        } catch {
          found = null;
        }
        if (found && found.tagName !== "IFRAME" && !(found as HTMLIFrameElement).contentDocument) return found;
      }
    }
    return null;
  };

  const titleEl = first(titleSelectors);
  const bodyEl = first(bodySelectors);
  if (!titleEl || !bodyEl) {
    return { ok: false, reason: "未找到 CSDN 标题或正文编辑区" };
  }

  type WriterNode = Element & {
    value?: string;
    innerHTML?: string;
    innerText?: string;
    CodeMirror?: { setValue(value: string): void; getValue?(): string };
    cmView?: {
      view?: {
        dispatch(spec: unknown): void;
        state?: { doc: { length: number; toString?(): string } };
      };
    };
  };

  const escapeHtml = (value: string): string =>
    value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const inlineHtml = (text: string): string => {
    const codes: string[] = [];
    const slots=text.split("\u0000").join("");
    let out = slots.replace(/`([^`]+)`/g, (_whole, code: string) => {
      codes.push(`<code>${escapeHtml(code)}</code>`);
      return `\u0000${codes.length - 1}\u0000`;
    });
    out = escapeHtml(out);
    out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_whole, alt: string, src: string) =>
      /^https?:\/\//i.test(src) ? `<img src="${src}" alt="${alt}">` : `[图片：${alt || "未命名"}]`,
    );
    out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_whole, label: string, href: string) =>
      /^https?:\/\//i.test(href) ? `<a href="${href}">${label}</a>` : label,
    );
    out = out
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/__([^_]+)__/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
      .replace(/(^|[^_])_([^_\n]+)_/g, "$1<em>$2</em>");
    return out.split("\u0000").map((part,i)=>i%2 ? codes[Number(part)] ?? "" : part).join("");
  };

  /** Markdown → HTML for the rich editor; a plain paragraph splitter drops headings, lists and code fences. */
  const markdownHtml = (text: string): string => {
    const lines = text.replace(/\r\n?/g, "\n").split("\n");
    const out: string[] = [];
    let paragraph: string[] = [];
    let list: { tag: "ul" | "ol"; items: string[] } | null = null;
    let quote: string[] = [];
    let code: { marker: string; lang: string; lines: string[] } | null = null;

    const flushParagraph = () => {
      if (paragraph.length === 0) return;
      out.push(`<p>${paragraph.map(inlineHtml).join("<br>")}</p>`);
      paragraph = [];
    };
    const flushList = () => {
      if (!list) return;
      out.push(`<${list.tag}>${list.items.map((item) => `<li>${inlineHtml(item)}</li>`).join("")}</${list.tag}>`);
      list = null;
    };
    const flushQuote = () => {
      if (quote.length === 0) return;
      out.push(`<blockquote>${quote.map(inlineHtml).join("<br>")}</blockquote>`);
      quote = [];
    };
    const flushAll = () => {
      flushParagraph();
      flushList();
      flushQuote();
    };

    for (const line of lines) {
      const fence = /^\s*(`{3,}|~{3,})\s*([\w#+.-]*)\s*$/.exec(line);
      if (code) {
        if (fence && fence[1]?.charAt(0) === code.marker) {
          const lang = code.lang ? ` class="language-${escapeHtml(code.lang)}"` : "";
          out.push(`<pre><code${lang}>${escapeHtml(code.lines.join("\n"))}</code></pre>`);
          code = null;
        } else {
          code.lines.push(line);
        }
        continue;
      }
      if (fence) {
        flushAll();
        code = { marker: fence[1]?.charAt(0) ?? "`", lang: fence[2] ?? "", lines: [] };
        continue;
      }
      if (!line.trim()) {
        flushAll();
        continue;
      }
      const heading = /^(#{1,6})\s+(.*)$/.exec(line);
      if (heading) {
        flushAll();
        const level = heading[1]?.length ?? 1;
        out.push(`<h${level}>${inlineHtml(heading[2] ?? "")}</h${level}>`);
        continue;
      }
      if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        flushAll();
        out.push("<hr>");
        continue;
      }
      const quoteLine = /^\s*>\s?(.*)$/.exec(line);
      if (quoteLine) {
        flushParagraph();
        flushList();
        quote.push(quoteLine[1] ?? "");
        continue;
      }
      const unordered = /^\s*[-*+]\s+(.*)$/.exec(line);
      const ordered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
      if (unordered || ordered) {
        flushParagraph();
        flushQuote();
        const tag = unordered ? "ul" : "ol";
        if (!list || list.tag !== tag) {
          flushList();
          list = { tag, items: [] };
        }
        list.items.push((unordered ?? ordered)?.[1] ?? "");
        continue;
      }
      flushList();
      flushQuote();
      paragraph.push(line);
    }
    if (code) {
      const lang = code.lang ? ` class="language-${escapeHtml(code.lang)}"` : "";
      out.push(`<pre><code${lang}>${escapeHtml(code.lines.join("\n"))}</code></pre>`);
    }
    flushAll();
    return out.join("");
  };

  const readText = (el: Element): string | null => {
    const node = el as WriterNode;
    if (node.tagName === "INPUT" || node.tagName === "TEXTAREA") {
      return typeof node.value === "string" ? node.value : null;
    }
    if (node.CodeMirror?.getValue) {
      try {
        return node.CodeMirror.getValue();
      } catch {
        return null;
      }
    }
    const parent = node.parentElement as WriterNode | null;
    const cmDoc = node.cmView?.view?.state?.doc ?? parent?.cmView?.view?.state?.doc;
    if (cmDoc && typeof cmDoc.toString === "function") {
      try {
        return cmDoc.toString();
      } catch {
        return null;
      }
    }
    if (typeof node.innerText === "string") return node.innerText;
    if (typeof node.textContent === "string") return node.textContent;
    return null;
  };

  const normalizeText = (value: string): string => value.replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").trim();
  const isPlaceholder = (value: string): boolean => /^(请输入|在此输入|开始写作|输入标题|写点什么)/.test(value.trim());
  const probeOf = (line: string): string =>
    line
      .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/[`*_>#~-]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 16);
  const probes = payload.markdown
    .split(/\r?\n/)
    .map(probeOf)
    .filter((probe) => probe.length >= 2)
    .filter((probe, index, all) => all.indexOf(probe) === index);
  const firstProbe = probes[0];
  const wantedProbes: string[] = [];
  if (firstProbe) {
    wantedProbes.push(firstProbe);
    const lastProbe = probes[probes.length - 1];
    if (lastProbe && lastProbe !== firstProbe) wantedProbes.push(lastProbe);
  }
  const hasProbes = (value: string): boolean => {
    if (normalizeText(value) === normalizeText(payload.markdown)) return true;
    const flat = value.replace(/\s+/g, "");
    return wantedProbes.every((probe) => flat.includes(probe.replace(/\s+/g, "")));
  };

  const titleBefore = readText(titleEl);
  const bodyBefore = readText(bodyEl);
  const titleTaken =
    titleBefore !== null &&
    normalizeText(titleBefore).length > 0 &&
    !isPlaceholder(titleBefore) &&
    normalizeText(titleBefore) !== normalizeText(payload.title);
  const bodyTaken =
    bodyBefore !== null && normalizeText(bodyBefore).length > 0 && !isPlaceholder(bodyBefore) && !hasProbes(bodyBefore);
  if (titleTaken || bodyTaken) {
    return { ok: false, reason: "CSDN 编辑器已有其他内容，请先新建或清空草稿" };
  }

  const write = (el: Element, text: string, rich: boolean) => {
    const node = el as WriterNode & HTMLInputElement & HTMLElement;
    const parent = node.parentElement as { cmView?: WriterNode["cmView"] } | null;
    const cm5 = typeof node.CodeMirror?.setValue === "function";
    if (cm5) node.CodeMirror?.setValue(text);
    const view = node.cmView?.view ?? parent?.cmView?.view;
    if (view?.dispatch && view.state?.doc) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
    }
    if (node.tagName === "INPUT" || node.tagName === "TEXTAREA") {
      const inputCtor = typeof HTMLInputElement === "undefined" ? undefined : HTMLInputElement;
      const areaCtor = typeof HTMLTextAreaElement === "undefined" ? undefined : HTMLTextAreaElement;
      const Proto = node.tagName === "TEXTAREA" ? areaCtor : inputCtor;
      const setter = Proto ? Object.getOwnPropertyDescriptor(Proto.prototype, "value")?.set?.bind(node) : undefined;
      if (setter) setter(text);
      else node.value = text;
    }
    if (view || cm5) {
      // CodeMirror owns its DOM; writing textContent here would wipe the editor.
    } else if (!rich || node.tagName === "PRE") {
      if (node.tagName !== "INPUT" && "textContent" in node) node.textContent = text;
    } else {
      const source = markdownHtml(text);
      // The injected function runs in isolation. Keep its allowlist local.
      const parsed = new DOMParser().parseFromString("<!doctype html><html><body>" + source + "</body></html>", "text/html");
      for (const item of Array.from(parsed.body.querySelectorAll("*"))) {
        if (item.namespaceURI !== "http://www.w3.org/1999/xhtml" ||
          !/^(?:P|BR|SECTION|ARTICLE|DIV|SPAN|H[1-6]|A|UL|OL|LI|STRONG|B|EM|I|S|DEL|U|Q|BLOCKQUOTE|PRE|CODE|SUP|SUB|HR|MARK|TABLE|THEAD|TBODY|TR|TH|TD|FIGURE|FIGCAPTION)$/.test(item.tagName)) {
          item.remove();
          continue;
        }
        for (const attr of Array.from(item.attributes)) {
          if (attr.name === "class" && item.tagName === "CODE" && /^language-[a-z0-9_+-]+$/i.test(attr.value)) continue;
          if (attr.name === "href" && item.tagName === "A" && /^https?:\/\/[^\s]+$/i.test(attr.value)) continue;
          if (attr.name === "style" && !/url\s*\(|expression\s*\(|@|\\|\/\*|image-set|behavior\s*:/i.test(attr.value)) continue;
          item.removeAttribute(attr.name);
        }
      }
      const html = parsed.body.innerHTML;
      let written = false;
      const Transfer = typeof DataTransfer === "undefined" ? undefined : DataTransfer;
      const Paste = typeof ClipboardEvent === "undefined" ? undefined : ClipboardEvent;
      if (Transfer && Paste && typeof node.dispatchEvent === "function") {
        const data = new Transfer();
        data.setData("text/plain", text);
        data.setData("text/html", html);
        const event = new Paste("paste", { bubbles: true, cancelable: true, clipboardData: data });
        node.dispatchEvent(event);
        written = event.defaultPrevented;
      }
      if (!written) node.replaceChildren(...Array.from(parsed.body.childNodes));
    }
    if (typeof node.dispatchEvent === "function") {
      node.dispatchEvent(new Event("input", { bubbles: true }));
      node.dispatchEvent(new Event("change", { bubbles: true }));
    }
  };

  write(titleEl, payload.title, false);
  write(bodyEl, payload.markdown, true);

  const titleAfter = readText(titleEl);
  if (titleAfter !== null && normalizeText(titleAfter) !== normalizeText(payload.title)) {
    return { ok: false, reason: "CSDN 标题读回校验失败，可能未写入" };
  }
  const bodyAfter = readText(bodyEl);
  if (bodyAfter !== null) {
    if (normalizeText(bodyAfter).length === 0) {
      return { ok: false, reason: "CSDN 正文读回为空，可能未写入" };
    }
    if (wantedProbes.length > 0 && !hasProbes(bodyAfter)) {
      return { ok: false, reason: "CSDN 正文读回校验失败，可能被编辑器改写" };
    }
  }
  return { ok: true };
}

export async function openCsdnEditorTab(tabs: EditorTabs, reuse = true): Promise<number> {
  if (reuse) {
    // Only reuse the Markdown editor. Reusing a rich-text draft would paste raw
    // Markdown into the iframe editor and lose code fences and indentation.
    const existing = await tabs.query({ url: [CSDN_EDITOR_QUERY] });
    const found = existing.find(
      (tab) => tab.id !== undefined && !!tab.url && tab.url.startsWith("https://editor.csdn.net/md"),
    );
    if (found?.id !== undefined) {
      await tabs.update(found.id, { active: true });
      return found.id;
    }
  }
  const created = await tabs.create({ url: CSDN_EDITOR_URL, active: true });
  if (created.id === undefined) throw new Error("未能打开 CSDN 编辑器");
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
  return injectFill(tabId, applyCsdnDraft, payload, "未找到 CSDN 标题或正文编辑区");
}
