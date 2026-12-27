import type { FillPayload, FillResult } from "./types";

/**
 * Shared "title + body" filler for:
 * - Markdown editors backed by CodeMirror 5 (掘金 ByteMD) — uses native `CodeMirror.setValue(markdown)`
 * - Rich-text / semantic HTML editors (知乎 / 今日头条 / 微信公众号) — writes `payload.html` directly
 *   and penetrates same-origin iframes (e.g. WeChat UEditor `#ueditor_0`)
 * - Single-box short-post composers (微博 / 即刻)
 *
 * Nothing here may click a publish control.
 */
export type RichSelectors = {
  titleSelectors: string[];
  bodySelectors: string[];
  missingReason: string;
  /** True for short-post feeds (Weibo / Jike) that have a single composer box without a separate title input. */
  singleBox?: boolean;
  loginLabel?: string;
  freshArticle?: boolean;
};

// Chrome serializes only this function. Keep every DOM helper inside it.
export function fillRichPage(
  { payload, selectors }: { payload: FillPayload; selectors: RichSelectors },
  root: ParentNode = document,
): FillResult | Promise<FillResult> {
  if (selectors.loginLabel && root.querySelector(".SignFlow, .SignContainer-content, .auth-modal, .login-modal, form[action*='login']")) {
    return { ok: false, reason: "请先登录" + selectors.loginLabel + "，再重试分发" };
  }
  function paragraphHtml(text: string): string {
    const normalized = text.replace(/\r\n/g, "\n").replace(/^\n+|\n+$/g, "");
    const blocks = normalized ? normalized.split(/\n{2,}/) : [""];
    const esc = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return blocks.map((block) => `<p>${esc(block).replace(/\n/g, "<br>") || "<br>"}</p>`).join("");
  }

  function collectRoots(root: ParentNode): ParentNode[] {
    const roots: ParentNode[] = [root];
    if ("querySelectorAll" in root) {
      try {
        for (const frame of Array.from(root.querySelectorAll("iframe"))) {
          try {
            const doc = frame.contentDocument;
            if (doc) roots.push(doc);
          } catch {
            // Cross-origin iframe; ignore safely
          }
        }
      } catch {
        // ignore selector errors on mock roots
      }
    }
    return roots;
  }

  function findFirst(roots: ParentNode[], candidates: string[], skip?: Element | null): Element | null {
    for (const scope of roots) {
      for (const selector of candidates) {
        let found: Element | null = null;
        try {
          found = scope.querySelector(selector);
        } catch {
          found = null;
        }
        if (selectors.freshArticle && found?.matches?.("#ueditor_0.mock-iframe")) {
          found = found.querySelector(".ProseMirror[contenteditable=true]");
        }
        if (selectors.freshArticle && found) {
          // The title's backing textarea has zero height after initialization.
          const rect=found.getBoundingClientRect?.();
          if (rect && (!rect.width || !rect.height)) continue;
          if (skip && (found.closest?.(".title-editor-overlay, .title-editor__input") || found.getAttribute?.("data-placeholder")==="请在这里输入标题")) continue;
        }
        if (found?.tagName === "IFRAME") {
          const body = (found as HTMLIFrameElement).contentDocument?.body;
          if (body?.isContentEditable || body?.ownerDocument.designMode === "on") return body;
          continue;
        }
        if (found && found !== skip) return found;
      }
    }
    return null;
  }

  function write(el: Element, text: string, rich: boolean, preRenderedHtml?: string): void {
    const node = el as HTMLInputElement &
      HTMLElement & {
        CodeMirror?: { setValue?(value: string): void; focus?(): void };
        __quill?: { setText?(value: string): void; clipboard?: { dangerouslyPasteHTML(html: string): void } };
      };

    // CodeMirror 5 native API (Juejin ByteMD / Markdown editors): write raw Markdown directly.
    const cmParent = node.parentElement as { CodeMirror?: { setValue?(value: string): void } } | null;
    const cm = node.CodeMirror ?? cmParent?.CodeMirror;
    if (cm && typeof cm.setValue === "function") {
      cm.setValue(text);
      if (typeof node.dispatchEvent === "function") {
        node.dispatchEvent(new Event("input", { bubbles: true }));
        node.dispatchEvent(new Event("change", { bubbles: true }));
      }
      return;
    }

    if (selectors.freshArticle && !rich && node.isContentEditable && typeof node.focus==="function" &&
      typeof ClipboardEvent!=="undefined" && typeof DataTransfer!=="undefined") {
      node.focus();
      const transfer=new DataTransfer();
      transfer.setData("text/plain",text);
      const event=new ClipboardEvent("paste",{clipboardData:transfer,bubbles:true,cancelable:true});
      node.dispatchEvent(event);
      if(event.defaultPrevented || node.textContent?.trim())return;
    }
    const parent = node.parentElement as { __quill?: typeof node.__quill } | null;
    if (node.tagName === "INPUT" || node.tagName === "TEXTAREA") {
      const inputCtor = typeof HTMLInputElement === "undefined" ? undefined : HTMLInputElement;
      const areaCtor = typeof HTMLTextAreaElement === "undefined" ? undefined : HTMLTextAreaElement;
      const Proto = node.tagName === "TEXTAREA" ? areaCtor : inputCtor;
      const setter = Proto ? Object.getOwnPropertyDescriptor(Proto.prototype, "value")?.set?.bind(node) : undefined;
      if (setter) setter(text);
      else node.value = text;
    }
    const quill =
      node.__quill ??
      parent?.__quill ??
      (typeof node.closest === "function"
        ? (node.closest(".ql-container") as { __quill?: typeof node.__quill } | null)?.__quill
        : undefined);
    if (rich && node.tagName !== "INPUT" && node.tagName !== "TEXTAREA" && node.tagName !== "PRE") {
      const source = preRenderedHtml && preRenderedHtml.trim().length > 0 ? preRenderedHtml : paragraphHtml(text);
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
      if (quill?.clipboard?.dangerouslyPasteHTML) {
        quill.setText?.("");
        quill.clipboard.dangerouslyPasteHTML(html);
      } else {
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
    } else if (node.tagName !== "INPUT" && "textContent" in node) {
      node.textContent = text;
    }
    if (typeof node.dispatchEvent === "function") {
      node.dispatchEvent(new Event("input", { bubbles: true }));
      node.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  const roots = collectRoots(root);

  if (selectors.singleBox && selectors.loginLabel === "微博" && (payload.persist || payload.images?.length) &&
      !root.querySelector(".woo-modal-main .wbpro-layer")) {
    // The home composer may restore a saved draft. Open only the navigation
    // shortcut, never a submit button inside a form.
    const launch = root.querySelector<HTMLElement>(".woo-pop-wrap-main button[title='发微博']");
    if (launch && !launch.closest("form") && !launch.dataset.luoComposer) {
      launch.dataset.luoComposer = "1";
      launch.click();
    }
    return { ok: false, reason: selectors.missingReason };
  }

  if (selectors.singleBox) {
    const boxEl = findFirst(roots, selectors.bodySelectors);
    if (!boxEl) return { ok: false, reason: selectors.missingReason };
    const combined =
      payload.title && !payload.markdown.trimStart().startsWith(payload.title)
        ? `${payload.title}\n\n${payload.markdown}`
        : payload.markdown;
    if (boxEl.matches?.("[data-lexical-editor=true]")) {
      // Lexical owns its DOM. A paste needs a live caret and may be applied
      // asynchronously. Never replace its innerHTML or paste twice.
      const pasteOnce = async (): Promise<FillResult> => {
        const clean = (value: string) => value.replace(/[\s\u200b\ufeff]/g, "");
        const read = () => {
          const current = findFirst(collectRoots(root), selectors.bodySelectors) as HTMLElement | null;
          return clean(current?.innerText ?? "");
        };
        if (read()) return { ok: false, reason: "即刻编辑器已有内容，已停止写入" };
        const editor = boxEl as HTMLElement;
        editor.focus();
        const selection = editor.ownerDocument?.getSelection();
        if (selection && !editor.contains(selection.anchorNode)) {
          const range = editor.ownerDocument.createRange();
          range.selectNodeContents(editor);
          range.collapse(false);
          selection.removeAllRanges();
          selection.addRange(range);
        }
        await new Promise(resolve => self.setTimeout(resolve, 120));
        if (read() || editor.isConnected === false) return { ok: false, reason: "即刻编辑器内容已变化，已停止写入" };
        const data = new DataTransfer();
        data.setData("text/plain", combined.trimEnd());
        editor.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
        const expected = clean(combined);
        let consecutive = 0;
        for (let i = 0; i < 12; i++) {
          await new Promise(resolve => self.setTimeout(resolve, 250));
          consecutive = expected && read() === expected ? consecutive + 1 : 0;
          if (consecutive >= 3) return { ok: true };
        }
        return { ok: false, reason: "即刻动态读回不完整，请检查输入框，勿重复分发" };
      };
      return pasteOnce();
    }
    if (selectors.loginLabel === "微博") {
      const read = () => {
        const field = findFirst(collectRoots(root), selectors.bodySelectors) as HTMLTextAreaElement | null;
        return (field?.value ?? field?.innerText ?? "").replace(/\r\n/g, "\n").trim();
      };
      if (read()) return { ok: false, reason: "微博输入框已有内容，已停止写入。请打开空白的「发微博」弹窗后再试" };
      write(boxEl, combined.trimEnd(), boxEl.tagName !== "TEXTAREA" && boxEl.tagName !== "INPUT");
      return new Promise<FillResult>(resolve => self.setTimeout(() => resolve(read() === combined.trim()
        ? { ok: true } : { ok: false, reason: "微博正文或换行读回异常，请检查，勿重复分发" }), 700));
    }
    const isRich = boxEl.tagName !== "TEXTAREA" && boxEl.tagName !== "INPUT";
    write(boxEl, combined, isRich);
    return { ok: true };
  }

  const titleEl = findFirst(roots, selectors.titleSelectors);
  let bodyEl = findFirst(roots, selectors.bodySelectors, titleEl);

  if (!bodyEl && !selectors.freshArticle) {
    for (const scope of roots) {
      if (!("querySelectorAll" in scope)) continue;
      const editable = Array.from(scope.querySelectorAll("[contenteditable='true'], body.view"));
      bodyEl = editable.find((node) => node !== titleEl) ?? null;
      if (bodyEl) break;
    }
  }
  if (!titleEl || !bodyEl) return { ok: false, reason: selectors.missingReason };

  // The live WeChat editor puts its empty hint inside the editable DOM.
  // Work on a clone so the ProseMirror view and real user text stay intact.
  const articleText = (el: Element) => {
    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") return (el as HTMLInputElement).value.trim();
    const copy = el.cloneNode(true) as Element;
    for (const hint of Array.from(copy.querySelectorAll(".editor_content_placeholder.ProseMirror-widget[contenteditable='false']"))) {
      hint.remove();
    }
    return (copy.textContent ?? "").replace(/[\s\u200b]/g, "");
  };

  if (selectors.freshArticle) {
    const page = new URL(document.URL);
    if (page.origin !== "https://mp.weixin.qq.com" || page.pathname !== "/cgi-bin/appmsg" ||
        page.searchParams.get("action") !== "edit" || page.searchParams.has("appmsgid") ||
        page.searchParams.get("type") !== "10" || page.searchParams.get("isNew") !== "1") {
      return { ok: false, reason: "已跳过非新建公众号文章，防止覆盖草稿" };
    }
    // The view can remount between the readiness probe and this injection.
    if (bodyEl.matches?.(".ProseMirror, #ueditor_0.mock-iframe") &&
        (titleEl.matches("textarea, input") || !root.querySelector("#js_editor_insertimage")?.getBoundingClientRect().width)) {
      return { ok: false, reason: selectors.missingReason };
    }
    const occupied = (el: Element) =>
      Boolean(el.querySelector?.("img,video,audio,iframe,svg,canvas,mpvoice,mpvideo,mp-common-videosnap")) ||
      articleText(el).length > 0;
    if (occupied(titleEl) || occupied(bodyEl)) return { ok: false, reason: "公众号编辑器已有内容，已停止写入" };
  }
  if (selectors.freshArticle) (titleEl as HTMLElement).focus?.();
  write(titleEl, payload.title, false);
  if (selectors.freshArticle) {
    (titleEl as HTMLElement).blur?.();
    (bodyEl as HTMLElement).focus?.();
  }
  write(bodyEl, payload.markdown, true, payload.html);
  if (!selectors.freshArticle) return { ok: true };

  // Editors may use a 20-unit counter or a 64-character title. Respect the live
  // counter after blur instead of rewriting a user's title to a guessed length.
  const titleWarning = (field: Element): string => {
    if (field.id !== "title" && field.tagName !== "TEXTAREA" && field.tagName !== "INPUT") return "";
    const text = field.parentElement?.textContent?.trim() ?? "";
    const match = /(?:^|\s)(\d{1,3})\s*\/\s*(\d{1,3})$/.exec(text);
    if (!match || !Number(match[2])) return "";
    if (Number(match[1]) > Number(match[2])) return "标题超出页面限制 " + match[1] + "/" + match[2];
    return Number(match[1]) === 0 && payload.title ? "标题计数尚未同步" : "";
  };

  const countIsZero = () => {
    const el=root.querySelector("#word_count_container .js_word_count");
    return el != null && /^0+$/.test((el.textContent??"").replace(/[^0-9]/g,""));
  };
  const compactText=(value:string)=>value.replace(/[\s\u200b\ufeff]/g,"");
  const reviewImage=(reason:string):FillResult=>({ok:false,reason:"公众号文末图待核对（"+reason+"），请检查新建文章，勿重复分发"});

  // The last illustration is opt-in via a single local image at the end of the note.
  // Never edit the cover, open the media library, or repeat the paste on timeout.
  async function appendFigure(body: HTMLElement, expected: string): Promise<FillResult> {
    const figure=payload.images?.[0];
    if(!figure) return {ok:true};
    const review=reviewImage("等待上传完成超时");
    try{
      if(payload.images?.length!==1 || !/^image\/(png|jpeg|webp)$/.test(figure.mime) ||
        !body.isContentEditable || body.querySelector("img,video,audio") ||
        typeof DataTransfer==="undefined" || typeof ClipboardEvent==="undefined")return reviewImage("编辑器不支持粘贴或已有图片");
      const doc=body.ownerDocument;
      const selection=doc.getSelection();
      if(!selection || !body.isConnected)return reviewImage("编辑器已切换");
      body.focus();
      const range=doc.createRange();
      range.selectNodeContents(body);
      range.collapse(false);
      selection.removeAllRanges();
      selection.addRange(range);
      const transfer=new DataTransfer();
      const bytes=Uint8Array.from(atob(figure.data),ch=>ch.charCodeAt(0));
      transfer.items.add(new File([bytes],figure.name,{type:figure.mime}));
      const paste=new ClipboardEvent("paste",{clipboardData:transfer,cancelable:true,bubbles:true});
      body.dispatchEvent(paste);
      let observed=false;
      let ready=0;
      for(let i=0;i<40;i++){
        await new Promise(resolve=>self.setTimeout(resolve,350));
        const target=findFirst(collectRoots(root),selectors.bodySelectors,titleEl);
        const currentTitle=findFirst(collectRoots(root),selectors.titleSelectors);
        if(!target || !currentTitle || countIsZero() || compactText(articleText(currentTitle))!==compactText(payload.title) ||
           !compactText(articleText(target)).includes(expected.slice(0,12)))return reviewImage("编辑器发生变化");
        if(target.querySelector("img"))observed=true;
        if(i>=12&&!observed&&!paste.defaultPrevented)return reviewImage("页面未接收图片粘贴");
        const actual=Array.from(target.querySelectorAll("img")).filter(el=>el.complete&&el.naturalWidth>32&&
          /^https:\/\//.test(el.currentSrc||el.src));
        if(actual.length>1)return reviewImage("请核对图片数量");
        ready=actual.length===1?ready+1:0;
        if(ready>=3)return {ok:true};
      }
    }catch{return reviewImage("页面不支持图片粘贴");}
    return review;
  }

  // ProseMirror may handle paste asynchronously and replace either node.
  // Only read after this point: retrying the write can duplicate the article.
  const verify = async (): Promise<FillResult> => {
    const compact = (text: string) => text.replace(/[\s\u200b\ufeff]/g, "");
    let expected = compact(payload.markdown);
    if (payload.html?.trim()) {
      const parsed = new DOMParser().parseFromString("<html><body>"+payload.html+"</body></html>","text/html");
      expected = compact(parsed.body.textContent ?? "");
    }
    const start = expected.slice(0, 12);
    const end = expected.slice(-12);
    let previous = "";
    let reason = "编辑区未就绪";
    for (let attempt = 0; attempt < 20; attempt++) {
      await new Promise(resolve => self.setTimeout(resolve, 250));
      const currentRoots = collectRoots(root);
      const title = findFirst(currentRoots, selectors.titleSelectors);
      const body = findFirst(currentRoots, selectors.bodySelectors, title);
      if (!title || !body) {
        reason = "编辑区未就绪";
        previous = "";
        continue;
      }
      const actual = compact(articleText(body));
      if (compact(articleText(title)) !== compact(payload.title)) reason = "标题不匹配";
      else if (expected && (!actual || countIsZero())) reason = "正文为空或字数仍为零";
      else if (expected && (!actual.includes(start) || !actual.includes(end))) reason = "正文首尾不完整";
      else {
        if (attempt >= 9 && previous === actual) {
          const warning = titleWarning(title);
          if (warning && attempt < 19) continue;
          const figureResult = await appendFigure(body as HTMLElement, actual);
          if (!warning) return figureResult;
          const media = figureResult.ok ? "" : "，文末图待确认";
          return {ok:false,reason:"公众号"+warning+media+"，请在当前稿调整，勿重复分发"};
        }
        reason = "正文尚未稳定";
        previous = actual;
        continue;
      }
      previous = "";
    }
    return { ok: false, reason: "公众号读回失败（" + reason + "），请检查新建文章，勿重复分发" };
  };
  return verify();
}

export function applyTitleAndBody(payload: FillPayload, root: ParentNode, selectors: RichSelectors): FillResult {
  const result = fillRichPage({ payload, selectors }, root);
  if (result instanceof Promise) throw new Error("该编辑器须使用异步填入接口");
  return result;
}

// Serialized separately so a slow page doesn't receive the base64 image on every poll.
// The temporary 0/20 textarea and a writable body can exist long before the real title.
function wechatEditorReady(): boolean {
  const visible = (selector: string) => {
    const box = document.querySelector(selector)?.getBoundingClientRect();
    return !!box?.width && !!box.height;
  };
  const url = new URL(document.URL);
  // Dismiss only the untouched startup picker in a fresh article, never the media picker.
  if (url.origin==="https://mp.weixin.qq.com" && url.pathname==="/cgi-bin/appmsg" &&
      url.searchParams.get("isNew")==="1" && url.searchParams.get("action")==="edit" &&
      url.searchParams.get("type")==="10" && !url.searchParams.has("appmsgid") &&
      !visible("#js_editor_insertimage")) {
    for(const dialog of Array.from(document.querySelectorAll<HTMLElement>(".weui-desktop-dialog"))){
      const text=(dialog.innerText??"").trim();
      if(!dialog.getBoundingClientRect().width || !text.startsWith("选择已有内容") ||
        !text.includes("历史图文素材") || !text.includes("已发表") ||
        dialog.querySelector("input:checked,[aria-checked=true],.selected,.is-selected") ||
        (document.activeElement && dialog.contains(document.activeElement) && document.activeElement.matches("textarea,input")) ||
        Array.from(dialog.querySelectorAll("input")).some(el=>el.type==="text" && el.value.trim())) continue;
      const close=dialog.querySelector<HTMLButtonElement>("button.weui-desktop-dialog__close-btn");
      if(close && !dialog.hasAttribute("data-gz-dismissed")){
        dialog.setAttribute("data-gz-dismissed","1");
        close.click();
      }
      return false;
    }
  }
  if (visible("iframe#ueditor_0")) return true;
  return visible("#js_editor_insertimage") &&
    visible(".title-editor__input .ProseMirror[contenteditable=true], .title-editor-overlay [data-placeholder='请在这里输入标题']") &&
    visible("#ueditor_0 .ProseMirror[contenteditable=true], .mock-iframe-body .ProseMirror[contenteditable=true]");
}

export async function injectRich(tabId: number, payload: FillPayload, selectors: RichSelectors, platform: string): Promise<FillResult> {
  const labels: Record<string, string> = {
    zhihu: "知乎", juejin: "掘金", weibo: "微博", toutiao: "头条号", jike: "即刻", wechat: "微信公众号",
  };
  const label = labels[platform];
  const redirected = async () => {
    if (!label) return false;
    const url = (await chrome.tabs.get(tabId)).url;
    if (!url) return false;
    const page = new URL(url);
    return /\/(signin|login|newlogin|passport|auth)(\/|$)/i.test(page.pathname) ||
      (platform === "weibo" && page.hostname === "passport.weibo.com") ||
      (platform === "wechat" && page.pathname === "/") ||
      (platform === "zhihu" && page.hostname === "www.zhihu.com") ||
      (platform === "juejin" && page.hostname === "juejin.cn" && page.pathname === "/");
  };
  const login = { ok: false as const, reason: "请先登录" + label + "，再重试分发" };
  const wechat = platform === "wechat";
  const deadline = Date.now() + (wechat ? 180_000 : 20_000);
  let readyChecks = 0;
  let last: FillResult = { ok: false, reason: selectors.missingReason };
  do {
    if (await redirected()) return login;
    try {
      if (wechat) {
        const [probe] = await chrome.scripting.executeScript({
          target: { tabId }, world: "MAIN", func: wechatEditorReady,
        });
        readyChecks = probe?.result ? readyChecks + 1 : 0;
        if (readyChecks < 2) {
          last = { ok: false, reason: "公众号新文章编辑器尚未加载完成，未写入内容，请等标题栏和图片工具栏出现后再试" };
          await new Promise(resolve => self.setTimeout(resolve, 1000));
          continue;
        }
      }
      const [entry] = await chrome.scripting.executeScript({
        target: { tabId }, world: "MAIN", func: fillRichPage,
        args: [{ payload, selectors: { ...selectors, loginLabel: label, freshArticle: platform === "wechat" } }],
      });
      if (wechat && !entry?.result) {
        return { ok: false, reason: "公众号页面未返回填稿结果，请检查当前稿，勿重复分发" };
      }
      if (entry?.result) {
        last = entry.result;
        if (last.ok || last.reason === login.reason || ((platform === "wechat" || platform === "jike" || platform === "weibo") && last.reason !== selectors.missingReason)) return last;
      }
    } catch (error) {
      if (await redirected()) return login;
      throw error;
    }
    await new Promise(resolve => self.setTimeout(resolve, 400));
  } while (Date.now() < deadline);
  return last;
}
