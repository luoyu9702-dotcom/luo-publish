import { DEFAULT_BRIDGE_PORT } from "./bridge-server";
import type { Platform } from "./outbox";
import { ACCOUNT_FIELDS, PLATFORM_META } from "./platforms";

export type AccountSettings = {
  x?: string;
  xiaohongshu?: string;
  bilibili?: string;
  csdn?: string;
  zhihu?: string;
  juejin?: string;
  wechat?: string;
  weibo?: string;
  toutiao?: string;
  jike?: string;
};

export const DEFAULT_ACCOUNTS: AccountSettings = {};

/**
 * Auto-publish is off everywhere until the user turns it on, per platform.
 * When a platform is on, the extension clicks that platform's publish button
 * right after filling the draft. There is no undo on the platforms.
 */
export type AutoPublishSettings = {
  enabled: boolean;
  platforms: Record<Platform, boolean>;
};

export const DEFAULT_AUTO_PUBLISH: AutoPublishSettings = {
  enabled: false,
  platforms: Object.fromEntries(PLATFORM_META.map((meta) => [meta.id, false])) as Record<Platform, boolean>,
};

export const DEFAULT_OUTBOX_DIR = "raw/outbox";
export const DEFAULT_RAW_SOURCES_DIR = "raw/sources";
export const DEFAULT_WIKI_DIR = "wiki";

export type DomainChoice = { id: string; label: string };

export const DEFAULT_DOMAINS: readonly DomainChoice[] = [
  { id: "tech", label: "技术" },
  { id: "notes", label: "笔记" },
  { id: "essay", label: "随笔" },
  { id: "inbox", label: "收件箱" },
];

export type WorkspaceSettings = {
  /** Vault-relative folder where per-platform drafts and status.json are written. */
  outboxDir: string;
  /** Optional raw/wiki archive workflow. Off by default so any vault works out of the box. */
  enableIngest: boolean;
  /** Block One-click Distribute/Publish until the note has an ingested raw copy. */
  requireIngest: boolean;
  rawSourcesDir: string;
  wikiDir: string;
  domains: DomainChoice[];
};

export const DEFAULT_WORKSPACE: WorkspaceSettings = {
  outboxDir: DEFAULT_OUTBOX_DIR,
  enableIngest: false,
  requireIngest: false,
  rawSourcesDir: DEFAULT_RAW_SOURCES_DIR,
  wikiDir: DEFAULT_WIKI_DIR,
  domains: [...DEFAULT_DOMAINS],
};

/** Read-only settings label. The extension pairs with this loopback URL. */
export function bridgeListenLabel(port: number | null | undefined): string {
  if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535) return "桥未启动";
  return `http://127.0.0.1:${port}`;
}

/** Platform account fields come from the single platform registry. */
export { ACCOUNT_FIELDS };

const PLATFORM_KEYS = ACCOUNT_FIELDS.map((field) => field.id);

export type DataStore = {
  loadData(): Promise<unknown>;
  saveData(data: unknown): Promise<void>;
};

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  return {};
}

export function normalizeAccounts(input: AccountSettings): AccountSettings {
  const next: AccountSettings = {};
  for (const key of PLATFORM_KEYS) {
    const value = input[key]?.trim();
    if (value) next[key] = value;
  }
  return next;
}

export function readAccounts(data: unknown): AccountSettings {
  const record = asRecord(asRecord(data).accounts);
  const accounts: AccountSettings = {};
  for (const key of PLATFORM_KEYS) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) accounts[key] = value.trim();
  }
  return accounts;
}

export async function loadAccounts(store: Pick<DataStore, "loadData">): Promise<AccountSettings> {
  return readAccounts(await store.loadData());
}

export async function saveAccounts(store: DataStore, accounts: AccountSettings): Promise<void> {
  const data = asRecord(await store.loadData());
  await store.saveData({ ...data, accounts: normalizeAccounts(accounts) });
}

/** Only platforms flagged autoPublishable can auto-publish; CSDN/知乎/掘金 stay fill-only. */
const AUTO_PLATFORM_KEYS: readonly Platform[] = PLATFORM_META.filter((meta) => meta.autoPublishable).map(
  (meta) => meta.id,
);

function readBool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

export function readAutoPublish(data: unknown): AutoPublishSettings {
  const record = asRecord(data);
  const stored = asRecord(record.autoPublish);
  const platforms = asRecord(stored.platforms);
  const next: AutoPublishSettings = {
    enabled: readBool(stored.enabled, DEFAULT_AUTO_PUBLISH.enabled),
    platforms: { ...DEFAULT_AUTO_PUBLISH.platforms },
  };
  for (const key of AUTO_PLATFORM_KEYS) {
    next.platforms[key] = readBool(platforms[key], DEFAULT_AUTO_PUBLISH.platforms[key]);
  }
  return next;
}

export async function loadAutoPublish(store: Pick<DataStore, "loadData">): Promise<AutoPublishSettings> {
  return readAutoPublish(await store.loadData());
}

export async function saveAutoPublish(store: DataStore, settings: AutoPublishSettings): Promise<void> {
  const data = asRecord(await store.loadData());
  const next: AutoPublishSettings = {
    enabled: settings.enabled,
    platforms: { ...DEFAULT_AUTO_PUBLISH.platforms },
  };
  for (const key of AUTO_PLATFORM_KEYS) {
    next.platforms[key] = settings.platforms[key] === true;
  }
  await store.saveData({ ...data, autoPublish: next });
}

/** Platforms that will really be published without a second look. Empty when the master switch is off. */
export function autoPublishPlatforms(settings: AutoPublishSettings): Platform[] {
  if (!settings.enabled) return [];
  return AUTO_PLATFORM_KEYS.filter((key) => settings.platforms[key] === true);
}

export function normalizeBridgePort(value: unknown): number {
  const num = typeof value === "number" ? value : typeof value === "string" ? Number(value.trim()) : NaN;
  if (Number.isInteger(num) && num >= 1024 && num <= 65535) return num;
  return DEFAULT_BRIDGE_PORT;
}

export function readBridgePort(data: unknown): number {
  return normalizeBridgePort(asRecord(data).bridgePort);
}

export async function loadBridgePort(store: Pick<DataStore, "loadData">): Promise<number> {
  return readBridgePort(await store.loadData());
}

export async function saveBridgePort(store: DataStore, port: number): Promise<number> {
  const normalized = normalizeBridgePort(port);
  const data = asRecord(await store.loadData());
  await store.saveData({ ...data, bridgePort: normalized });
  return normalized;
}

/** Vault-relative folder without leading/trailing slashes or `..` segments. */
export function sanitizeVaultDir(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const normalized = value
    .trim()
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .replace(/^\/+|\/+$/g, "");
  if (!normalized) return fallback;
  const segments = normalized.split("/");
  if (segments.some((seg) => !seg || seg === "." || seg === ".." || /[<>:"|?*]/.test(seg))) {
    return fallback;
  }
  return normalized;
}

function isValidDomainSlug(id: string): boolean {
  return /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/.test(id);
}

/** Parse `slug:Label, other:标签` or bare `slug1, slug2` into non-empty domain choices. */
export function parseDomainsSpec(input: string): DomainChoice[] {
  const seen = new Set<string>();
  const out: DomainChoice[] = [];
  for (const rawEntry of input.split(/[,，\n]/)) {
    const entry = rawEntry.trim();
    if (!entry) continue;
    const colonIdx = entry.indexOf(":") >= 0 ? entry.indexOf(":") : entry.indexOf("：");
    const rawId = (colonIdx >= 0 ? entry.slice(0, colonIdx) : entry).trim();
    const rawLabel = (colonIdx >= 0 ? entry.slice(colonIdx + 1) : rawId).trim();
    if (!isValidDomainSlug(rawId) || seen.has(rawId)) continue;
    seen.add(rawId);
    out.push({ id: rawId, label: rawLabel || rawId });
  }
  return out.length > 0 ? out : [...DEFAULT_DOMAINS];
}

export function formatDomainsSpec(domains: readonly DomainChoice[]): string {
  return domains.map((d) => (d.label && d.label !== d.id ? `${d.id}:${d.label}` : d.id)).join(", ");
}

function readDomains(raw: unknown): DomainChoice[] {
  if (typeof raw === "string") return parseDomainsSpec(raw);
  if (!Array.isArray(raw)) return [...DEFAULT_DOMAINS];
  const seen = new Set<string>();
  const out: DomainChoice[] = [];
  for (const item of raw) {
    const rec = asRecord(item);
    const id = typeof rec.id === "string" ? rec.id.trim() : "";
    const label = typeof rec.label === "string" && rec.label.trim() ? rec.label.trim() : id;
    if (!isValidDomainSlug(id) || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, label });
  }
  return out.length > 0 ? out : [...DEFAULT_DOMAINS];
}

export function readWorkspace(data: unknown): WorkspaceSettings {
  const stored = asRecord(asRecord(data).workspace);
  const enableIngest = readBool(stored.enableIngest, DEFAULT_WORKSPACE.enableIngest);
  return {
    outboxDir: sanitizeVaultDir(stored.outboxDir, DEFAULT_OUTBOX_DIR),
    enableIngest,
    requireIngest: enableIngest && readBool(stored.requireIngest, DEFAULT_WORKSPACE.requireIngest),
    rawSourcesDir: sanitizeVaultDir(stored.rawSourcesDir, DEFAULT_RAW_SOURCES_DIR),
    wikiDir: sanitizeVaultDir(stored.wikiDir, DEFAULT_WIKI_DIR),
    domains: readDomains(stored.domains),
  };
}

export async function loadWorkspace(store?: Partial<Pick<DataStore, "loadData">> | null): Promise<WorkspaceSettings> {
  if (!store || typeof store.loadData !== "function") return { ...DEFAULT_WORKSPACE, domains: [...DEFAULT_DOMAINS] };
  return readWorkspace(await store.loadData());
}

export async function saveWorkspace(store: DataStore, settings: Partial<WorkspaceSettings>): Promise<WorkspaceSettings> {
  const data = asRecord(await store.loadData());
  const current = readWorkspace(data);
  const merged = readWorkspace({ workspace: { ...current, ...settings } });
  await store.saveData({ ...data, workspace: merged });
  return merged;
}
