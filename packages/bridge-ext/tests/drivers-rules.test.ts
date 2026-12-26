import {richEditor} from "./dom-fixture";
import { fillRichPage } from "../src/fillers/rich-text";
import { describe, expect, it, vi } from "vitest";
import { applyRuleDrivenDraft, openWechatArticle } from "../src/drivers/extended";
import { executeDriverFill } from "../src/drivers/registry";
import type { PlatformDriver } from "../src/drivers/types";
import { applyBilibiliDraft } from "../src/fillers/bilibili";
import { applyJuejinDraft } from "../src/fillers/juejin";
import { DEFAULT_SELECTOR_RULES, type SelectorRuleBundle } from "../src/rules/default-rules";
import { resolvePlatformRule } from "../src/rules/rule-store";

type FakeElement = {
  tagName: string;
  value: string;
  textContent: string;
  innerHTML: string;
  parentElement: null;
  dispatchEvent: ReturnType<typeof vi.fn>;
};

function fakeEl(tagName: string): FakeElement {
  return Object.assign(richEditor(), { tagName, value: "", textContent: "", parentElement: null, dispatchEvent: vi.fn() });
}

function fakeRoot(map: Record<string, FakeElement | null>): ParentNode {
  return {
    querySelector: (selector: string) => (map[selector] ?? null) as unknown as Element | null,
    querySelectorAll: () => [] as unknown as NodeListOf<Element>,
  } as unknown as ParentNode;
}

describe("hot-updatable selector rule resolution", () => {
  it("merges cloud selector overrides cleanly over bundled defaults", () => {
    const cloud: SelectorRuleBundle = {
      version: "2026.12.26",
      updatedAt: "2026-12-26T00:00:00Z",
      platforms: {
        wechat: {
          editorUrl: DEFAULT_SELECTOR_RULES.wechat.editorUrl,
          urlPatterns: DEFAULT_SELECTOR_RULES.wechat.urlPatterns,
          titleSelectors: ["#new-wechat-title"],
          bodySelectors: [".new-wechat-body"],
          missingReason: "updated missing reason",
        },
      },
    };
    const resolved = resolvePlatformRule("wechat", cloud);
    expect(resolved?.titleSelectors).toEqual(["#new-wechat-title"]);
    expect(resolved?.bodySelectors).toEqual([".new-wechat-body"]);
    expect(resolved?.missingReason).toBe("updated missing reason");

    const untouched = resolvePlatformRule("toutiao", cloud);
    expect(untouched?.titleSelectors).toEqual(DEFAULT_SELECTOR_RULES.toutiao.titleSelectors);
  });
});

describe("extended platform DOM fillers (WeChat / Weibo / Toutiao / Jike)", () => {
  it("fills WeChat editor with pre-rendered inline-CSS HTML without escaping", () => {
    const titleEl = fakeEl("INPUT");
    const bodyEl = fakeEl("DIV");
    const root = fakeRoot({
      "#title": titleEl,
      ".ProseMirror[contenteditable='true']": bodyEl,
    });
    const styledHtml = '<section style="color:#1e293b"><h1>标题</h1><p>正文</p></section>';
    const res = applyRuleDrivenDraft(
      { title: "我的公众号文章", markdown: "# 标题\n\n正文", html: styledHtml },
      DEFAULT_SELECTOR_RULES.wechat,
      root,
    );
    expect(res).toEqual({ ok: true });
    expect(titleEl.value).toBe("我的公众号文章");
    expect(bodyEl.innerHTML).toBe(styledHtml);
  });

  it("fills single-box composers for Weibo and Jike", () => {
    const weiboBox = fakeEl("TEXTAREA");
    const weiboRoot = fakeRoot({ "textarea.Form_input_3JT2Q": weiboBox });
    const weiboRes = applyRuleDrivenDraft(
      { title: "早安", markdown: "今天分享一个工具" },
      DEFAULT_SELECTOR_RULES.weibo,
      weiboRoot,
    );
    expect(weiboRes).toEqual({ ok: true });
    expect(weiboBox.value).toBe("早安\n\n今天分享一个工具");

    const jikeBox = fakeEl("TEXTAREA");
    const jikeRoot = fakeRoot({ "textarea[placeholder*='分享你的想法']": jikeBox });
    const jikeRes = applyRuleDrivenDraft(
      { title: "即刻动态", markdown: "本地优先发布闭环完成" },
      DEFAULT_SELECTOR_RULES.jike,
      jikeRoot,
    );
    expect(jikeRes).toEqual({ ok: true });
    expect(jikeBox.value).toContain("本地优先发布闭环完成");
  });

  it("writes raw Markdown via native CodeMirror.setValue for Juejin ByteMD", () => {
    const setValue = vi.fn();
    const titleEl = fakeEl("INPUT");
    const cmEl = { ...fakeEl("DIV"), CodeMirror: { setValue } };
    const root = {
      querySelector: (selector: string) =>
        (selector === ".title-input input" ? titleEl : selector === ".bytemd-editor .CodeMirror" ? cmEl : null) as unknown as Element | null,
      querySelectorAll: () => [] as unknown as NodeListOf<Element>,
    } as unknown as ParentNode;

    const md = "## 标题\n\n```ts\nconst x = 1;\n```";
    const res = applyJuejinDraft({ title: "掘金文章", markdown: md }, root);
    expect(res).toEqual({ ok: true });
    expect(titleEl.value).toBe("掘金文章");
    expect(setValue).toHaveBeenCalledWith(md);
    expect(cmEl.innerHTML).toBe("");
  });

  it("penetrates same-origin iframe for classic WeChat UEditor and pastes semantic HTML into Bilibili Quill", () => {
    const titleEl = fakeEl("INPUT");
    const iframeBody = fakeEl("BODY");
    const iframeDoc = {
      querySelector: (sel: string) => (sel === "#ueditor_0" ? iframeBody : null),
      querySelectorAll: () => [iframeBody],
    };
    const root = {
      querySelector: (sel: string) => (sel === "#title" ? titleEl : null),
      querySelectorAll: (sel: string) => (sel === "iframe" ? [{ contentDocument: iframeDoc }] : []),
    } as unknown as ParentNode;

    const styledHtml = '<section style="color:#222"><h2>微信标题</h2></section>';
    const wxRes = applyRuleDrivenDraft(
      { title: "公众号", markdown: "## 微信标题", html: styledHtml },
      DEFAULT_SELECTOR_RULES.wechat,
      root,
    );
    expect(wxRes).toEqual({ ok: true });
    expect(iframeBody.innerHTML).toBe(styledHtml);

    const dangerouslyPasteHTML = vi.fn();
    const biliTitle = fakeEl("TEXTAREA");
    const biliBody = { ...fakeEl("DIV"), __quill: { setText: vi.fn(), clipboard: { dangerouslyPasteHTML } } };
    const biliRoot = {
      querySelector: (sel: string) =>
        (sel === "textarea[placeholder*='请输入标题']" ? biliTitle : sel === ".ql-editor" ? biliBody : null) as unknown as Element | null,
      querySelectorAll: () => [] as unknown as NodeListOf<Element>,
    } as unknown as ParentNode;

    const biliRes = applyBilibiliDraft({ title: "B站专栏", markdown: "## 小节", html: "<h2>小节</h2>" }, biliRoot);
    expect(biliRes).toEqual({ ok: true });
    expect(dangerouslyPasteHTML).toHaveBeenCalledWith("<h2>小节</h2>");
  });
});

describe("dual-engine PlatformDriver dispatch", () => {
  it("uses Engine A (silent Web API) when it succeeds and falls back to Engine B (DOM) when API fails", async () => {
    const domSpy = vi.fn(async () => ({ platform: "zhihu", ok: true as const, tabId: 9, engine: "dom" as const }));
    const apiOkDriver: PlatformDriver = {
      id: "zhihu",
      saveDraftViaApi: vi.fn(async () => ({ ok: true as const })),
      fillViaDom: domSpy,
    };
    const r1 = await executeDriverFill("zhihu", { title: "T", markdown: "M" }, true, null, { zhihu: apiOkDriver });
    expect(r1).toEqual({ platform: "zhihu", ok: true, engine: "api" });
    expect(domSpy).not.toHaveBeenCalled();

    const apiFailDriver: PlatformDriver = {
      id: "zhihu",
      saveDraftViaApi: vi.fn(async () => ({ ok: false as const, reason: "cookie expired" })),
      fillViaDom: domSpy,
    };
    const r2 = await executeDriverFill("zhihu", { title: "T", markdown: "M" }, true, null, { zhihu: apiFailDriver });
    expect(r2).toEqual({ platform: "zhihu", ok: true, tabId: 9, engine: "dom" });
    expect(domSpy).toHaveBeenCalledTimes(1);
  });
});

it("creates a separate WeChat article from list and existing draft tabs", async () => {
  const base = "https://mp.weixin.qq.com/cgi-bin/appmsg?";
  const tabs = {
    query: async () => [{ url: base + "action=list_card&token=123" },
      { url: base + "action=edit&type=77&appmsgid=99&token=123" }],
    create: vi.fn(async () => ({ id: 5 })),
  };
  expect(await openWechatArticle(tabs as any)).toBe(5);
  const url = new URL((tabs.create.mock.calls[0] as any)[0].url);
  expect(url.origin).toBe("https://mp.weixin.qq.com");
  expect(url.searchParams.has("appmsgid")).toBe(false);
  expect(url.searchParams.get("token")).toBe("123");
  expect(url.searchParams.get("isNew")).toBe("1");
  expect(url.searchParams.get("type")).toBe("10");
});

it.each(["&appmsgid=99", ""])("never writes to existing WeChat content %s", extra => {
  vi.stubGlobal("document", { URL: "https://mp.weixin.qq.com/cgi-bin/appmsg?action=edit&isNew=1&type=10" + extra });
  try {
    const title = fakeEl("INPUT");
    title.value = "保留原稿";
    const body = fakeEl("DIV");
    const result = fillRichPage({
      payload: { title: "test", markdown: "body" },
      selectors: { ...DEFAULT_SELECTOR_RULES.wechat, freshArticle: true },
    }, fakeRoot({ "#title": title, "#ueditor_0": body }));
    expect(result.ok).toBe(false);
    expect(title.value).toBe("保留原稿");
    expect(body.dispatchEvent).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

describe("WeChat new article with a ProseMirror placeholder", () => {
  const hint = "从这里开始写正文";
  const widget = ".editor_content_placeholder.ProseMirror-widget[contenteditable='false']";
  async function run(text = "", media = false, placeholder = true, ignorePaste = false) {
    const title = { ...fakeEl("TEXTAREA"), querySelector: () => null };
    const body = {
      ...fakeEl("DIV"),
      querySelector: (s: string) => s.includes("img") && media ? {} : null,
      get textContent() { return (placeholder ? hint : "") + text; },
      cloneNode: () => {
        const copy = {
          textContent: body.textContent,
          querySelectorAll: (s: string) => s === widget && placeholder
            ? [{ remove() { copy.textContent = text; } }] : [],
        };
        return copy;
      },
      replaceChildren(...nodes: Node[]) {
        const value = nodes.map(n=>n.textContent).join("");
        if (!ignorePaste) text = value.replace(/<[^>]+>/g, "");
      },
    };
    vi.stubGlobal("document", { URL: "https://mp.weixin.qq.com/cgi-bin/appmsg?action=edit&isNew=1&type=10" });
    try {
      const isolated = Function("return (" + fillRichPage.toString() + ")")();
      vi.useFakeTimers();
      const pending = isolated({
        payload: { title: "test", markdown: "body" },
        selectors: { ...DEFAULT_SELECTOR_RULES.wechat, freshArticle: true },
      }, fakeRoot({ "#title": title, ".ProseMirror[contenteditable='true']": body }));
      await vi.runAllTimersAsync();
      return { result: await pending, title: title.value, text };
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  }
  it("fills the empty editor even though the widget has text", async () => {
    expect(await run()).toEqual({ result: { ok: true }, title: "test", text: "body" });
  });
  it("protects actual text, including the literal hint, and media-only drafts", async () => {
    for (const check of await Promise.all([run(hint, false, false), run("原稿"), run("", true)])) {
      expect(check.result.ok).toBe(false);
      expect(check.title).toBe("");
    }
  });
  it("does not count the placeholder as a successful write", async () => {
    expect((await run("", false, true, true)).result.reason).toContain("读回失败");
  });
});

describe("WeChat without an open backend", () => {
  it("opens the official home once and waits for the backend redirect", async () => {
    vi.useFakeTimers();
    try {
      const query = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 1, url: "https://mp.weixin.qq.com/" }])
        .mockResolvedValue([{ id: 1, url: "https://mp.weixin.qq.com/cgi-bin/home?token=123" }]);
      const create = vi.fn().mockResolvedValueOnce({ id: 1 }).mockResolvedValueOnce({ id: 2 });
      const pending = openWechatArticle({ query, create } as any);
      const check = expect(pending).resolves.toBe(2);
      await vi.advanceTimersByTimeAsync(12000);
      await check;
      expect(create).toHaveBeenCalledTimes(2);
      expect(create).toHaveBeenNthCalledWith(1, { url: "https://mp.weixin.qq.com/", active: true });
      expect(create.mock.calls[1][0].url).toContain("isNew=1");
    } finally { vi.useRealTimers(); }
  });

  it("leaves the existing login tab active without creating an article", async () => {
    vi.useFakeTimers();
    try {
      const update = vi.fn();
      const create = vi.fn();
      const query = async () => [{ id: 4, url: "https://mp.weixin.qq.com/" }];
      const check = expect(openWechatArticle({ query, update, create } as any)).rejects.toThrow("未检测到公众号后台会话");
      await vi.advanceTimersByTimeAsync(12000);
      await check;
      expect(update).toHaveBeenCalledWith(4, { active: true });
      expect(create).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });
});

describe("WeChat readback after paste", () => {
  async function simulate(mode: "remount" | "rollback" | "wrong title" | "partial") {
    vi.useFakeTimers();
    vi.stubGlobal("document", { URL: "https://mp.weixin.qq.com/cgi-bin/appmsg?action=edit&isNew=1&type=10" });
    const title = fakeEl("TEXTAREA");
    let writes = 0;
    const makeBody = (text: string) => ({
      ...fakeEl("DIV"),
      cloneNode: () => ({ textContent: text, querySelectorAll: () => [] }),
      replaceChildren(...nodes: Node[]) {
        const value = nodes.map(n=>n.textContent).join("");
        writes++;
        if (mode === "rollback") text = "开头正文结尾";
        setTimeout(() => { current = makeBody(mode === "rollback" ? "" : mode === "partial" ? "开头" : "开头正文结尾"); }, 300);
        if (mode === "wrong title") title.value = "其他标题";
      },
    });
    let current = makeBody("");
    const root = {
      querySelector: (s: string) => s === "#title" ? title : s === "#ueditor_0" ? current : null,
      querySelectorAll: () => [],
    };
    try {
      const isolated = Function("return (" + fillRichPage.toString() + ")")();
      const pending = isolated({
        payload: { title: "测试 标题", markdown: "开头正文结尾" },
        selectors: { ...DEFAULT_SELECTOR_RULES.wechat, freshArticle: true },
      }, root);
      await vi.runAllTimersAsync();
      const result = await pending;
      expect(writes).toBe(1);
      return result;
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  }
  it("finds the replacement node without a second paste", async () => {
    expect(await simulate("remount")).toEqual({ ok: true });
  });
  it.each(["rollback", "wrong title", "partial"] as const)("rejects %s", async mode => {
    expect((await simulate(mode)).ok).toBe(false);
  });
});

describe("Jike Lexical composer", () => {
  it.each(["accept", "rollback", "occupied"])("focuses before one paste and verifies %s", async mode => {
    vi.useFakeTimers();
    let value = mode === "occupied" ? "保留原文" : "";
    let focused = false;
    let pastes = 0;
    vi.stubGlobal("DataTransfer", class { text = ""; setData(type: string, text: string) { if (type === "text/plain") this.text = text; } });
    vi.stubGlobal("ClipboardEvent", class { constructor(public type: string, opts: object) { Object.assign(this, opts); } });
    const box = {
      tagName: "DIV", get innerText() { return value; },
      matches: () => true, focus() { focused = true; },
      dispatchEvent(e: any) {
        if (e.type !== "paste") return;
        pastes++;
        if (focused) value = e.clipboardData.text;
        if (mode === "rollback") setTimeout(() => { value = ""; }, 250);
      },
    };
    const root = { querySelector: () => box, querySelectorAll: () => [] };
    try {
      const isolated = Function("return (" + fillRichPage.toString() + ")")();
      const pending = isolated({ payload: { title: "标题", markdown: "内容" }, selectors: DEFAULT_SELECTOR_RULES.jike }, root);
      await vi.runAllTimersAsync();
      expect((await pending).ok).toBe(mode === "accept");
      expect(pastes).toBe(mode === "occupied" ? 0 : 1);
      if (mode === "occupied") expect(value).toBe("保留原文");
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});

it("prefers the blank Weibo modal and leaves the home composer unchanged", async () => {
  vi.useFakeTimers();
  try {
    const home = fakeEl("TEXTAREA");
    home.value = "原有草稿";
    const modal = fakeEl("TEXTAREA");
    const root = fakeRoot({ "textarea[placeholder*='有什么新鲜事']": home,
      ".woo-modal-main .wbpro-layer textarea[placeholder*='有什么新鲜事']": modal });
    const pending = fillRichPage({ payload: { title: "标题", markdown: "正文\n\n#效率工具#" },
      selectors: { ...DEFAULT_SELECTOR_RULES.weibo, loginLabel: "微博" } }, root);
    await vi.runAllTimersAsync();
    expect(await pending).toEqual({ ok: true });
    expect(modal.value).toBe("标题\n\n正文\n\n#效率工具#");
    expect(home.value).toBe("原有草稿");
  } finally { vi.useRealTimers(); }
});

it("restores the backend with only stale article tabs, never using them as a session source", async () => {
  vi.useFakeTimers();
  const article={id:1,url:"https://mp.weixin.qq.com/cgi-bin/appmsg?action=edit&token=111"};
  const home={id:2,url:"https://mp.weixin.qq.com/cgi-bin/home?token=222"};
  const query=vi.fn().mockResolvedValueOnce([article]).mockResolvedValue([article,home]);
  const create=vi.fn().mockResolvedValueOnce({id:2}).mockResolvedValueOnce({id:3});
  try {
    const result=openWechatArticle({query,create} as any);
    await vi.runAllTimersAsync();
    expect(await result).toBe(3);
    expect(create.mock.calls[0][0].url).toBe("https://mp.weixin.qq.com/");
    expect(new URL(create.mock.calls[1][0].url).searchParams.get("token")).toBe("222");
  }finally {vi.useRealTimers()}
});

it("never reports full success when WeChat has not accepted a requested illustration", async () => {
 const article = {title:"演示",markdown:"body",images:[{name:"chart.png",mime:"image/png",data:"aQ=="}]};
 const title = { ...fakeEl("TEXTAREA"), querySelector: () => null };
 const body={...fakeEl("DIV"),isContentEditable:true,querySelector:()=>null,cloneNode:()=>({textContent:body.textContent,querySelectorAll:()=>[]}),replaceChildren(...nodes:Node[]){body.textContent=nodes.map(n=>n.textContent).join("");}};
 vi.stubGlobal("document",{URL:"https://mp.weixin.qq.com/cgi-bin/appmsg?action=edit&isNew=1&type=10"});
 vi.useFakeTimers();
 try{
 const isolated=Function("return (" + fillRichPage.toString() + ")")();
 const result=isolated({payload:article,selectors:{...DEFAULT_SELECTOR_RULES.wechat,freshArticle:true}},fakeRoot({"#title":title,".ProseMirror[contenteditable='true']":body}));
 await vi.runAllTimersAsync();
 expect(await result).toMatchObject({ok:false,reason:expect.stringContaining("勿重复分发")});
 expect(body.textContent).toBe("body");
 }finally{vi.useRealTimers();vi.unstubAllGlobals();}
});

describe("WeChat visible title and stable editor model",()=>{
 const liveTitle=".title-editor__input .ProseMirror[contenteditable='true']";
 async function simulate(counter:string, clearAfter=0, initial="", noOverlay=false){
  const legacy={...fakeEl("TEXTAREA"),getBoundingClientRect:()=>({width:600,height:0}),querySelector:()=>null};
  const editor=(text:string)=>{
   const node={...fakeEl("DIV"),textContent:text,querySelector:()=>null,getBoundingClientRect:()=>({width:580,height:32}),
    cloneNode:():{textContent:string;querySelectorAll:()=>never[]}=>({textContent:node.textContent,querySelectorAll:()=>[]}),
    replaceChildren(...nodes:Node[]){node.textContent=nodes.map(n=>n.textContent).join("");}};
   return node;
  };
  const visible=editor(initial),body=editor("");
  const root=fakeRoot({"textarea#title":legacy,[liveTitle]:noOverlay?null:visible,"#ueditor_0 .ProseMirror[contenteditable=true]":body,"#word_count_container .js_word_count":{...fakeEl("SPAN"),textContent:counter}});
  vi.stubGlobal("document",{URL:"https://mp.weixin.qq.com/cgi-bin/appmsg?action=edit&isNew=1&type=10"});
  vi.useFakeTimers();
  try{
   const isolated=Function("return ("+fillRichPage.toString()+")")();
   const pending=isolated({payload:{title:"标题",markdown:"周报正文"},selectors:{...DEFAULT_SELECTOR_RULES.wechat,freshArticle:true}},root);
   if(clearAfter)setTimeout(()=>{body.textContent="";visible.textContent=""},clearAfter);
   await vi.runAllTimersAsync();
   return {result:await pending,legacy:legacy.value,visible:visible.textContent,body:body.textContent};
  }finally{vi.useRealTimers();vi.unstubAllGlobals()}
 }
 it("ignores the zero-height legacy textarea, even if the active title has content",async()=>{
   expect(await simulate("4")).toMatchObject({result:{ok:true},legacy:"",visible:"标题",body:"周报正文"});
   expect(await simulate("0",0,"已有稿")).toMatchObject({result:{ok:false},legacy:"",visible:"已有稿",body:""});
   expect(await simulate("0",0,"",true)).toMatchObject({result:{ok:false},legacy:"",body:""});
 });
 it("waits for the public word counter and catches late resets",async()=>{
   expect((await simulate("0")).result.ok).toBe(false);
   expect((await simulate("4",1350)).result.ok).toBe(false);
 });
});

it("checks the actual title counter after focus and blur without rewriting the draft",async()=>{
  async function run(value:string){
    const counter={textContent:"0/20"};
    const title={...fakeEl("TEXTAREA"),querySelector:()=>null,focus:vi.fn(),blur:vi.fn(()=>{counter.textContent=value})};
    Object.assign(title,{parentElement:counter});
    const body={...fakeEl("DIV"),querySelector:()=>null,
      cloneNode:():{textContent:string;querySelectorAll:()=>never[]}=>({textContent:body.textContent,querySelectorAll:()=>[]}),
      replaceChildren(...nodes:Node[]){body.textContent=nodes.map(n=>n.textContent).join("");}};
    vi.stubGlobal("document",{URL:"https://mp.weixin.qq.com/cgi-bin/appmsg?action=edit&isNew=1&type=10"});
    vi.useFakeTimers();
    try{
      const isolated=Function("return ("+fillRichPage.toString()+")")();
      const pending=isolated({payload:{title:"周报标题",markdown:"四张图"},selectors:{...DEFAULT_SELECTOR_RULES.wechat,freshArticle:true}},
         fakeRoot({"textarea#title":title,"#ueditor_0 .ProseMirror[contenteditable=true]":body}));
      await vi.runAllTimersAsync();
      const result=await pending;
      expect(title.focus).toHaveBeenCalledOnce();
      expect(title.blur).toHaveBeenCalledOnce();
      expect(body.textContent).toBe("四张图");
      return result;
    }finally{vi.useRealTimers();vi.unstubAllGlobals();}
  }
  expect((await run("14/20")).ok).toBe(true);
  expect((await run("24/20")).reason).toContain("24/20");
  expect((await run("0/20")).reason).toContain("计数");
  expect((await run("40/64")).ok).toBe(true);
});
