import { describe, expect, it } from "vitest";
import { humanTitle, shapeDraft, weightedLength, formatWeiboHashtags, publishDraft } from "../src/publish-body";
import { renderCardSvg,splitMarkdownToCards, XHS_CARD_THEMES } from "../src/renderers/xhs-cards";
import { renderWechatHtml, WECHAT_THEMES } from "../src/renderers/wechat-html";
import { buildOutbox } from "../src/outbox";
import { draftToPush } from "../src/status";
import { previewRows } from "../src/preview";

const url="https://gaozhou-809.pages.dev/";
const release="# 稿舟免费版来了\n\n写完一篇周报，就能预览四张卡片。";
const social=["x","weibo","xiaohongshu"] as const;
describe("0.7 platform typography",()=>{
 it("picks the note title before a section name, ignores fenced examples and removes an indented leading H1",()=>{
   expect(humanTitle("~~~sh\n# 注释\n~~~\n## 摘要\n# 正式标题","文件名")).toBe("正式标题");
   expect(publishDraft("wechat","  # 稿舟 ##\n\n正文\n\n## 第一节")).toEqual({title:"稿舟",markdown:"正文\n\n## 第一节\n"});
 });
 it.each(WECHAT_THEMES)("protects code, deduplicates reference URLs and wraps long lines in $id",({id})=>{
   const note=release+"\n\n[下载](https://example.org/a?x=1&y=2) 和 [教程](https://example.org/a?x=1&y=2)\n\n`a**b** [手册](https://example.org/t)`\n\n~~~ts\n    const t = '<&>';\n~~~";
   const html=renderWechatHtml(note,id,"稿舟免费版来了");
   expect(html).not.toContain("&amp;amp;");
   expect(html.match(/https:\/\/example.org\/a\?/g)).toHaveLength(1);
   expect(html).toContain("a**b** [手册](https://example.org/t)");
   expect(html).toContain("white-space:pre-wrap");
   expect(html).toContain("overflow-wrap:anywhere");
   expect(html).toContain("    const t = '&lt;&amp;&gt;';");
   expect(html).not.toContain("~~~");
 });
 it("does not print vault attachment paths as WeChat captions",()=>{
   const html=renderWechatHtml("正文\n\n![实测卡片](private/folder/01.png)\n\n下一段");
   expect(html).not.toContain("private/folder");
   expect(html).toContain("下一段");
 });
 it.each(social)("keeps the last link and topics after clamping a long %s draft; ignores local file syntax",platform=>{
   const body="开头很短。\n\n"+"另一句完整的话。".repeat(340)+"\n\n"+url+"\n\n#Obsidian #写作\n\n![图](img/01.png)";
   const item=shapeDraft(platform,"稿舟",body);
   expect(item.markdown).toContain(url);
   expect(item.markdown.trimEnd()).toMatch(platform==="weibo"?/#Obsidian# #写作#$/:/#Obsidian #写作$/);
   expect(item.markdown).not.toContain("![");
   const draft=buildOutbox("sample",body,"稿舟",{},[platform])[platform]!;
   const sent=draftToPush(platform,draft);
   expect(sent.imagePaths).toEqual(["img/01.png"]);
   expect(sent.markdown).toBe(item.markdown);
   if(platform==="x")expect(weightedLength("稿舟\n\n"+sent.markdown)).toBeLessThanOrEqual(280);
 });
 it("counts punctuation outside X links, keeps a CJK ending and counts the same text as the composer",()=>{
   expect(weightedLength(url+"，试试。")).toBe(31);
   const row=previewRows(release+"\n\n"+url+"\n\n![图](a.png)","测试",["x"])[0]!;
   expect(row.chars).toBe(weightedLength(row.title+"\n\n"+row.markdown.trimEnd()));
 });
 it("avoids inventing topics in URLs, hashtags, and code and preserves distinct numbered steps",()=>{
   expect(formatWeiboHashtags("去看 https://x.test/#tag #Obsidian #原有#")).toBe("去看 https://x.test/#tag #Obsidian# #原有#");
   expect(formatWeiboHashtags("#"+"编".repeat(27))).toBe("#"+"编".repeat(27));
   const s=shapeDraft("weibo","标题","1. 登录\n2. 查看\n\n```py\n#comment\n```\n\n#Obsidian #Obsidian #笔记");
   expect(s.markdown).toBe("1. 登录\n2. 查看\n\n#comment\n\n#Obsidian# #笔记#\n");
 });
 it("does not count media paths against a Weibo or Xiaohongshu caption",()=>{
   for(const p of ["weibo","xiaohongshu"] as const){
     const text="![展示图](images/"+"a".repeat(300)+".png)\n\n"+"文".repeat(940)+"。";
     const source=buildOutbox("article",text,"标题",{},[p])[p]!;
     const sent=draftToPush(p,source);
     expect(sent.markdown.trim()).toBe("文".repeat(940)+"。");
     expect(sent.imagePaths).toHaveLength(1);
   }
 });
 it("combines trailing topic-only text with the cover instead of creating a near-empty slide",()=>{
   const pages=splitMarkdownToCards(release+"\n\n## 代码示例\n```js\nconst hello = 1\n```\n\n#Obsidian #笔记","标题");
   expect(pages[0]?.tags).toEqual(["#Obsidian","#笔记"]);
   expect(pages.filter(s=>s.kind==="body" && s.paragraphs.every(p=>p.startsWith("#")))).toHaveLength(0);
   expect(pages.filter(s=>!!s.code)).toHaveLength(1);
 });
 it("balances small and dense cards, using consistent type on all five themes",()=>{
   const slides=splitMarkdownToCards("# 笔记\n\n## 试一试\n- 写下一个问题\n- 列出两条证据\n\n## 示例\n```txt\n  line 1\n    line 2\n```","file");
   for(const theme of XHS_CARD_THEMES){
    const svg=slides.map(s=>renderCardSvg(s,theme.id)).join("");
    expect(svg).toContain('data-role="bullet"');
    expect(svg).toContain('data-role="code-gutter"');
    expect(svg).toContain('xml:space="preserve"');
    expect(svg).not.toContain("undefined");
   }
 });
});
it("matches the observed Xiaohongshu counter for line breaks and emoji",()=>{
 const text="第一段 👀\n\n下一段\n#Obsidian";
 const [row]=previewRows("# 真实标题\n\n"+text,"主题",["xiaohongshu"]);
 expect(row!.chars).toBe(text.replace(/\n/g,"").length);
});
it("does not count wiki attachment markup as part of a social preview",()=>{
 const [row]=previewRows("# 笔记\n\n这段要保留\n\n![[配图.jpg|600]]","主题",["weibo"]);
 expect(row!.markdown).toBe("这段要保留\n");
});
