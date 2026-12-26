import { describe, expect, it } from "vitest";
import { PLATFORM_META, platformMeta } from "../src/platforms";
import { formatWeiboHashtags, truncateWeighted, weightedLength } from "../src/publish-body";
import { renderSemanticHtml } from "../src/renderers/rich-html";
import { renderCardSvg, splitMarkdownToCards, wrapDisplayLines, XHS_CARD_THEMES } from "../src/renderers/xhs-cards";
import { renderWechatHtml, WECHAT_THEMES } from "../src/renderers/wechat-html";

describe("Xiaohongshu 3:4 card renderer", () => {
  it("wraps mixed CJK and English text smoothly within display-unit budget", () => {
    const lines = wrapDisplayLines("Obsidian 笔记一键生成小红书3:4视觉卡片", 16);
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(lines.join("")).toContain("小红书");
  });

  it("splits a markdown note by ## headings into cover + content slides and renders 1080x1440 SVG", () => {
    const note = [
      "---",
      "title: 效率工具推荐",
      "---",
      "",
      "# 效率工具推荐",
      "",
      "这是一篇纯文字笔记，也能直接发小红书。#效率 #Obsidian",
      "",
      "## 第一步：本地写作",
      "",
      "- 在 Obsidian 专注写内容",
      "- 不受平台格式绑架",
      "",
      "## 第二步：一键分发",
      "",
      "自动生成 3:4 卡片图并上传。",
    ].join("\n");

    const slides = splitMarkdownToCards(note, "demo");
    expect(slides.length).toBe(4);
    expect(slides[0]?.kind).toBe("cover");
    expect(slides[0]?.heading).toBe("效率工具推荐");
    expect(slides[0]?.tags).toEqual(["#效率", "#Obsidian"]);
    expect(slides[2]?.heading).toBe("第一步：本地写作");
    expect(slides[3]?.heading).toBe("第二步：一键分发");

    const svg = renderCardSvg(slides[0]!, "obsidian-dark", "@LuoPublish");
    expect(svg).toContain('width="1080" height="1440"');
    expect(svg).toContain("效率工具推荐");
    expect(svg).toContain("01 / 04");
    expect(svg).toContain("@LuoPublish");
    expect(XHS_CARD_THEMES.some((t) => t.tier === "free")).toBe(true);
    expect(XHS_CARD_THEMES.some((t) => t.tier === "pro")).toBe(true);
  });
});

describe("WeChat inline-CSS theme renderer", () => {
  it("renders headings, callouts, code blocks, and external link footnotes with inline styles", () => {
    const md = [
      "## 核心架构",
      "",
      "访问 [Obsidian 官网](https://obsidian.md) 了解更多，支持 **加粗** 与 `requestUrl`。",
      "",
      "> [!TIP] 最佳实践",
      "> 永远优先保存在草稿箱。",
      "",
      "```ts",
      "const ok = a < b && c > d;",
      "```",
    ].join("\n");

    const html = renderWechatHtml(md, "indigo-tech");
    expect(html).toContain("<h2 style=");
    expect(html).toContain("最佳实践");
    expect(html).toContain("参考链接");
    expect(html).toContain("[1] Obsidian 官网: https://obsidian.md");
    expect(html).toContain("const ok = a &lt; b &amp;&amp; c &gt; d;");
    expect(html).not.toContain("<script");
    expect(WECHAT_THEMES).toHaveLength(3);
  });
});

describe("Semantic HTML renderer and per-platform formatting rules", () => {
  it("converts markdown to clean semantic HTML for Zhihu, Bilibili, and Toutiao", () => {
    const md = "## 标题\n\n支持 **加粗** 与 [链接](https://obsidian.md)\n\n```js\nconsole.log(1 < 2);\n```\n\n- 要点一\n- 要点二";
    const html = renderSemanticHtml(md);
    expect(html).toContain("<h2>标题</h2>");
    expect(html).toContain("<strong>加粗</strong>");
    expect(html).toContain('<a href="https://obsidian.md"');
    expect(html).toContain('<pre><code class="language-js">console.log(1 &lt; 2);</code></pre>');
    expect(html).toContain("<ul><li>要点一</li><li>要点二</li></ul>");
  });

  it("counts HTTP(S) URLs as 23 weighted chars for X and formats Weibo #hashtags#", () => {
    const longUrl = "https://example.org/very/long/path/with/many/segments/that/exceeds/sixty/characters";
    expect(weightedLength(longUrl)).toBe(23);
    expect(weightedLength(`看这个 ${longUrl}`)).toBe(2 + 2 + 2 + 1 + 23);
    expect(truncateWeighted(`前缀 ${longUrl}`, 20).text).toBe("前缀");

    expect(formatWeiboHashtags("分享笔记 #Obsidian #效率工具 #已闭合#")).toBe(
      "分享笔记 #Obsidian# #效率工具# #已闭合#",
    );
  });

  it("configures per-platform image limits (X=4, Xiaohongshu/Weibo/Jike=9) and manual checklists", () => {
    expect(platformMeta("x").maxImages).toBe(4);
    expect(platformMeta("xiaohongshu").maxImages).toBe(9);
    expect(platformMeta("weibo").maxImages).toBe(9);
    expect(platformMeta("jike").maxImages).toBe(9);
    for (const meta of PLATFORM_META) {
      expect(meta.manualSteps.length).toBeGreaterThan(0);
      expect(meta.manualStepsEn.length).toBeGreaterThan(0);
    }
  });
});

it("renders code slides, strips callout syntax and paginates a long single paragraph", () => {
  const slides = splitMarkdownToCards("# 演示\n\n> [!TIP] 说明\n\n## 代码\n\x60\x60\x60ts\nfunction greet() {\n  return 1;\n}\n\x60\x60\x60\n\n## 长文\n" + "长".repeat(420) + "全文结束", "标题", 9);
  const text = slides.map(s => s.paragraphs.join("")).join("");
  expect(text).not.toContain("[!TIP]");
  expect(text).toContain("function greet()");
  expect(slides.every(s => s.paragraphs.length)).toBe(true);
  expect(slides.map(s => renderCardSvg(s)).join("")).toContain("全文结束");
});

it("keeps English words together when the next word fits a fresh line", () => {
  expect(wrapDisplayLines("function greet(name: string): string {", 34)).toEqual(["function greet(name: string):", "string {"]);
});

it("keeps all five card themes and three article themes readable with code and long links", () => {
  const doc = "# 标题\n\n> [!TIP] 提示\n> 一句话\n\n## 示例\n\n\x60\x60\x60ts\nconst n = 2;\n\x60\x60\x60\n\n- 列表一\n- 列表二\n\n[链接](https://example.org/very-long-url)";
  const slides = splitMarkdownToCards(doc,"标题",9);
  for(const theme of XHS_CARD_THEMES){
    const svg=slides.map(slide=>renderCardSvg(slide,theme.id)).join("");
    expect(svg.replace(/<[^>]+>/g, "")).toContain("const n = 2;");
    expect(svg).toContain("列表二");
    expect(svg).not.toContain("[!TIP]");
    expect(svg).toContain(theme.surface);
  }
  for(const theme of ["clean-classic","indigo-tech","editorial-serif"] as const){
    const html = renderWechatHtml(doc,theme,"标题");
    expect(html).toContain("<pre");
    expect(html).toContain("const n = 2;");
    expect(html).toContain("列表二");
    expect(html).toContain("https://example.org/very-long-url");
    expect(html).not.toContain("[!TIP]");
  }
});

describe("phone card typography", () => {
  it("keeps code indentation, blank lines, syntax and line numbers on dedicated pages", () => {
    const note = "# 手记\n\n## 例子\n\n说明文字\n\n\x60\x60\x60ts\nfunction demo() {\n\treturn 1 < 2;\n\n}\n\x60\x60\x60\n\n下一段";
    const slides = splitMarkdownToCards(note, "手记", 9);
    const code = slides.find(s => s.code);
    expect(code?.code?.language).toBe("ts");
    expect(code?.paragraphs).toEqual(["function demo() {", "  return 1 < 2;", "", "}"]);
    const svg = renderCardSvg(code!);
    expect(svg).toContain("Consolas");
    expect(svg).toContain("xml:space=\"preserve\"");
    expect(svg.replace(/<[^>]+>/g, "")).toContain("return 1 &lt; 2;");
    expect(slides.at(-1)?.paragraphs).toContain("下一段");
  });
  it("paginates long code with continuous numbers and avoids turning comments into tags", () => {
    const code = Array.from({length:22}, (_,i) => "#note"+i).join("\n");
    const pages = splitMarkdownToCards("# Python\n\n\x60\x60\x60python\n"+code+"\n\x60\x60\x60", "Python", 9);
    expect(pages[0]?.tags).toEqual([]);
    expect(pages[0]?.paragraphs).toEqual([]);
    expect(pages.filter(p=>p.code).flatMap(p=>p.paragraphs).join("\n")).toBe(code);
    expect(pages[2]?.code?.start).toBe(pages[1]!.paragraphs.length + 1);
  });
  it("scales short text up, with a separate heading and bounded body region", () => {
    const base = {kind:"body" as const,index:2,total:3,heading:"简短标题",tags:[]};
    const size = (text:string) => Number(renderCardSvg({...base,paragraphs:[text]}).match(/data-role="body"[^>]*font-size="(\d+)"/)?.[1]);
    expect(size("一行短文")).toBeGreaterThan(size("长段落".repeat(50)));
    expect(size("一行短文")).toBeGreaterThanOrEqual(48);
  });
});

it("does not strand one punctuation mark on an excerpt line", () => {
  const slide = {index:1,total:1,kind:"cover" as const,heading:"卡片",paragraphs:["这是一段导语：验证加粗 重点文字、行内代码 requestUrl() 以及超长链接计数 obsidian.md 。"],tags:[]};
  expect(renderCardSvg(slide)).not.toContain(">。</text>");
});

it("preserves long source rows when wrapping and marks only a capped final slide", () => {
  const source = "const 名字 = " + "AbCd".repeat(18) + ";";
  const note = "# 多页\n\n~~~ts\n" + source + "\n" + "return 7;\n".repeat(20) + "~~~";
  const all = splitMarkdownToCards(note, "测试");
  expect(all[1]?.paragraphs.slice(0,3).join("")).toBe(source);
  expect(all[1]?.code?.numbers.slice(0,3)).toEqual([1,1,1]);
  expect(all.some(s=>s.truncated)).toBe(false);
  const capped = splitMarkdownToCards(note, "测试", 2);
  expect(capped[1]?.truncated).toBe(true);
  expect(renderCardSvg(capped[1]!)).toContain("未完");
});

it("never draws text below the content region for dense cards in any theme", () => {
  const note = "# 标题很长".repeat(7)+"\n\n## "+"标题".repeat(28)+"\n"+"内容".repeat(340)+"\n\n\x60\x60\x60js\n"+"  return 123;\n".repeat(25)+"\x60\x60\x60";
  for (const page of splitMarkdownToCards(note, "密集测试", 9)) {
    for (const theme of XHS_CARD_THEMES) {
      const svg=renderCardSvg(page,theme.id);
      const labels=[...svg.matchAll(/data-role="(?:heading|code|body|lead|title)"[^>]*? y="(\d+)"/g)];
      expect(labels.length).toBeGreaterThan(0);
      for(const m of labels) expect(Number(m[1])).toBeLessThan(1280);
    }
  }
});

it("advances past emphasis and literal rule prefixes in both article renderers", () => {
  const md = "***开头强调***\n\n---不是分割线\n\n___强调___\n\n---\n\n结尾";
  for (const html of [renderSemanticHtml(md),renderWechatHtml(md)]) {
    expect(html).toContain("开头强调");
    expect(html).toContain("不是分割线");
    expect(html.match(/<hr/g)).toHaveLength(1);
    expect(html).toContain("结尾");
  }
});
