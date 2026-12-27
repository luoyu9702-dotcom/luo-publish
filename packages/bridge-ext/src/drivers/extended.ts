import { ensureDesktopEditor } from "./desktop-window";
import { applyImageUpload, uploadImages } from "../fillers/images";
import { applyTitleAndBody, injectRich, type RichSelectors } from "../fillers/rich-text";
import type { FillPayload, FillResult } from "../fillers/types";
import type { PlatformSelectorRule } from "../rules/default-rules";
import type { DriverFillOutcome, PlatformDriver } from "./types";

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

function waitTab(tabId: number, tabs: EditorTabs, timeoutMs = 15000): Promise<void> {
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

function wechatSessions(pages: EditorTab[]): Set<string> {
  const sessions = new Set<string>();
  for (const tab of pages) {
    if (!tab.url) continue;
    const page = new URL(tab.url);
    if (page.origin !== "https://mp.weixin.qq.com" || !page.pathname.startsWith("/cgi-bin/")) continue;
    // A still-open article can outlive its login. Keep it untouched and
    // restore from the dashboard instead of trusting its stale URL.
    if (page.pathname === "/cgi-bin/appmsg" && page.searchParams.get("action") === "edit") continue;
    const token = page.searchParams.get("token");
    if (token && /^\d+$/.test(token)) sessions.add(token);
  }
  return sessions;
}

// No open tab does not imply the browser is signed out. Let the official
// homepage restore the session before opening a separate blank editor.
export async function openWechatArticle(tabs: EditorTabs): Promise<number> {
  const home = "https://mp.weixin.qq.com/";
  const query = () => tabs.query({ url: [home + "*"] });
  const pages = await query();
  let sessions = wechatSessions(pages);
  if (!sessions.size) {
    const existing = pages.find(tab => tab.url === home && tab.id !== undefined);
    if (existing?.id !== undefined) {
      await tabs.update(existing.id, { active: true });
    } else {
      await tabs.create({ url: home, active: true });
    }
    for (let attempt = 0; attempt < 24 && !sessions.size; attempt++) {
      await new Promise(resolve => self.setTimeout(resolve, 500));
      sessions = wechatSessions(await query());
    }
    if (!sessions.size) throw new Error("未检测到公众号后台会话，请在已打开的微信公众平台确认登录并进入后台后重试");
  }
  if (sessions.size > 1) throw new Error("检测到多个公众号会话，请仅保留目标账号的后台页面后重试");
  const url = new URL("https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit_v2&action=edit&isNew=1&type=10&createType=100&lang=zh_CN");
  url.searchParams.set("token", [...sessions][0]!);
  const created = await tabs.create({ url: url.href, active: true });
  if (created.id === undefined) throw new Error("未能新建公众号文章");
  return created.id;
}

async function openEditorTab(tabs: EditorTabs, rule: PlatformSelectorRule, reuse: boolean): Promise<number> {
  if (reuse && rule.urlPatterns.length > 0) {
    const existing = await tabs.query({ url: rule.urlPatterns });
    const found = existing.find((tab) => tab.id !== undefined && Boolean(tab.url));
    if (found?.id !== undefined) {
      await tabs.update(found.id, { active: true });
      return found.id;
    }
  }
  const created = await tabs.create({ url: rule.editorUrl, active: true });
  if (created.id === undefined) throw new Error(`未能打开编辑页：${rule.editorUrl}`);
  return created.id;
}

/** Pure in-page runner for WeChat / Weibo / Toutiao / Jike (and rule-driven rich editors). */
export function applyRuleDrivenDraft(
  payload: FillPayload,
  selectors: RichSelectors,
  root: ParentNode = document,
): FillResult | Promise<FillResult> {
  const filled = applyTitleAndBody(payload, root, selectors);
  if (!filled.ok) return filled;
  if (selectors.singleBox && payload.images && payload.images.length > 0) {
    return applyImageUpload(payload.images, root);
  }
  return { ok: true };
}

/** Build a declarative DOM driver for any platform described in DEFAULT_SELECTOR_RULES / cloud rules. */
export function createRuleBasedDriver(platformId: string, fallbackRule: PlatformSelectorRule): PlatformDriver {
  return {
    id: platformId,
    async fillViaDom(payload, reuseEditor, overrideRule): Promise<DriverFillOutcome> {
      const rule = overrideRule ?? fallbackRule;
      const tabs = chrome.tabs as unknown as EditorTabs;
      const desktop = platformId==="weibo" || platformId==="x" ? await ensureDesktopEditor(rule.editorUrl) : undefined;
      const tabId = desktop ?? (platformId === "wechat"
        ? await openWechatArticle(tabs)
        : await openEditorTab(tabs, rule, reuseEditor && !payload.images?.length));
      await waitTab(tabId, tabs);
      const selectors: RichSelectors = {
        titleSelectors: rule.titleSelectors,
        bodySelectors: rule.bodySelectors,
        missingReason: rule.missingReason,
        singleBox: platformId === "wechat" ? false : rule.singleBox,
      };
      try {
        let result = await injectRich(tabId, payload, selectors, platformId);
        if (result.ok && selectors.singleBox && payload.images?.length) {
          result = await uploadImages(tabId, payload.images, "未找到图片上传入口");
        }
        return { platform: platformId, ...result, tabId, engine: "dom" };
      } catch (err) {
        return {
          platform: platformId,
          ok: false,
          reason: err instanceof Error ? err.message : `无法在 ${platformId} 页面执行填表`,
          tabId,
          engine: "dom",
        };
      }
    },
  };
}
