import type { PushImage } from "./fillers/types";

export const BRIDGE_PROTOCOL_VERSION = 1;
export const DEFAULT_BRIDGE_PORT = 27125;
export const DEFAULT_BRIDGE_BASE = `http://127.0.0.1:${DEFAULT_BRIDGE_PORT}`;
export const BRIDGE_PORT_SCAN_RANGE = 10;

export type PairOk = { ok: true; port: number; protocolVersion?: number };
export type PairErr = { ok: false; error: string; connectionError?: boolean };
export type PairResult = PairOk | PairErr;

export type PendingItem = {
  platform: string;
  title: string;
  markdown: string;
  html?: string;
  images?: PushImage[];
  persist?: boolean;
  summary?: string;
  cover?: PushImage;
  slug?: string;
  autoPublish?: boolean;
};

export type FillReport = {
  slug: string;
  platform: string;
  stage: "fill" | "publish";
  ok: boolean;
  reason?: string;
  saved?: boolean;
};

export type ReportResult = { ok: true } | { ok: false; error: string };

export type PendingResult = { ok: true; items: PendingItem[] } | PairErr;

export type PairingState = {
  baseUrl: string;
  token: string;
  paired: true;
  port: number;
};

export const PAIRING_KEY = "luoPairing";

const HOST_ERROR = "桥地址必须是 http://127.0.0.1:端口";

/** Accept a full loopback URL, `127.0.0.1:port`, or a port. Reject every other host. */
export function normalizeBridgeBase(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  let candidate = trimmed;
  if (/^\d{1,5}$/.test(candidate)) candidate = `http://127.0.0.1:${candidate}`;
  else if (/^127\.0\.0\.1:\d{1,5}$/.test(candidate)) candidate = `http://${candidate}`;
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }
  if (url.protocol !== "http:") return null;
  if (url.hostname !== "127.0.0.1") return null;
  if (url.username || url.password) return null;
  if (url.pathname !== "/" && url.pathname !== "") return null;
  if (url.search || url.hash) return null;
  const port = Number(url.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return `http://127.0.0.1:${port}`;
}

export function isPairingState(value: unknown): value is PairingState {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    record.paired === true &&
    typeof record.baseUrl === "string" &&
    normalizeBridgeBase(record.baseUrl) === record.baseUrl &&
    typeof record.token === "string" &&
    record.token.length > 0 &&
    typeof record.port === "number"
  );
}

async function readJson(res: Response): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await res.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) return null;
    return body as Record<string, unknown>;
  } catch {
    return null;
  }
}

function checkProtocol(res: Response, body: Record<string, unknown> | null): string | null {
  const headerRaw = typeof res.headers?.get === "function" ? res.headers.get("x-luo-protocol") : null;
  const headerVer = headerRaw ? Number(headerRaw) : undefined;
  const bodyVer = typeof body?.protocolVersion === "number" ? body.protocolVersion : undefined;
  const remoteVer = bodyVer ?? (Number.isInteger(headerVer) ? headerVer : undefined);
  if (remoteVer !== undefined && remoteVer !== BRIDGE_PROTOCOL_VERSION) {
    return `协议版本不匹配（插件 v${remoteVer} / 扩展 v${BRIDGE_PROTOCOL_VERSION}），请同步升级插件与扩展`;
  }
  return null;
}

export async function requestPair(baseUrl: string, token: string): Promise<PairResult> {
  const base = normalizeBridgeBase(baseUrl);
  if (!base) return { ok: false, error: HOST_ERROR };
  try {
    const res = await self.fetch(`${base}/pair`, {
      method: "POST",
      redirect: "error",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token }),
    });
    const body = await readJson(res);
    const mismatch = checkProtocol(res, body);
    if (mismatch) return { ok: false, error: mismatch };
    if (body?.ok === true && typeof body.port === "number") {
      if (new URL(base).port !== String(body.port)) return { ok: false, error: "本地桥返回端口不匹配" };
      const ok: PairOk = { ok: true, port: body.port };
      if (typeof body.protocolVersion === "number") ok.protocolVersion = body.protocolVersion;
      return ok;
    }
    if (body?.ok === false && typeof body.error === "string") return { ok: false, error: body.error };
    return { ok: false, error: "配对响应无效" };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "配对失败", connectionError: true };
  }
}

/**
 * Scan the default loopback port window (`27125..27134`) for a bridge whose
 * cryptographic pairing token matches. Never pairs with an untrusted listener.
 */
export async function discoverBridgePort(
  token: string,
  startPort = DEFAULT_BRIDGE_PORT,
  range = BRIDGE_PORT_SCAN_RANGE,
): Promise<PairResult> {
  const trimmed = token.trim();
  if (!trimmed) return { ok: false, error: "missing token" };
  let lastErr: PairErr = { ok: false, error: "未检测到运行中的 Obsidian 本地桥" };
  for (let offset = 0; offset < range; offset++) {
    const port = startPort + offset;
    if (port > 65535) break;
    const res = await requestPair(`http://127.0.0.1:${port}`, trimmed);
    if (res.ok) return res;
    if (!res.connectionError && res.error !== "invalid token") {
      return res;
    }
    lastErr = res;
  }
  return lastErr;
}

export async function requestPending(baseUrl: string, token: string): Promise<PendingResult> {
  const base = normalizeBridgeBase(baseUrl);
  if (!base) return { ok: false, error: HOST_ERROR };
  try {
    const res = await self.fetch(`${base}/pending`, {
      redirect:"error",
      headers: { "X-Luo-Token": token },
    });
    const body = await readJson(res);
    const mismatch = checkProtocol(res, body);
    if (mismatch) return { ok: false, error: mismatch };
    if (body?.ok === true && Array.isArray(body.items)) {
      return { ok: true, items: body.items as PendingItem[] };
    }
    if (body?.ok === false && typeof body.error === "string") return { ok: false, error: body.error };
    return { ok: false, error: "拉取响应无效" };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "拉取失败", connectionError: true };
  }
}

export async function requestRules(
  baseUrl: string,
  token: string,
): Promise<{ ok: true; rules: unknown } | { ok: false; error: string }> {
  const base = normalizeBridgeBase(baseUrl);
  if (!base) return { ok: false, error: HOST_ERROR };
  try {
    const res = await self.fetch(`${base}/rules`, {
      redirect:"error",
      headers: { "X-Luo-Token": token },
    });
    const body = await readJson(res);
    if (body?.ok === true) return { ok: true, rules: body.rules ?? null };
    if (body?.ok === false && typeof body.error === "string") return { ok: false, error: body.error };
    return { ok: false, error: "规则响应无效" };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "规则拉取失败" };
  }
}

/** Tell the plugin bridge how a fill/publish went, so status.json can follow along. */
export async function requestReport(baseUrl: string, token: string, report: FillReport): Promise<ReportResult> {
  const base = normalizeBridgeBase(baseUrl);
  if (!base) return { ok: false, error: HOST_ERROR };
  try {
    const res = await self.fetch(`${base}/report`, {
      method: "POST",
      redirect: "error",
      headers: { "content-type": "application/json", "X-Luo-Token": token },
      body: JSON.stringify(report),
    });
    const body = await readJson(res);
    if (body?.ok === true) return { ok: true };
    if (body?.ok === false && typeof body.error === "string") return { ok: false, error: body.error };
    return { ok: false, error: "回报响应无效" };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "回报失败" };
  }
}
