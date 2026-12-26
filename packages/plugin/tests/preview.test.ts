import { describe, expect, it } from "vitest";
import { previewRows } from "../src/preview";

const NOTE = `---
title: 我的笔记
---

# 我的笔记

第一段正文。

第二段正文。
`;

describe("previewRows", () => {
  it("returns one row per platform with title, limits and notes", () => {
    const rows = previewRows(NOTE, "fallback");
    expect(rows.map((row) => row.platform)).toEqual(["x", "xiaohongshu", "bilibili", "csdn", "zhihu", "juejin"]);
    const x = rows.find((row) => row.platform === "x");
    expect(x?.title).toBe("我的笔记");
    expect(x?.limitText).toContain("280");
    const xhs = rows.find((row) => row.platform === "xiaohongshu");
    expect(xhs?.limitText).toContain("1000");
    const bili = rows.find((row) => row.platform === "bilibili");
    expect(bili?.notes.join("")).toContain("200");
  });

  it("flags long titles per platform limit", () => {
    const longTitle = "这是一个非常非常长的标题".repeat(5);
    const rows = previewRows(`# ${longTitle}\n\n正文`, "fallback");
    const xhs = rows.find((row) => row.platform === "xiaohongshu");
    expect(xhs?.notes.join("")).toMatch(/标题超过 20 字/);
  });

  it("keeps the X body within the weighted limit", () => {
    const body = `# 标题\n\n${"中文内容".repeat(200)}`;
    const rows = previewRows(body, "fallback");
    const x = rows.find((row) => row.platform === "x");
    expect(x!.chars).toBeLessThanOrEqual(280);
    expect(x!.notes.join("")).toMatch(/截断/);
  });
});
