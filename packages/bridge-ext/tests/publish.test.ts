import { afterEach, describe, expect, it, vi } from "vitest";
import { applyPublishClick, publishTab, type PublishPlan } from "../src/fillers/publish";

type FakeNode = {
  tagName: string;
  textContent: string;
  className: string;
  disabled: boolean;
  testId?: string;
  visible: boolean;
  clicks: number;
  click(): void;
  getClientRects(): unknown[];
  getAttribute(name: string): string | null;
};

function node(text: string, opts: { tag?: string; disabled?: boolean; visible?: boolean; testId?: string } = {}): FakeNode {
  return {
    tagName: opts.tag ?? "BUTTON",
    textContent: text,
    className: "",
    disabled: opts.disabled ?? false,
    ...(opts.testId ? { testId: opts.testId } : {}),
    visible: opts.visible ?? true,
    clicks: 0,
    click() {
      this.clicks += 1;
    },
    getClientRects() {
      return this.visible ? [{}] : [];
    },
    getAttribute(name: string) {
      return name === "aria-disabled" && this.disabled ? "true" : null;
    },
  };
}

function pageRoot(nodes: FakeNode[], text = "") {
  return {
    querySelector(selector: string) {
      const match = /^\[data-testid="([^"]+)"\]$/.exec(selector);
      if (match) return nodes.find((item) => item.testId === match[1]) ?? null;
      return null;
    },
    querySelectorAll(selector: string) {
      if (selector === "button, [role='button']") return nodes;
      return [];
    },
    body: { innerText: text },
  } as unknown as ParentNode;
}

const X_PLAN: PublishPlan = { testId: "tweetButton", labels: [] };
const XHS_PLAN: PublishPlan = { labels: ["发布"], confirmLabels: ["发布"] };

afterEach(() => {
  vi.useRealTimers();
});

describe("publish clicker", () => {
  it("clicks X once, then waits for a success signal before reporting ok", () => {
    const post = node("Post", { testId: "tweetButton" });
    const root = pageRoot([post]);

    // First poll clicks, but does not claim success yet.
    expect(applyPublishClick(X_PLAN, root)).toEqual({ ok: false, reason: "已点击发布，等待结果" });
    expect(post.clicks).toBe(1);

    // Still waiting: no click again, no false success.
    expect(applyPublishClick(X_PLAN, root)).toEqual({ ok: false, reason: "已点击发布，等待平台处理" });
    expect(post.clicks).toBe(1);

    // Platform shows the success copy → now it is really published.
    (root as unknown as { body: { innerText: string } }).body.innerText = "Your post was sent";
    expect(applyPublishClick(X_PLAN, root)).toEqual({ ok: true });
  });

  it("clicks 小红书 publish, then the dialog's publish on the next poll", () => {
    const primary = node("发布");
    const dialogButton = node("发布");
    let clicked = false;
    const root = {
      querySelector: () => null,
      querySelectorAll(selector: string) {
        if (selector !== "button, [role='button']") return [];
        return clicked ? [dialogButton] : [primary];
      },
      body: { innerText: "" },
    } as unknown as ParentNode;
    primary.click = () => {
      primary.clicks += 1;
      clicked = true;
    };

    expect(applyPublishClick(XHS_PLAN, root)).toEqual({ ok: false, reason: "已点击发布，等待结果" });
    expect(primary.clicks).toBe(1);
    expect(dialogButton.clicks).toBe(0);

    expect(applyPublishClick(XHS_PLAN, root)).toEqual({ ok: false, reason: "已点击确认，等待发布结果" });
    expect(primary.clicks).toBe(1);
    expect(dialogButton.clicks).toBe(1);

    (root as unknown as { body: { innerText: string } }).body.innerText = "发布成功";
    expect(applyPublishClick(XHS_PLAN, root)).toEqual({ ok: true });
  });

  it("never clicks a draft-class control", () => {
    const draft = node("保存草稿");
    const preview = node("预览");
    const result = applyPublishClick({ labels: ["发布", "保存草稿"] }, pageRoot([draft, preview]));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/未找到发布按钮/);
    expect(draft.clicks).toBe(0);
    expect(preview.clicks).toBe(0);
  });

  it("waits instead of clicking a disabled publish button", () => {
    const post = node("发布", { disabled: true });
    const result = applyPublishClick({ labels: ["发布"] }, pageRoot([post]));
    expect(result).toEqual({ ok: false, reason: "发布按钮当前不可点（等待就绪）" });
    expect(post.clicks).toBe(0);
  });

  it("skips a publish button that is not visible", () => {
    const hidden = node("发布", { visible: false });
    const result = applyPublishClick({ labels: ["发布"] }, pageRoot([hidden]));
    expect(result.ok).toBe(false);
    expect(hidden.clicks).toBe(0);
  });

  it("does not double-click across retries", () => {
    const post = node("发布博客");
    const root = pageRoot([post]);
    applyPublishClick({ labels: ["发布博客"] }, root);
    applyPublishClick({ labels: ["发布博客"] }, root);
    applyPublishClick({ labels: ["发布博客"] }, root);
    expect(post.clicks).toBe(1);
  });

  it("reports a precise failure after the confirm deadline", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-26T00:00:00Z"));
    const post = node("Post", { testId: "tweetButton" });
    const root = pageRoot([post]);

    expect(applyPublishClick(X_PLAN, root)).toEqual({ ok: false, reason: "已点击发布，等待结果" });
    vi.setSystemTime(new Date("2026-10-26T00:00:16Z"));
    const result = applyPublishClick(X_PLAN, root);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/未响应|人工确认/);
  });

  it("refuses a platform without a publish plan", async () => {
    expect(await publishTab(1, "wechat")).toEqual({ ok: false, reason: "该平台暂不支持自动发布" });
    // CSDN is fill-only by design; never auto-click 发布.
    expect(await publishTab(1, "csdn")).toEqual({ ok: false, reason: "该平台暂不支持自动发布" });
  });
});

describe("publishTab verification", () => {
  it("accepts a tab that navigated away from the editor as published", async () => {
    const urls = ["https://x.com/compose/post", "https://x.com/home"];
    let call = 0;
    const tabs = {
      async get() {
        const url = urls[Math.min(call, urls.length - 1)];
        call += 1;
        return { url };
      },
    };
    // The page function never sees the success copy, but the tab left the editor.
    const inject = async () => ({ ok: false, reason: "已点击发布，等待平台处理" });
    const result = await publishTab(7, "x", tabs, inject);
    expect(result).toEqual({ ok: true });
  });

  it("keeps the failure when the tab stayed on the editor", async () => {
    const tabs = {
      async get() {
        return { url: "https://x.com/compose/post" };
      },
    };
    const inject = async () => ({ ok: false, reason: "已点击发布但未响应" });
    const result = await publishTab(7, "x", tabs, inject);
    expect(result).toEqual({ ok: false, reason: "已点击发布但未响应" });
  });

  it("passes through a successful injection without a tab lookup", async () => {
    const inject = async () => ({ ok: true });
    const result = await publishTab(7, "x", undefined, inject);
    expect(result).toEqual({ ok: true });
  });
});
