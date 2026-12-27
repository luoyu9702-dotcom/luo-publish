import { Event as BrowserEvent } from "linkedom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { injectRich } from "../src/fillers/rich-text";
import { DEFAULT_SELECTOR_RULES } from "../src/rules/default-rules";

const url = "https://mp.weixin.qq.com/cgi-bin/appmsg?action=edit&isNew=1&type=10";
const payload = { title: "周报", markdown: "正文" };

function setup() {
  vi.useFakeTimers();
  const doc = new DOMParser().parseFromString(`<html><body>
    <div><textarea id="title"></textarea> 0/20</div>
    <div id="js_editor_insertimage">图片</div>
    <div id="ueditor_0"><div class="ProseMirror" contenteditable="true"></div></div>
    </body></html>`, "text/html");
  Object.defineProperty(doc, "URL", {value: url});
  const box = (element: Element, width: number) => {
    Object.defineProperty(element, "getBoundingClientRect", {configurable:true, value:()=>({width, height:width ? 30 : 0})});
  };
  const title = doc.querySelector("textarea")!;
  const toolbar = doc.querySelector("#js_editor_insertimage")!;
  const body = doc.querySelector(".ProseMirror")!;
  const writes = vi.fn();
  body.addEventListener("input", writes);
  box(title, 500);
  box(body, 500);
  box(toolbar, 0);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("Event", BrowserEvent);
  vi.stubGlobal("chrome", {
    tabs: {get: async()=>({url})},
    scripting: {executeScript: async ({func, args = []}: {func: Function, args?: unknown[]}) => {
      const run = Function("return (" + func.toString() + ")")();
      return [{result: await run(...args)}];
    }}
  });
  const run = () => injectRich(7, payload, DEFAULT_SELECTOR_RULES.wechat, "wechat");
  const mount = () => {
    box(title, 0);
    title.parentElement!.insertAdjacentHTML("beforeend",
      '<div class="title-editor__input"><div class="ProseMirror" contenteditable="true"></div></div>');
    const visibleTitle = doc.querySelector(".title-editor__input .ProseMirror")!;
    box(visibleTitle, 500);
    return visibleTitle;
  };
  return {run, title, body, doc, writes, mount, showToolbar:()=>box(toolbar, 72)};
}

afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()});
describe("WeChat new article during slow initialization", () => {
  it("ignores the temporary title and waits for both the live title and toolbar, even past 20s", async()=>{
    const page = setup();
    const result = page.run();
    await vi.advanceTimersByTimeAsync(31000);
    expect(page.title.value).toBe("");
    expect(page.writes).not.toHaveBeenCalled();
    const live = page.mount();
    await vi.advanceTimersByTimeAsync(4000);
    expect(page.body.textContent).toBe("");
    page.showToolbar();
    await vi.runAllTimersAsync();
    expect(await result).toEqual({ok:true});
    expect(live.textContent).toBe(payload.title);
    expect(page.body.textContent).toBe(payload.markdown);
    expect(page.writes).toHaveBeenCalledTimes(1);
  });
  it("does not accept a temporary textarea even if the toolbar appears first", async()=>{
    const page = setup();
    page.showToolbar();
    const result = page.run();
    await vi.runAllTimersAsync();
    expect(page.title.value).toBe("");
    expect(page.writes).not.toHaveBeenCalled();
    expect(await result).toMatchObject({ok:false,reason:expect.stringContaining("未写入")});
  });
  it.each(["选择已有内容 已发表 草稿 历史图文素材","选择图片"])("dismisses only the empty initial picker %s",async label=>{
    const page=setup();
    page.doc.body.insertAdjacentHTML("beforeend",'<div class="weui-desktop-dialog">'+label+'<button class="weui-desktop-dialog__close-btn">取消</button></div>');
    const dialog=page.doc.querySelector(".weui-desktop-dialog")!;
    Object.defineProperty(dialog,"getBoundingClientRect",{value:()=>({width:400,height:300})});
    const click=vi.fn();
    dialog.querySelector("button")!.addEventListener("click",click);
    const result=page.run();
    await vi.advanceTimersByTimeAsync(4000);
    expect(click).toHaveBeenCalledTimes(label.startsWith("选择已有内容")?1:0);
    page.mount();page.showToolbar();
    await vi.runAllTimersAsync();
    await result;
  });
  it("preserves a draft restored during initialization", async()=>{
    const page = setup();
    const result = page.run();
    await vi.advanceTimersByTimeAsync(10000);
    const live = page.mount();
    live.textContent="已有标题";
    page.body.textContent="已有正文";
    page.showToolbar();
    await vi.runAllTimersAsync();
    expect(await result).toMatchObject({ok:false,reason:expect.stringContaining("已有内容")});
    expect(page.title.value).toBe("");
    expect(page.writes).not.toHaveBeenCalled();
    expect(page.body.textContent).toBe("已有正文");
  });
});
