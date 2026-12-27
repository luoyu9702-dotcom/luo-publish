import { describe, expect, it, vi } from "vitest";
import { titleCover } from "../src/draft-tools";

const clusters = new Intl.Segmenter("zh-CN", { granularity: "grapheme" });
function width(text: string, size: number) {
  return Array.from(clusters.segment(text), ({ segment }) =>
    size * (segment === " " ? 0.28 : /^[\x21-\x7e]$/.test(segment) ? 0.60 : 1)
  ).reduce((a, b) => a + b, 0);
}

// Exercise the drawing path with both the font and the width a real canvas would use.
function draw(title: string) {
  const lines: string[] = [];
  const sizes: number[] = [];
  const context = {
    font: "",
    beginPath() {}, lineTo() {}, closePath() {}, fill() {}, fillRect() {},
    measureText(s: string) {
      return { width: width(s, Number(/(\d+)px/.exec(this.font)?.[1])) };
    },
    fillText(s: string, x: number, y: number) {
      if (y <= 112) return;
      lines.push(s);
      const size = Number(/(\d+)px/.exec(this.font)?.[1]);
      sizes.push(size);
      expect(x + width(s, size)).toBeLessThanOrEqual(939);
      expect(y).toBeLessThan(508);
      expect(y - size).toBeGreaterThan(116);
    },
  };
  const canvas = { getContext: () => context, toDataURL: () => "data:image/jpeg;base64,YQ==" };
  vi.stubGlobal("createEl", () => canvas);
  try {
    titleCover({ adoptNode: () => canvas } as unknown as Document, title);
    return { lines, sizes };
  } finally { vi.unstubAllGlobals(); }
}

describe("automatic WeChat cover typography", () => {
  it("keeps 验收 intact and balances the original regression title", () => {
    const { lines } = draw("稿舟 072R 公众号验收 指南");
    expect(lines).toHaveLength(2);
    expect(lines.some(s => s.includes("公众号验收"))).toBe(true);
    expect(lines.some(s => s.includes("072R"))).toBe(true);
  });
  it("keeps a short heading on one large line", () => {
    expect(draw("用笔记写周报")).toEqual({ lines: ["用笔记写周报"], sizes: [92] });
  });
  it.each(["公众号自动封面怎么排版？", "今天看《自动排版指南》，明天就试！",
    "从一篇笔记到四张图，怎么做？", "复盘（第七期）：「每周一问」",
    "这个标题有十个汉字啊", "每周回顾：哪些事值得继续？哪些应该暂停？"])("balances %s", title => {
    const { lines } = draw(title);
    expect(lines.length).toBeLessThanOrEqual(3);
    expect(lines.join("")).toBe(title);
    for (const line of lines) {
      expect(line).not.toMatch(/^[，。；、？！：）】》」”]|[《「“（【]$/);
      expect([...line].length).toBeGreaterThan(1);
    }
  });
  it.each([["提升写作效率，用 Obsidian 试试看", "Obsidian"], ["公众号封面 v0.7.2 正式验收", "v0.7.2"],
    ["这次提速超过 38.5%，怎样做到的？", "38.5%"], ["设计师的协同作业👩🏽‍💻指南", "👩🏽‍💻"]])("keeps units whole in %s", (title, token) => {
    const { lines } = draw(title);
    expect(lines.some(line => line.includes(token))).toBe(true);
    expect(lines.join("").replace(/\s/g, "")).toBe(title.replace(/\s/g, ""));
  });
  it.each(["标题".repeat(32), "A".repeat(64), "周报"+"a".repeat(54)+"总结"])("keeps long text in the safe area", title => {
    const { lines } = draw(title);
    expect(lines.length).toBeLessThanOrEqual(3);
    expect(lines.join("")).toBe(title);
  });
});
