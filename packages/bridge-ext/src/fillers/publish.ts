import { injectAction } from "./inject";
import type { FillResult } from "./types";

/**
 * Auto-publish step. This is the only module allowed to click a publish
 * control, and it only runs when the user turned auto-publish on for that
 * platform. Filler modules must never target these controls.
 *
 * Stability contract: a click is NOT success. The injected function runs inside
 * the page on a retry loop, so it acts as a poller: click → wait for the confirm
 * dialog → wait for a success signal (URL left the editor, success copy, button
 * gone). Only a success signal returns ok:true. Anything else returns a precise
 * failure so the plugin can leave the platform at `filled` instead of lying.
 */

export type PublishPlan = {
  testId?: string;
  labels: string[];
  confirmLabels?: string[];
};

const PUBLISH_PLANS: Record<string, PublishPlan> = {
  // X posts the moment the button is clicked; no confirm dialog.
  x: { testId: "tweetButton", labels: [] },
  // 小红书 asks once more in a dialog; the retry loop will catch it.
  xiaohongshu: { labels: ["发布"], confirmLabels: ["发布"] },
  bilibili: { labels: ["发布文章", "发布"], confirmLabels: ["确定", "确认发布", "发布"] },
  // CSDN is fill-only: the author must re-read the article before clicking 发布.
};

/** Draft-class controls. A publish click must never land on one of these. */
const BLOCKED_WORDS = ["草稿", "预览", "保存", "取消", "下一步", "定时", "返回"];

/** Copy the platforms show once the post is really out. */
const SUCCESS_TEXT = /发布成功|发送成功|已发布|发布完成|提交成功|笔记发布成功|投稿成功|Your post was sent|Post sent/i;

/** Per-page runtime state. Lives on the page object so retries share it. */
const STATE_KEY = "__luoPublishRuntime";

type RuntimeState = {
  clicked: boolean;
  confirmed: boolean;
  published: boolean;
  firstClickAt: number;
  startHref: string;
  attempts: number;
  /** The primary control we already clicked; never click it twice. */
  primary?: Element;
};

/** Click → dialogs → success can take ~10s; leave headroom for image uploads. */
const PUBLISH_INJECT_TIMEOUT_MS = 30_000;
/** How long after the first click we keep waiting before calling it a failure. */
const CONFIRM_DEADLINE_MS = 15_000;

function queryAll(root: ParentNode, selector: string): Element[] {
  const fn = (root as { querySelectorAll?: (value: string) => ArrayLike<Element> }).querySelectorAll;
  if (typeof fn !== "function") return [];
  try {
    return Array.from(fn.call(root, selector));
  } catch {
    return [];
  }
}

function buttonText(el: Element): string {
  return (el.textContent ?? "").replace(/\s+/g, "");
}

function isVisible(el: Element): boolean {
  const node = el as HTMLElement;
  if (typeof node.getClientRects === "function") return node.getClientRects().length > 0;
  return true;
}

/**
 * Disabled is not only the HTML attribute: fake-disabled buttons (pointer-events
 * none, aria-busy, a spinner class) swallow clicks silently. Treat them as
 * not-ready so the retry loop waits instead of clicking into the void.
 */
function isDisabled(el: Element): boolean {
  const node = el as HTMLElement & { disabled?: boolean };
  if (node.disabled === true) return true;
  if (typeof node.getAttribute === "function") {
    if (node.getAttribute("aria-disabled") === "true") return true;
    if (node.getAttribute("aria-busy") === "true") return true;
  }
  const cls = typeof node.className === "string" ? node.className : "";
  if (/\bdisabled\b/i.test(cls) || /\bloading\b/i.test(cls) || /\bspinner\b/i.test(cls)) return true;
  if (typeof getComputedStyle === "function" && typeof Element !== "undefined" && el instanceof Element) {
    try {
      if (getComputedStyle(el).pointerEvents === "none") return true;
    } catch {
      // style read can fail on detached nodes; treat as clickable
    }
  }
  return false;
}

function findPublishButton(plan: PublishPlan, root: ParentNode, exclude?: Element | null): Element | null {
  if (plan.testId) {
    const byId = root.querySelector(`[data-testid="${plan.testId}"]`);
    if (byId && byId !== exclude) return byId;
  }
  // Real buttons first, then links, then styled divs.
  for (const selector of ["button, [role='button']", "a", "div"]) {
    for (const label of plan.labels) {
      for (const el of queryAll(root, selector)) {
        if (exclude && el === exclude) continue;
        const text = buttonText(el);
        if (text !== label) continue;
        if (BLOCKED_WORDS.some((word) => text.includes(word))) continue;
        if (!isVisible(el)) continue;
        return el;
      }
    }
  }
  return null;
}

function pageText(root: ParentNode): string {
  const body = (root as { body?: { innerText?: string } }).body;
  return typeof body?.innerText === "string" ? body.innerText : "";
}

function runtimeState(root: ParentNode): RuntimeState {
  const host = root as unknown as Record<string, unknown>;
  const existing = host[STATE_KEY] as RuntimeState | undefined;
  if (existing) return existing;
  const href = typeof location !== "undefined" ? location.href : "";
  const state: RuntimeState = {
    clicked: false,
    confirmed: false,
    published: false,
    firstClickAt: 0,
    startHref: href,
    attempts: 0,
  };
  host[STATE_KEY] = state;
  return state;
}

/** A success signal proves the post left the editor; a bare click proves nothing. */
function hasSuccessSignal(root: ParentNode, state: RuntimeState): boolean {
  if (typeof location !== "undefined" && state.startHref && location.href !== state.startHref) return true;
  const text = pageText(root);
  return text.length > 0 && SUCCESS_TEXT.test(text);
}

/**
 * Click the platform's publish control, then keep polling until we can prove it
 * worked. Injected into the page, so it must not call other module functions.
 * The retry loop in injectAction turns each ok:false into another poll;
 * a success signal is the only thing that returns ok:true.
 */
export function applyPublishClick(plan: PublishPlan, root: ParentNode = document): FillResult {
  const state = runtimeState(root);
  state.attempts += 1;

  if (state.published) return { ok: true };
  if (hasSuccessSignal(root, state)) {
    state.published = true;
    return { ok: true };
  }

  const now = Date.now();

  // Stage 2: primary control was clicked — poll the confirm dialog, then the outcome.
  if (state.clicked) {
    const confirm = findPublishButton(
      { labels: plan.confirmLabels ?? [], testId: undefined },
      root,
      state.primary,
    );
    if (confirm) {
      if (isDisabled(confirm)) return { ok: false, reason: "确认按钮未就绪，等待中" };
      (confirm as HTMLElement).click();
      state.confirmed = true;
      state.firstClickAt = now;
      return { ok: false, reason: "已点击确认，等待发布结果" };
    }
    if (now - state.firstClickAt > CONFIRM_DEADLINE_MS) {
      return {
        ok: false,
        reason: state.confirmed
          ? "已点击确认但未检测到发布成功，请到平台人工确认"
          : "已点击发布但未响应，可能被平台拦截或内容未通过校验，请到平台人工确认",
      };
    }
    return { ok: false, reason: "已点击发布，等待平台处理" };
  }

  // Stage 1: first poll — find and click the primary control.
  const button = findPublishButton(plan, root);
  if (!button) return { ok: false, reason: "未找到发布按钮" };
  if (isDisabled(button)) return { ok: false, reason: "发布按钮当前不可点（等待就绪）" };
  (button as HTMLElement).click();
  state.primary = button;
  state.clicked = true;
  state.firstClickAt = now;
  return { ok: false, reason: "已点击发布，等待结果" };
}

type TabReader = { get(tabId: number): Promise<{ url?: string } | undefined> };

function defaultTabs(): TabReader | undefined {
  return (globalThis as { chrome?: { tabs?: TabReader } }).chrome?.tabs;
}

async function tabUrl(tabId: number, tabs?: TabReader): Promise<string | undefined> {
  const reader = tabs ?? defaultTabs();
  if (!reader) return undefined;
  try {
    const tab = await reader.get(tabId);
    return tab?.url;
  } catch {
    return undefined;
  }
}

/**
 * Click publish on an editor tab the extension just filled.
 *
 * The page function can lose its state when the platform navigates (which is
 * exactly what a successful publish often does), so the browser-side tab URL is
 * the second witness: if the tab left the editor page, the post went out.
 */
export async function publishTab(
  tabId: number,
  platform: string,
  tabs?: TabReader,
  inject: typeof injectAction = injectAction,
): Promise<FillResult> {
  const plan = PUBLISH_PLANS[platform];
  if (!plan) return { ok: false, reason: "该平台暂不支持自动发布" };
  const before = await tabUrl(tabId, tabs);
  const result = await inject(tabId, applyPublishClick, plan, "未找到发布按钮", PUBLISH_INJECT_TIMEOUT_MS);
  if (result.ok) return result;
  if (before) {
    const after = await tabUrl(tabId, tabs);
    if (typeof after === "string" && after !== before) return { ok: true };
  }
  return result;
}

/** Exposed for tests: the plans the clicker understands. */
export const PUBLISH_PLAN_IDS = Object.keys(PUBLISH_PLANS);
