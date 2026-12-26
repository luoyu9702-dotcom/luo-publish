import { fill as fillBilibili, openBilibiliEditorTab, waitForTabComplete as waitBilibili } from "../fillers/bilibili";
import { fill as fillCsdn, openCsdnEditorTab, waitForTabComplete as waitCsdn } from "../fillers/csdn";
import { fill as fillJuejin, openJuejinEditorTab, waitForTabComplete as waitJuejin } from "../fillers/juejin";
import { fill as fillX, openXEditorTab, waitForTabComplete as waitX } from "../fillers/x";
import {
  fill as fillXiaohongshu,
  openXiaohongshuEditorTab,
  waitForTabComplete as waitXiaohongshu,
} from "../fillers/xiaohongshu";
import { fill as fillZhihu, openZhihuEditorTab, waitForTabComplete as waitZhihu } from "../fillers/zhihu";
import type { FillPayload } from "../fillers/types";
import { DEFAULT_SELECTOR_RULES, type SelectorRuleBundle } from "../rules/default-rules";
import { resolvePlatformRule } from "../rules/rule-store";
import { createRuleBasedDriver } from "./extended";
import type { DriverFillOutcome, PlatformDriver } from "./types";

const coreDrivers: Record<string, PlatformDriver> = {
  xiaohongshu: {
    id: "xiaohongshu",
    async fillViaDom(payload, reuseEditor) {
      const tabs = chrome.tabs as unknown as Parameters<typeof openXiaohongshuEditorTab>[0];
      const tabId = await openXiaohongshuEditorTab(tabs, reuseEditor && !payload.images?.length);
      await waitXiaohongshu(tabId, tabs);
      return { platform: "xiaohongshu", ...(await fillXiaohongshu(tabId, payload)), tabId, engine: "dom" };
    },
  },
  bilibili: {
    id: "bilibili",
    async fillViaDom(payload, reuseEditor) {
      const tabs = chrome.tabs as unknown as Parameters<typeof openBilibiliEditorTab>[0];
      const tabId = await openBilibiliEditorTab(tabs, reuseEditor);
      await waitBilibili(tabId, tabs);
      return { platform: "bilibili", ...(await fillBilibili(tabId, payload)), tabId, engine: "dom" };
    },
  },
  x: {
    id: "x",
    async fillViaDom(payload, reuseEditor) {
      const tabs = chrome.tabs as unknown as Parameters<typeof openXEditorTab>[0];
      const tabId = await openXEditorTab(tabs, reuseEditor && !payload.images?.length);
      await waitX(tabId, tabs);
      return { platform: "x", ...(await fillX(tabId, payload)), tabId, engine: "dom" };
    },
  },
  csdn: {
    id: "csdn",
    async fillViaDom(payload, reuseEditor) {
      const tabs = chrome.tabs as unknown as Parameters<typeof openCsdnEditorTab>[0];
      const tabId = await openCsdnEditorTab(tabs, reuseEditor);
      await waitCsdn(tabId, tabs);
      return { platform: "csdn", ...(await fillCsdn(tabId, payload)), tabId, engine: "dom" };
    },
  },
  zhihu: {
    id: "zhihu",
    async fillViaDom(payload, reuseEditor, rule) {
      if (rule && rule !== DEFAULT_SELECTOR_RULES.zhihu) {
        return createRuleBasedDriver("zhihu", rule).fillViaDom(payload, reuseEditor, rule);
      }
      const tabs = chrome.tabs as unknown as Parameters<typeof openZhihuEditorTab>[0];
      const tabId = await openZhihuEditorTab(tabs, reuseEditor);
      await waitZhihu(tabId, tabs);
      return { platform: "zhihu", ...(await fillZhihu(tabId, payload)), tabId, engine: "dom" };
    },
  },
  juejin: {
    id: "juejin",
    async fillViaDom(payload, reuseEditor, rule) {
      if (rule && rule !== DEFAULT_SELECTOR_RULES.juejin) {
        return createRuleBasedDriver("juejin", rule).fillViaDom(payload, reuseEditor, rule);
      }
      const tabs = chrome.tabs as unknown as Parameters<typeof openJuejinEditorTab>[0];
      const tabId = await openJuejinEditorTab(tabs, reuseEditor);
      await waitJuejin(tabId, tabs);
      return { platform: "juejin", ...(await fillJuejin(tabId, payload)), tabId, engine: "dom" };
    },
  },
  wechat: createRuleBasedDriver("wechat", DEFAULT_SELECTOR_RULES.wechat),
  weibo: createRuleBasedDriver("weibo", DEFAULT_SELECTOR_RULES.weibo),
  toutiao: createRuleBasedDriver("toutiao", DEFAULT_SELECTOR_RULES.toutiao),
  jike: createRuleBasedDriver("jike", DEFAULT_SELECTOR_RULES.jike),
};

export function getDriver(platform: string): PlatformDriver | null {
  return coreDrivers[platform] ?? null;
}

/**
 * Execute a Dual-Engine platform draft fill:
 * 1. Try Engine A (`saveDraftViaApi`) when implemented by the driver.
 * 2. Automatically fall back to Engine B (`fillViaDom`) with hot-updated selector rules.
 */
export async function executeDriverFill(
  platform: string,
  payload: FillPayload,
  reuseEditor: boolean,
  ruleBundle?: SelectorRuleBundle | null,
  customDrivers?: Record<string, PlatformDriver>,
): Promise<DriverFillOutcome> {
  const driver = customDrivers?.[platform] ?? getDriver(platform);
  if (!driver) return { platform, ok: false, reason: "尚未支持该平台填表" };

  if (driver.saveDraftViaApi) {
    try {
      const apiRes = await driver.saveDraftViaApi(payload);
      if (apiRes.ok) return { platform, ok: true, engine: "api" };
    } catch {
      // Fall through cleanly to DOM fill engine
    }
  }

  try {
    const resolvedRule = resolvePlatformRule(platform, ruleBundle);
    return await driver.fillViaDom(payload, reuseEditor, resolvedRule);
  } catch (err) {
    const reason = err instanceof Error ? err.message : "打开编辑器失败";
    return { platform, ok: false, reason, engine: "dom" };
  }
}
