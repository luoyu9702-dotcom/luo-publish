import { DuplicateDraftError } from "./queue-store";
import { openServer, type LoopbackAddress, type LoopbackRequest, type LoopbackResponse, type LoopbackServer } from "./desktop-http";

import { ALL_PLATFORMS, type Platform } from "./platforms";
import type { PushImage } from "./images";
import { DraftQueue } from "./queue-store";

/**
 * Localhost bridge for the companion browser extension.
 * Binds 127.0.0.1 only and restricts browser Origin headers to browser extensions.
 * POST /pair { token } → { ok, port }
 * POST /push with X-Luo-Token enqueues { platform, title, markdown, images?, slug?, autoPublish? }.
 * GET /pending with X-Luo-Token drains the queue and returns the items.
 * POST /report with X-Luo-Token reports a fill/publish result back; onReport writes it into status.json.
 */

export const BRIDGE_TOKEN_SECRET_ID = "luo-publish-bridge-token";
export const BRIDGE_PROTOCOL_VERSION = 1;
export const DEFAULT_BRIDGE_PORT = 27125;
export const BRIDGE_PORT_SCAN_RANGE = 10;

export type PushItem = {
  platform: Platform;
  title: string;
  markdown: string;
  /** Optional pre-rendered rich HTML (e.g., inline-CSS WeChat theme output). */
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
  platform: Platform;
  stage: "fill" | "publish";
  ok: boolean;
  reason?: string;
  saved?: boolean;
};

export type BridgeHandle = {
  address: string;
  port: number;
  setToken(token: string): void;
  stop(): Promise<void>;
};

export type BridgeOptions = {
  onReport?: (report: FillReport) => void | Promise<void>;
  /** Optional callback returning the latest verified cloud selector rule bundle for GET /rules. */
  getRules?: () => unknown;
  /** Preferred TCP port on 127.0.0.1. Tries +1..+9 on conflict, then fails explicitly. */
  preferredPort?: number;
};

export type SecretStoreLike = {
  getSecret(id: string): string | null;
  setSecret(id: string, secret: string): void;
};

export type TokenStore = {
  loadData(): Promise<unknown>;
  saveData(data: unknown): Promise<void>;
  secretStorage?: SecretStoreLike | null;
};

export type PushValidation =
  | { ok: true; item: PushItem }
  | { ok: false; error: "missing token" | "invalid token" | "unknown platform" | "invalid slug" | "invalid body" };

export type ReportValidation =
  | { ok: true; report: FillReport }
  | { ok: false; error: "missing token" | "invalid token" | "unknown platform" | "invalid slug" | "invalid body" };

export function generateToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2,"0")).join("");
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  return {};
}

function isSlug(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    !value.includes("/") &&
    !value.includes("\\") &&
    value !== "." &&
    value !== ".."
  );
}

/**
 * Prefer Obsidian's SecretStorage (1.11.4+) so the pairing token does not sit in
 * data.json. Automatically migrates an existing data.json token on first read,
 * and falls back to data.json on older Obsidian builds.
 */
export async function ensureBridgeToken(store: TokenStore): Promise<string> {
  const secrets = store.secretStorage ?? null;
  if (secrets) {
    const storedSecret = secrets.getSecret(BRIDGE_TOKEN_SECRET_ID);
    if (typeof storedSecret === "string" && storedSecret.length > 0) return storedSecret;

    const data = asRecord(await store.loadData());
    const legacy = typeof data.bridgeToken === "string" && data.bridgeToken.length > 0 ? data.bridgeToken : null;
    const bridgeToken = legacy ?? generateToken();
    secrets.setSecret(BRIDGE_TOKEN_SECRET_ID, bridgeToken);
    if (legacy) {
      const rest = { ...data };
      delete rest.bridgeToken;
      await store.saveData(rest);
    }
    return bridgeToken;
  }

  const data = asRecord(await store.loadData());
  const existing = data.bridgeToken;
  if (typeof existing === "string" && existing.length > 0) return existing;
  const bridgeToken = generateToken();
  await store.saveData({ ...data, bridgeToken });
  return bridgeToken;
}

export async function regenerateBridgeToken(store: TokenStore): Promise<string> {
  const bridgeToken = generateToken();
  const secrets = store.secretStorage ?? null;
  const data = asRecord(await store.loadData());
  if (secrets) {
    secrets.setSecret(BRIDGE_TOKEN_SECRET_ID, bridgeToken);
    if ("bridgeToken" in data) {
      const rest = { ...data };
      delete rest.bridgeToken;
      await store.saveData(rest);
    }
    return bridgeToken;
  }
  await store.saveData({ ...data, bridgeToken });
  return bridgeToken;
}

function isPlatform(value: string): value is Platform {
  return (ALL_PLATFORMS as readonly string[]).includes(value);
}

export function checkToken(
  tokenHeader: string | undefined,
  expectedToken: string,
): { ok: true } | { ok: false; error: "missing token" | "invalid token" } {
  const token = tokenHeader?.trim() ?? "";
  if (!token) return { ok: false, error: "missing token" };
  if (token !== expectedToken) return { ok: false, error: "invalid token" };
  return { ok: true };
}

function isPushImage(value: unknown): value is PushImage {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return typeof record.name === "string" && typeof record.mime === "string" && typeof record.data === "string";
}

export function validatePush(input: {
  tokenHeader: string | undefined;
  expectedToken: string;
  body: unknown;
}): PushValidation {
  const gate = checkToken(input.tokenHeader, input.expectedToken);
  if (!gate.ok) return gate;

  const body = asRecord(input.body);
  if (!Object.keys(body).length && (input.body === null || typeof input.body !== "object" || Array.isArray(input.body))) {
    return { ok: false, error: "invalid body" };
  }
  const platform = body.platform;
  if (typeof platform !== "string" || !isPlatform(platform)) {
    return typeof platform === "string" ? { ok: false, error: "unknown platform" } : { ok: false, error: "invalid body" };
  }
  if (typeof body.title !== "string" || typeof body.markdown !== "string") {
    return { ok: false, error: "invalid body" };
  }
  const item: PushItem = { platform, title: body.title, markdown: body.markdown };
  if (body.html !== undefined) {
    if (typeof body.html !== "string") return { ok: false, error: "invalid body" };
    item.html = body.html;
  }
  if (body.images !== undefined) {
    if (!Array.isArray(body.images) || !body.images.every(isPushImage)) {
      return { ok: false, error: "invalid body" };
    }
    item.images = body.images as PushImage[];
  }
  if (body.persist !== undefined) {
    if (typeof body.persist !== "boolean" || (body.persist && (body.autoPublish || !["wechat","weibo","x"].includes(platform)))) return {ok:false,error:"invalid body"};
    item.persist = body.persist;
  }
  if (body.summary !== undefined) {
    if (platform !== "wechat" || typeof body.summary !== "string" || body.summary.length>120) return {ok:false,error:"invalid body"};
    item.summary = body.summary;
  }
  if (body.cover !== undefined) {
    if (platform !== "wechat" || !isPushImage(body.cover) || !/^image\/(jpeg|png|webp)$/.test(body.cover.mime)) return {ok:false,error:"invalid body"};
    item.cover = body.cover;
  }
  if (body.slug !== undefined) {
    if (!isSlug(body.slug)) return { ok: false, error: "invalid slug" };
    item.slug = body.slug.trim();
  }
  if (body.autoPublish !== undefined) {
    if (typeof body.autoPublish !== "boolean") return { ok: false, error: "invalid body" };
    item.autoPublish = body.autoPublish;
  }
  return { ok: true, item };
}

export function validateReport(input: {
  tokenHeader: string | undefined;
  expectedToken: string;
  body: unknown;
}): ReportValidation {
  const gate = checkToken(input.tokenHeader, input.expectedToken);
  if (!gate.ok) return gate;

  const body = asRecord(input.body);
  if (!isSlug(body.slug)) return { ok: false, error: "invalid slug" };
  const platform = body.platform;
  if (typeof platform !== "string" || !isPlatform(platform)) {
    return typeof platform === "string" ? { ok: false, error: "unknown platform" } : { ok: false, error: "invalid body" };
  }
  const stage = body.stage;
  if (stage !== "fill" && stage !== "publish") return { ok: false, error: "invalid body" };
  if (typeof body.ok !== "boolean") return { ok: false, error: "invalid body" };
  const report: FillReport = { slug: body.slug.trim(), platform, stage, ok: body.ok };
  if (body.saved !== undefined) {
    if (body.saved !== true || !body.ok || stage !== "fill" || !["wechat","weibo","x"].includes(platform)) return {ok:false,error:"invalid body"};
    report.saved = true;
  }
  if (body.reason !== undefined) {
    if (typeof body.reason !== "string") return { ok: false, error: "invalid body" };
    report.reason = body.reason;
  }
  return { ok: true, report };
}

const EXTENSION_ORIGIN_RE = /^(?:chrome-extension|moz-extension|safari-web-extension):\/\/[a-zA-Z0-9_-]+$/;
// Obsidian's Electron renderer sends `app://obsidian.md` when requestUrl hits 127.0.0.1 in some builds.
const OBSIDIAN_ORIGIN_RE = /^app:\/\/obsidian\.md$/i;

export function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  return EXTENSION_ORIGIN_RE.test(origin) || OBSIDIAN_ORIGIN_RE.test(origin);
}

function corsHeaders(origin: string | undefined): Record<string, string> {
  if (!origin || !isAllowedOrigin(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "Content-Type, X-Luo-Token",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Expose-Headers": "X-Luo-Protocol",
    Vary: "Origin",
  };
}

function sendJson(res: LoopbackResponse, status: number, body: unknown, origin?: string): void {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": new TextEncoder().encode(json).byteLength,
    "X-Luo-Protocol": String(BRIDGE_PROTOCOL_VERSION),
    ...corsHeaders(origin),
  });
  res.end(json);
}

function statusFor(error: string): number {
  return error === "missing token" || error === "invalid token" ? 401 : 400;
}

function headerValue(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** Text routes stay small; /push carries base64 images (up to 9 images/cards). */
const DEFAULT_BODY_LIMIT = 1_000_000;
const PUSH_BODY_LIMIT = 64_000_000;

function readBody(req: LoopbackRequest, limit = DEFAULT_BODY_LIMIT): Promise<string> {
  return new Promise((resolve, reject) => {
    const decoder = new TextDecoder();
    const chunks:string[]=[];
    let size = 0;
    req.on("data", (chunk: Uint8Array) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(decoder.decode(chunk,{stream:true}));
    });
    req.on("end", () => resolve(chunks.join("")+decoder.decode()));
    req.on("error", reject);
  });
}

type BridgeState = {
  token: string;
  queue: DraftQueue;
  port: number;
  onReport?: (report: FillReport) => void | Promise<void>;
  getRules?: () => unknown;
};

async function handle(req: LoopbackRequest, res: LoopbackResponse, state: BridgeState): Promise<void> {
  const origin = headerValue(req.headers.origin);
  if (!isAllowedOrigin(origin)) {
    sendJson(res, 403, { ok: false, error: "forbidden origin" });
    return;
  }

  if (req.method === "OPTIONS") {
    res.writeHead(204, corsHeaders(origin));
    res.end();
    return;
  }
  const routePath = (req.url ?? "/").split("?")[0];
  const tokenHeader = headerValue(req.headers["x-luo-token"]);

  if (req.method === "GET" && routePath === "/rules") {
    const gate = checkToken(tokenHeader, state.token);
    if (!gate.ok) {
      sendJson(res, statusFor(gate.error), { ok: false, error: gate.error }, origin);
      return;
    }
    const rules = state.getRules ? state.getRules() : null;
    sendJson(res, 200, { ok: true, rules }, origin);
    return;
  }

  if (req.method === "GET" && routePath === "/pending") {
    const gate = checkToken(tokenHeader, state.token);
    if (!gate.ok) {
      sendJson(res, statusFor(gate.error), { ok: false, error: gate.error }, origin);
      return;
    }
    const items = await state.queue.drain();
    sendJson(res, 200, { ok: true, items }, origin);
    return;
  }

  if (req.method !== "POST" || (routePath !== "/pair" && routePath !== "/push" && routePath !== "/report")) {
    sendJson(res, 404, { ok: false, error: "not found" }, origin);
    return;
  }

  let parsed: unknown = {};
  try {
    const raw = await readBody(req, routePath === "/push" ? PUSH_BODY_LIMIT : DEFAULT_BODY_LIMIT);
    parsed = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    sendJson(res, 400, { ok: false, error: "invalid body" }, origin);
    return;
  }

  if (routePath === "/pair") {
    const tokenValue = asRecord(parsed).token;
    const token = typeof tokenValue === "string" ? tokenValue.trim() : "";
    const gate = checkToken(token || undefined, state.token);
    if (!gate.ok) {
      sendJson(res, statusFor(gate.error), { ok: false, error: gate.error }, origin);
      return;
    }
    sendJson(res, 200, { ok: true, port: state.port, protocolVersion: BRIDGE_PROTOCOL_VERSION }, origin);
    return;
  }

  if (routePath === "/report") {
    const result = validateReport({ tokenHeader, expectedToken: state.token, body: parsed });
    if (!result.ok) {
      sendJson(res, statusFor(result.error), { ok: false, error: result.error }, origin);
      return;
    }
    await state.onReport?.(result.report);
    sendJson(res, 200, { ok: true }, origin);
    return;
  }

  const result = validatePush({ tokenHeader, expectedToken: state.token, body: parsed });
  if (!result.ok) {
    sendJson(res, statusFor(result.error), { ok: false, error: result.error }, origin);
    return;
  }
  try {
    await state.queue.enqueue({ ...result.item, enqueuedAt: new Date().toISOString() });
  } catch (error) {
    if (!(error instanceof DuplicateDraftError)) throw error;
    sendJson(res, 409, { ok: false, error: error.message }, origin);
    return;
  }
  sendJson(res, 200, { ok: true }, origin);
}

function portCandidates(preferredPort: number | undefined): number[] {
  if (
    typeof preferredPort !== "number" ||
    !Number.isInteger(preferredPort) ||
    preferredPort < 1 ||
    preferredPort > 65535
  ) {
    return [0];
  }
  const list: number[] = [];
  for (let offset = 0; offset < BRIDGE_PORT_SCAN_RANGE; offset++) {
    const candidate = preferredPort + offset;
    if (candidate <= 65535) list.push(candidate);
  }
  return list;
}

function listenOnce(server: LoopbackServer, port: number): Promise<LoopbackAddress> {
  return new Promise((resolve, reject) => {
    const onError = (err: Error) => {
      server.removeListener("listening", onListening);
      reject(err instanceof Error ? err : new Error(String(err)));
    };
    const onListening = () => {
      server.removeListener("error", onError);
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        reject(new Error("bridge did not bind a TCP port"));
        return;
      }
      resolve(addr);
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, "127.0.0.1");
  });
}

/**
 * Listen on 127.0.0.1 only. Tries `options.preferredPort` (+ fallback window) when given,
 * or port 0 (OS-assigned) when omitted. the queue defaults to memory for isolated tests.
 */
export async function startBridge(
  token: string,
  queue: DraftQueue = new DraftQueue(),
  options: BridgeOptions = {},
): Promise<BridgeHandle> {
  const state: BridgeState = {
    token,
    queue,
    port: 0,
    onReport: options.onReport,
    getRules: options.getRules,
  };
  const createHttpServer = () =>
    openServer((req, res) => {
      void handle(req, res, state).catch(() => {
        if (!res.headersSent) sendJson(res, 500, { ok: false, error: "bridge error" });
      });
    });

  let lastError: unknown = null;
  for (const candidate of portCandidates(options.preferredPort)) {
    const server = createHttpServer();
    try {
      const addr = await listenOnce(server, candidate);
      state.port = addr.port;
      return {
        address: addr.address,
        port: addr.port,
        setToken(next: string) {
          state.token = next;
        },
        stop() {
          return new Promise((done, fail) => {
            server.close((err) => (err ? fail(new Error(err.message)) : done()));
            server.closeAllConnections();
          });
        },
      };
    } catch (err) {
      lastError = err;
      const code = err instanceof Error && "code" in err ? err.code : undefined;
      try {
        server.close();
      } catch {
        // ignore unstarted server close
      }
      if (candidate !== 0 && (code === "EADDRINUSE" || code === "EACCES")) {
        continue;
      }
      throw err;
    }
  }
  throw new Error("本地桥可用端口已耗尽，请在设置中更换首选端口。 " + String(lastError));
}
