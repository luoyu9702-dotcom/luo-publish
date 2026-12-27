import {finishDraft} from "./fillers/save-draft";
import { executeDriverFill } from "./drivers/registry";
import { publishTab } from "./fillers/publish";
import type { FillResult } from "./fillers/types";
import { LAST_FILLS_KEY, isLastFills, mergeLastFills, type LastFillRecord } from "./last-fills";
import {
  BRIDGE_PORT_SCAN_RANGE,
  DEFAULT_BRIDGE_BASE,
  DEFAULT_BRIDGE_PORT,
  PAIRING_KEY,
  discoverBridgePort,
  isPairingState,
  normalizeBridgeBase,
  requestPair,
  requestPending,
  requestReport,
  requestRules,
  type PairingState,
  type PendingItem,
} from "./pairing";
import { isSelectorRuleBundle, loadCachedRules, saveCachedRules } from "./rules/rule-store";

/** Chrome's alarm floor is 1 minute. Stay inside the 1–2 minute poll. */
export const AUTO_PULL_PERIOD_MINUTES = 1;
export const AUTO_PULL_ALARM = "luo-auto-pull";

/** Only these 3 platforms ever allow auto-publish clicks when opted in. */
const AUTO_PUBLISH_ALLOWED = new Set(["x", "xiaohongshu", "bilibili"]);

type PairMessage = { type: "pair"; baseUrl?: string; token?: string };
type PendingMessage = { type: "pending" };
type StateMessage = { type: "state" };
type SyncRulesMessage = { type: "sync-rules" };

chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  void route(message).then(
    (result) => sendResponse(result),
    (err: unknown) => {
      const error = err instanceof Error ? err.message : "扩展消息失败";
      sendResponse({ ok: false, error });
    },
  );
  return true;
});

async function route(message: unknown): Promise<unknown> {
  if (!message || typeof message !== "object") return { ok: false, error: "无效消息" };
  const msg = message as PairMessage | PendingMessage | StateMessage | SyncRulesMessage;
  if (msg.type === "pair") return pair(msg);
  if (msg.type === "pending") return pending();
  if (msg.type === "state") return state();
  if (msg.type === "sync-rules") return syncRulesFromBridge();
  return { ok: false, error: "无效消息" };
}

async function syncRulesFromBridge(): Promise<{ ok: boolean; version?: string }> {
  const pairing = await loadPairing();
  if (!pairing) return { ok: false };
  const res = await requestRules(pairing.baseUrl, pairing.token);
  if (res.ok && isSelectorRuleBundle(res.rules)) {
    await saveCachedRules(res.rules);
    return { ok: true, version: res.rules.version };
  }
  return { ok: false };
}

async function pair(msg: PairMessage): Promise<unknown> {
  const rawBase = (msg.baseUrl ?? "").trim() || DEFAULT_BRIDGE_BASE;
  const baseUrl = normalizeBridgeBase(rawBase);
  if (!baseUrl) return { ok: false, error: "桥地址必须是 http://127.0.0.1:端口" };
  const token = (msg.token ?? "").trim();
  let result = await requestPair(baseUrl, token);
  if (!result.ok && (result.connectionError || result.error === "invalid token") && baseUrl === DEFAULT_BRIDGE_BASE) {
    const discovered = await discoverBridgePort(token);
    if (discovered.ok) result = discovered;
  }
  if (!result.ok) return result;
  const resolvedBase = `http://127.0.0.1:${result.port}`;
  const pairing: PairingState = { baseUrl: resolvedBase, token, paired: true, port: result.port };
  await chrome.storage.local.set({ [PAIRING_KEY]: pairing });
  await ensureAutoPullAlarm();
  void syncRulesFromBridge().catch(() => {});
  return result;
}

let pendingFlight: Promise<unknown> | null = null;

async function pending(): Promise<unknown> {
  if (!pendingFlight) {
    pendingFlight = fillFromPending().finally(() => {
      pendingFlight = null;
    });
  }
  return pendingFlight;
}

async function fillFromPending(): Promise<unknown> {
  let pairing = await loadPairing();
  if (!pairing) return { ok: false, error: "尚未配对" };
  let result = await requestPending(pairing.baseUrl, pairing.token);
  if (
    !result.ok &&
    (result.connectionError || result.error === "invalid token") &&
    pairing.port >= DEFAULT_BRIDGE_PORT &&
    pairing.port < DEFAULT_BRIDGE_PORT + BRIDGE_PORT_SCAN_RANGE
  ) {
    const discovered = await discoverBridgePort(pairing.token);
    if (discovered.ok) {
      const resolvedBase = `http://127.0.0.1:${discovered.port}`;
      pairing = { ...pairing, baseUrl: resolvedBase, port: discovered.port };
      await chrome.storage.local.set({ [PAIRING_KEY]: pairing });
      result = await requestPending(pairing.baseUrl, pairing.token);
    }
  }
  if (!result.ok) return result;

  const cachedRules = await loadCachedRules();
  const fills: Array<{ platform: string } & FillResult & { stage: "fill" | "publish" }> = [];
  const reports: Array<{ platform: string; ok: boolean; error?: string }> = [];
  const opened = new Set<string>();
  for (const item of result.items) {
    const outcome = await fillPendingItem(item, !opened.has(item.platform), cachedRules);
    opened.add(item.platform);
    const { tabId, engine: _engine, ...fill } = outcome;
    fills.push({ ...fill, stage: "fill" });
    if (!item.slug) continue;
    let stage: "fill" | "publish" = "fill";
    let ok = fill.ok;
    let reason: string | undefined;
    if (!fill.ok) reason = fill.reason;
    if (
      fill.ok &&
      tabId !== undefined &&
      item.autoPublish &&
      item.platform !== "csdn" &&
      AUTO_PUBLISH_ALLOWED.has(item.platform)
    ) {
      stage = "publish";
      const published = await publishTab(tabId, item.platform);
      fills.push({ platform: item.platform, ...published, stage: "publish" });
      ok = published.ok;
      reason = published.ok ? undefined : published.reason;
    }
    const reported = await requestReport(pairing.baseUrl, pairing.token, {
      slug: item.slug,
      platform: item.platform,
      stage,
      ok,
      ...(ok && stage === "fill" && fill.ok && fill.saved ? {saved:true} : {}),
      ...(ok ? {} : { reason: reason ?? "处理失败" }),
    });
    reports.push(
      reported.ok ? { platform: item.platform, ok: true } : { platform: item.platform, ok: false, error: reported.error },
    );
  }
  const lastFills = mergeLastFills(await loadLastFills(), fills, new Date().toISOString());
  await chrome.storage.local.set({ [LAST_FILLS_KEY]: lastFills });
  return { ...result, fills, lastFills, reports };
}

async function fillPendingItem(
  item: PendingItem,
  reuseEditor: boolean,
  cachedRules: Awaited<ReturnType<typeof loadCachedRules>>,
) {
  const payload = {
    title: item.title,
    markdown: item.markdown,
    ...(!item.autoPublish && (item.persist || item.cover) ? {persist:!!item.persist, ...(item.summary?{summary:item.summary}:{}), ...(item.cover?{cover:item.cover}:{})} : {}),
    ...(item.html ? { html: item.html } : {}),
    ...(item.images ? { images: item.images } : {}),
  };
  const result = await executeDriverFill(item.platform, payload, reuseEditor && !payload.persist, cachedRules);
  if (!result.ok || (!payload.persist && !payload.cover) || result.tabId === undefined || !["wechat","x","weibo"].includes(item.platform)) return result;
  try {
    const [receipt] = await chrome.scripting.executeScript({
      target:{tabId:result.tabId}, world:"MAIN", func:finishDraft, args:[{...payload,platform:item.platform}],
    });
    if (receipt?.result) return { platform:item.platform, tabId:result.tabId, ...receipt.result };
  } catch { /* The page may have navigated after saving. Never retry a write. */ }
  return {platform:item.platform,ok:false as const,reason:"保存回执未收到，请核对草稿箱，勿重复分发"};

}

async function state(): Promise<unknown> {
  return { ok: true, pairing: await loadPairing(), lastFills: await loadLastFills() };
}

async function loadPairing(): Promise<PairingState | null> {
  const stored = await chrome.storage.local.get(PAIRING_KEY);
  const value = stored[PAIRING_KEY];
  return isPairingState(value) ? value : null;
}

async function loadLastFills(): Promise<Record<string, LastFillRecord>> {
  const stored = await chrome.storage.local.get(LAST_FILLS_KEY);
  const value = stored[LAST_FILLS_KEY];
  return isLastFills(value) ? value : {};
}

export async function ensureAutoPullAlarm(): Promise<void> {
  const pairing = await loadPairing();
  if (!pairing) {
    await chrome.alarms.clear(AUTO_PULL_ALARM);
    return;
  }
  const existing = await chrome.alarms.get(AUTO_PULL_ALARM);
  if (existing?.periodInMinutes === AUTO_PULL_PERIOD_MINUTES) return;
  await chrome.alarms.create(AUTO_PULL_ALARM, { periodInMinutes: AUTO_PULL_PERIOD_MINUTES });
}

/** Pull once. Used on service-worker wake and on the paired alarm. */
export async function runAutoPull(): Promise<unknown> {
  await ensureAutoPullAlarm();
  return pending();
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== AUTO_PULL_ALARM) return;
  void runAutoPull();
});

/** Settles the pull that runs when this service worker starts. */
export const backgroundReady: Promise<void> = runAutoPull().then(() => undefined);
