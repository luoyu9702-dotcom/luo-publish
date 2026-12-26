import { createHash, randomBytes } from "node:crypto";
import { hostname, platform as osPlatform } from "node:os";
import { requestUrl } from "obsidian";
import type { DataStore } from "../settings";
import {
  ALL_PRO_FEATURES,
  SUBSCRIPTION_PUBLIC_KEY_BASE64,
  verifySignedRuleBundle,
  verifySubscriptionTicket,
  type SignedRuleBundle,
  type SubscriptionFeature,
  type SubscriptionPlan,
  type SubscriptionTicketPayload,
} from "./ticket";

export const DEFAULT_SUBSCRIPTION_API = "";
export const PRICING_URL = "https://gaozhou-809.pages.dev/#pricing";
export const PORTAL_URL = "https://gaozhou-809.pages.dev/#faq";
export const PRO_TRIAL_DAYS = 7;
export const REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000;

export type StoredSubscription = {
  apiBase?: string;
  licenseKey?: string;
  ticket?: string;
  deviceId?: string;
  lastRefreshAt?: string;
  trialStartedAt?: string;
  cachedRules?: SignedRuleBundle;
};

export type SubscriptionAccess =
  | {
      tier: "pro";
      source: "subscription";
      plan: SubscriptionPlan;
      subId: string;
      periodEnd: string | null;
      ticketExp: string;
      features: readonly SubscriptionFeature[];
    }
  | {
      tier: "pro";
      source: "trial";
      remainingTrialDays: number;
      features: readonly SubscriptionFeature[];
    }
  | {
      tier: "free";
      source: "free";
      features: readonly SubscriptionFeature[];
    };

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  return {};
}

export function readStoredSubscription(data: unknown): StoredSubscription {
  const raw = asRecord(asRecord(data).subscription);
  const out: StoredSubscription = {};
  if (typeof raw.apiBase === "string" && raw.apiBase.trim()) out.apiBase = raw.apiBase.trim().replace(/\/+$/, "");
  if (typeof raw.licenseKey === "string" && raw.licenseKey.trim()) out.licenseKey = raw.licenseKey.trim();
  if (typeof raw.ticket === "string" && raw.ticket.trim()) out.ticket = raw.ticket.trim();
  if (typeof raw.deviceId === "string" && raw.deviceId.trim()) out.deviceId = raw.deviceId.trim();
  if (typeof raw.lastRefreshAt === "string" && raw.lastRefreshAt.trim()) out.lastRefreshAt = raw.lastRefreshAt.trim();
  if (typeof raw.trialStartedAt === "string" && raw.trialStartedAt.trim()) {
    out.trialStartedAt = raw.trialStartedAt.trim();
  }
  if (raw.cachedRules && typeof raw.cachedRules === "object") {
    out.cachedRules = raw.cachedRules as SignedRuleBundle;
  }
  return out;
}

async function writeStoredSubscription(store: DataStore, patch: Partial<StoredSubscription>): Promise<StoredSubscription> {
  const data = asRecord(await store.loadData());
  const next: StoredSubscription = { ...readStoredSubscription(data), ...patch };
  await store.saveData({ ...data, subscription: next });
  return next;
}

/** Privacy-preserving device fingerprint (one-way SHA-256 of per-install random salt + OS/host). */
export async function ensureDeviceHash(store: DataStore): Promise<string> {
  const data = asRecord(await store.loadData());
  const stored = readStoredSubscription(data);
  if (stored.deviceId) return stored.deviceId;
  const salt = randomBytes(16).toString("hex");
  const hash = createHash("sha256")
    .update(`${salt}|${osPlatform()}|${hostname()}`)
    .digest("hex")
    .slice(0, 32);
  await writeStoredSubscription(store, { deviceId: hash });
  return hash;
}

export function trialDaysRemaining(trialStartedAt: string | undefined, now: Date = new Date()): number {
  if (!trialStartedAt) return 0;
  const start = Date.parse(trialStartedAt);
  if (Number.isNaN(start)) return 0;
  const elapsed = Math.floor((now.getTime() - start) / 86_400_000);
  return Math.max(0, PRO_TRIAL_DAYS - elapsed);
}

/** Resolve active tier purely locally (zero network calls): valid LPPRO2 ticket → opt-in 7-day trial → Free. */
export function resolveAccessFromData(
  data: unknown,
  options: { now?: Date; publicKeyBase64?: string } = {},
): SubscriptionAccess {
  const now = options.now ?? new Date();
  const stored = readStoredSubscription(data);
  if (stored.ticket) {
    const check = verifySubscriptionTicket(stored.ticket, {
      expectedDeviceHash: stored.deviceId,
      now,
      publicKeyBase64: options.publicKeyBase64,
    });
    if (check.status === "valid") {
      return {
        tier: "pro",
        source: "subscription",
        plan: check.payload.plan,
        subId: check.payload.subId,
        periodEnd: check.payload.periodEnd,
        ticketExp: check.payload.ticketExp,
        features: check.payload.features,
      };
    }
  }
  const remaining = trialDaysRemaining(stored.trialStartedAt, now);
  if (remaining > 0) {
    return {
      tier: "pro",
      source: "trial",
      remainingTrialDays: remaining,
      features: ALL_PRO_FEATURES,
    };
  }
  return { tier: "free", source: "free", features: [] };
}

export function hasProFeature(access: SubscriptionAccess, feature: SubscriptionFeature): boolean {
  return access.tier === "pro" && access.features.includes(feature);
}

/** Explicit opt-in 7-day Pro trial. Never auto-triggered on first install without user action. */
export async function startOptInTrial(store: DataStore, now: Date = new Date()): Promise<{ started: boolean; remainingDays: number }> {
  const stored = readStoredSubscription(await store.loadData());
  if (stored.trialStartedAt) {
    return { started: false, remainingDays: trialDaysRemaining(stored.trialStartedAt, now) };
  }
  await writeStoredSubscription(store, { trialStartedAt: now.toISOString() });
  return { started: true, remainingDays: PRO_TRIAL_DAYS };
}

export async function saveSubscriptionApiBase(store: DataStore, apiBase: string): Promise<string> {
  const clean = apiBase.trim().replace(/\/+$/, "") || DEFAULT_SUBSCRIPTION_API;
  await writeStoredSubscription(store, { apiBase: clean });
  return clean;
}

export type ActivationOutcome =
  | { ok: true; payload: SubscriptionTicketPayload }
  | { ok: false; error: string };

/**
 * Activate a subscription license key against the Cloudflare Worker API (`POST /v1/activate`).
 * Uses Obsidian `requestUrl` and cryptographically verifies the returned 7-day Ed25519 ticket.
 */
export async function activateSubscription(
  store: DataStore,
  licenseKey: string,
  options: { apiBase?: string; publicKeyBase64?: string; now?: Date } = {},
): Promise<ActivationOutcome> {
  const key = licenseKey.trim();
  if (!key) return { ok: false, error: "请先输入订阅密钥 / Enter a license key first" };
  const data = await store.loadData();
  const stored = readStoredSubscription(data);
  const apiBase = (options.apiBase ?? stored.apiBase ?? DEFAULT_SUBSCRIPTION_API).replace(/\/+$/, "");
  if(!apiBase)return {ok:false,error:"请先配置自托管服务地址 / Set a self-hosted endpoint first"};
  const deviceHash = await ensureDeviceHash(store);

  try {
    const res = await requestUrl({
      url: `${apiBase}/v1/activate`,
      method: "POST",
      contentType: "application/json",
      body: JSON.stringify({ licenseKey: key, deviceHash }),
      throw: false,
    });
    const body = res.json && typeof res.json === "object" ? (res.json as Record<string, unknown>) : {};
    if (res.status < 200 || res.status >= 300 || body.ok !== true || typeof body.ticket !== "string") {
      const msg = typeof body.error === "string" ? body.error : `HTTP ${res.status}`;
      return { ok: false, error: msg };
    }
    const verified = verifySubscriptionTicket(body.ticket, {
      expectedDeviceHash: deviceHash,
      now: options.now,
      publicKeyBase64: options.publicKeyBase64 ?? SUBSCRIPTION_PUBLIC_KEY_BASE64,
    });
    if (verified.status !== "valid") {
      return { ok: false, error: verified.reason };
    }
    await writeStoredSubscription(store, {
      apiBase,
      licenseKey: key,
      ticket: body.ticket,
      lastRefreshAt: (options.now ?? new Date()).toISOString(),
    });
    return { ok: true, payload: verified.payload };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "无法连接订阅服务" };
  }
}

/**
 * Background 24-hour ticket refresh.
 * - Makes ZERO network calls for Free users (when `licenseKey` is empty).
 * - If offline, keeps honoring the valid 7-day signed ticket without disturbing the user.
 * - If server explicitly responds HTTP 403 (canceled / expired), clears the ticket so access gracefully drops to Free.
 */
export async function refreshSubscriptionIfStale(
  store: DataStore,
  options: { now?: Date; force?: boolean; publicKeyBase64?: string } = {},
): Promise<{ refreshed: boolean; downgraded?: boolean }> {
  const now = options.now ?? new Date();
  const stored = readStoredSubscription(await store.loadData());
  if (!stored.licenseKey) return { refreshed: false };

  const lastMs = stored.lastRefreshAt ? Date.parse(stored.lastRefreshAt) : 0;
  if (!options.force && lastMs > 0 && now.getTime() - lastMs < REFRESH_INTERVAL_MS) {
    return { refreshed: false };
  }

  const apiBase = (stored.apiBase ?? DEFAULT_SUBSCRIPTION_API).replace(/\/+$/, "");
  if(!apiBase)return {refreshed:false};
  const deviceHash = await ensureDeviceHash(store);
  try {
    const res = await requestUrl({
      url: `${apiBase}/v1/refresh`,
      method: "POST",
      contentType: "application/json",
      body: JSON.stringify({ licenseKey: stored.licenseKey, deviceHash }),
      throw: false,
    });
    const body = res.json && typeof res.json === "object" ? (res.json as Record<string, unknown>) : {};
    if (res.status === 403 || res.status === 401) {
      await writeStoredSubscription(store, { ticket: "", lastRefreshAt: now.toISOString() });
      return { refreshed: true, downgraded: true };
    }
    if (res.status >= 200 && res.status < 300 && body.ok === true && typeof body.ticket === "string") {
      const check = verifySubscriptionTicket(body.ticket, {
        expectedDeviceHash: deviceHash,
        now,
        publicKeyBase64: options.publicKeyBase64 ?? SUBSCRIPTION_PUBLIC_KEY_BASE64,
      });
      if (check.status === "valid") {
        await writeStoredSubscription(store, {
          ticket: body.ticket,
          lastRefreshAt: now.toISOString(),
        });
        return { refreshed: true };
      }
    }
    return { refreshed: false };
  } catch {
    // Offline grace: do not clear a valid 7-day signed ticket on transient network error
    return { refreshed: false };
  }
}

/**
 * Pull the latest Ed25519-signed cloud selector rules (`selectors.json`) for Pro subscribers,
 * verify the signature before caching, and expose to the extension over the local bridge `GET /rules`.
 */
export async function syncCloudSelectorRules(
  store: DataStore,
  options: { publicKeyBase64?: string } = {},
): Promise<{ ok: true; version: string } | { ok: false; error: string }> {
  const stored = readStoredSubscription(await store.loadData());
  if (!stored.ticket) return { ok: false, error: "需要有效 Pro 订阅才能拉取云端热更新规则" };
  const apiBase = (stored.apiBase ?? DEFAULT_SUBSCRIPTION_API).replace(/\/+$/, "");
  if(!apiBase)return {ok:false,error:"请先配置自托管服务地址 / Configure the endpoint first"};
  try {
    const res = await requestUrl({
      url: `${apiBase}/v1/rules/selectors.json`,
      method: "GET",
      headers: { Authorization: `Bearer ${stored.ticket}` },
      throw: false,
    });
    if (res.status < 200 || res.status >= 300) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const verified = verifySignedRuleBundle(res.json, options.publicKeyBase64 ?? SUBSCRIPTION_PUBLIC_KEY_BASE64);
    if (!verified) return { ok: false, error: "云端规则包签名校验未通过，已拒绝加载" };
    await writeStoredSubscription(store, { cachedRules: verified });
    return { ok: true, version: verified.version };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "规则拉取失败" };
  }
}

export async function clearSubscription(store: DataStore): Promise<void> {
  await writeStoredSubscription(store, { licenseKey: "", ticket: "", lastRefreshAt: "" });
}
