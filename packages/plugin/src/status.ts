import {parseSnapshot} from "./draft-tools";
import { normalizePath, requestUrl, TFile, type Vault } from "obsidian";
import {
  DRAFT_STATE_LABELS,
  KNOWN_STATUS_KEYS,
  PLATFORMS,
  STATUS_KEY_LABELS,
  listOutboxSlugs,
  type DraftState,
  type Platform,
  type StatusJson,
  type StatusKey,
} from "./outbox";
import { ALL_PLATFORMS, PLATFORM_META, platformMeta } from "./platforms";
import { dropImageLines, PLATFORM_LABEL, publishArticle } from "./publish-body";
import { renderSemanticHtml } from "./renderers/rich-html";
import { renderWechatHtml } from "./renderers/wechat-html";
import type { FillReport, PushItem } from "./bridge-server";
import { attachImages, type PushImage } from "./images";
import { DEFAULT_OUTBOX_DIR, sanitizeVaultDir } from "./settings";

export const PLATFORM_CHOICES: { id: Platform; label: string }[] = PLATFORMS.map((id) => ({
  id,
  label: PLATFORM_LABEL[id],
}));

/** Re-exported so callers can keep importing the task-folder helper from status. */
export { listOutboxSlugs };

export type BridgeEndpoint = { port: number; token: string };

export type DraftPush = {
  platform: Platform;
  title: string;
  markdown: string;
  imagePaths?: string[];
  slug?: string;
};

const STATES = new Set<DraftState>(["generated", "queued", "filled", "saved", "published", "failed", "login_required", "needs_review"]);

export function suggestSlugs(slugs: readonly string[], query: string): string[] {
  const q = query.trim().toLowerCase();
  return slugs.filter((slug) => !q || slug.toLowerCase().includes(q));
}

export function suggestPlatforms(query: string): Platform[] {
  const q = query.trim().toLowerCase();
  return PLATFORM_CHOICES.filter((choice) => {
    if (!q) return true;
    return choice.id.toLowerCase().includes(q) || choice.label.toLowerCase().includes(q);
  }).map((choice) => choice.id);
}

export function draftToPush(platform: Platform, text: string, slug?: string): DraftPush {
  const published = publishArticle(platform, text);
  const title = published.title;
  const markdown = published.markdown;
  const imagePaths = [...published.article.matchAll(/!\[[^\]]*]\(([^)\s]+)\)/g)]
    .map((found) => found[1])
    .filter((image): image is string => typeof image === "string" && image.length > 0);
  const item: DraftPush = { platform, title, markdown };
  if (imagePaths.length > 0) item.imagePaths = imagePaths;
  if (slug !== undefined) item.slug = slug;
  return item;
}

function assertSlug(slug: string): void {
  if (!slug || slug.includes("/") || slug.includes("\\") || slug === "." || slug === "..") {
    throw new Error(`无效的 slug：${slug}`);
  }
}

function assertPlatform(platform: string): asserts platform is Platform {
  if (!(ALL_PLATFORMS as readonly string[]).includes(platform)) {
    throw new Error(`未知平台：${platform}`);
  }
}

function assertStatusKey(key: string): asserts key is StatusKey {
  if (!KNOWN_STATUS_KEYS.includes(key)) {
    throw new Error(`未知平台：${key}`);
  }
}

/**
 * Status is a loose map of known platform keys to states. Unknown keys (source, errors,
 * platforms this build does not know) and invalid values are ignored so a missing/extra key never breaks the read.
 */
export function parseStatus(text: string): StatusJson {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("分发状态无法读取");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("分发状态无法读取");
  const record = parsed as Record<string, unknown>;
  const status: StatusJson = {};
  for (const [key, value] of Object.entries(record)) {
    if (!KNOWN_STATUS_KEYS.includes(key)) continue;
    status[key] = typeof value === "string" && STATES.has(value as DraftState) ? (value as DraftState) : "generated";
  }
  return status;
}

async function readStatusFile(
  vault: Vault,
  slug: string,
  outboxDir = DEFAULT_OUTBOX_DIR,
): Promise<{ file: TFile; status: StatusJson }> {
  assertSlug(slug);
  const base = sanitizeVaultDir(outboxDir, DEFAULT_OUTBOX_DIR);
  const path = normalizePath(`${base}/${slug}/status.json`);
  const file = vault.getAbstractFileByPath(path);
  if (!(file instanceof TFile)) throw new Error(`未找到分发任务：${slug}`);
  const text = await vault.read(file);
  return { file, status: parseStatus(text) };
}

/** Current per-platform states for one task. Throws when the task is missing or unreadable. */
export async function readStatus(vault: Vault, slug: string, outboxDir = DEFAULT_OUTBOX_DIR): Promise<StatusJson> {
  const { status } = await readStatusFile(vault, slug, outboxDir);
  return status;
}

export async function markQueued(
  vault: Vault,
  slug: string,
  platform: Platform,
  outboxDir = DEFAULT_OUTBOX_DIR,
): Promise<StatusJson> {
  return writeState(vault, slug, platform, "queued", undefined, outboxDir);
}

export async function markFilled(
  vault: Vault,
  slug: string,
  platform: Platform,
  outboxDir = DEFAULT_OUTBOX_DIR,
): Promise<StatusJson> {
  return writeState(vault, slug, platform, "filled", undefined, outboxDir);
}

export async function markPublished(
  vault: Vault,
  slug: string,
  key: StatusKey,
  outboxDir = DEFAULT_OUTBOX_DIR,
): Promise<StatusJson> {
  return writeState(vault, slug, key, "published", undefined, outboxDir);
}

async function writeState(
  vault: Vault,
  slug: string,
  key: StatusKey,
  state: DraftState,
  error?: string,
  outboxDir = DEFAULT_OUTBOX_DIR,
): Promise<StatusJson> {
  assertStatusKey(key);
  const { file } = await readStatusFile(vault, slug, outboxDir);
  const update = (text: string) => {
    const raw: unknown = JSON.parse(text);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("分发状态格式无效");
    const record = raw as Record<string, unknown>;
    const next: Record<string, unknown> = { ...record, [key]: state };
    // Keep failure reasons per platform; clear them once the platform moves on.
    const errors =
      record.errors && typeof record.errors === "object" && !Array.isArray(record.errors)
        ? { ...(record.errors as Record<string, string>) }
        : {};
    if (["failed", "login_required", "needs_review"].includes(state) && error) errors[key] = error;
    else delete errors[key];
    if (Object.keys(errors).length > 0) next.errors = errors;
    else delete next.errors;
    return JSON.stringify(next, null, 2) + "\n";
  };
  if (vault.process) return parseStatus(await vault.process(file, update));
  const text = update(await vault.read(file));
  await vault.modify(file, text);
  return parseStatus(text);
}

/**
 * Apply a fill/publish report from the browser extension.
 * fill ok → filled; fill failure → failed, login_required or needs_review; publish ok → published; publish fail → filled (still in the editor).
 */
export async function applyFillReport(
  vault: Vault,
  report: FillReport,
  outboxDir = DEFAULT_OUTBOX_DIR,
): Promise<StatusJson> {
  assertSlug(report.slug);
  assertPlatform(report.platform);
  if (report.stage !== "fill" && report.stage !== "publish") throw new Error("未知的回报阶段");
  if (typeof report.ok !== "boolean") throw new Error("回报结果无效");
  let state: DraftState;
  if (!report.ok && report.stage === "fill") {
    const reason = report.reason ?? "";
    if (/请先登录|未检测到公众号后台会话/.test(reason)) state = "login_required";
    else if (/读回|勿重复分发|已停止写入|防止覆盖/.test(reason)) state = "needs_review";
    else state = "failed";
  }
  else if (!report.ok) state = "filled";
  else state = report.stage === "publish" ? "published" : report.saved === true ? "saved" : "filled";
  return writeState(vault, report.slug, report.platform, state, report.ok ? undefined : report.reason, outboxDir);
}

/** One line per key actually present in the status, e.g. "小红书：已填入". */
export function statusLines(status: StatusJson): string[] {
  return Object.keys(status).map((key) => {
    const label = STATUS_KEY_LABELS[key] ?? PLATFORM_LABEL[key as Platform] ?? key;
    const state = status[key];
    return `${label}：${state ? DRAFT_STATE_LABELS[state] : state}`;
  });
}

/** Per-platform failure reasons written by the extension report, if any. */
export async function readErrors(
  vault: Vault,
  slug: string,
  outboxDir = DEFAULT_OUTBOX_DIR,
): Promise<Record<string, string>> {
  assertSlug(slug);
  const base = sanitizeVaultDir(outboxDir, DEFAULT_OUTBOX_DIR);
  const file = vault.getAbstractFileByPath(normalizePath(`${base}/${slug}/status.json`));
  if (!(file instanceof TFile)) return {};
  try {
    const parsed: unknown = JSON.parse(await vault.read(file));
    const errors = parsed && typeof parsed === "object" ? (parsed as { errors?: unknown }).errors : undefined;
    if (!errors || typeof errors !== "object" || Array.isArray(errors)) return {};
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(errors)) {
      if (typeof value === "string" && value) out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Candidate directories for resolving image paths in a draft. The task folder comes
 * first, then the source folder the note came from.
 */
async function sourceDirsOf(vault: Vault, slug: string, outboxDir = DEFAULT_OUTBOX_DIR): Promise<string[]> {
  const base = sanitizeVaultDir(outboxDir, DEFAULT_OUTBOX_DIR);
  const dirs: string[] = [normalizePath(`${base}/${slug}`)];
  try {
    const file = vault.getAbstractFileByPath(normalizePath(`${base}/${slug}/status.json`));
    if (file instanceof TFile) {
      const parsed: unknown = JSON.parse(await vault.read(file));
      const source = parsed && typeof parsed === "object" ? (parsed as { source?: unknown }).source : undefined;
      if (typeof source === "string" && source.trim()) {
        const parts = source.split("/");
        parts.pop();
        const sourceDir = parts.join("/");
        if (sourceDir) dirs.push(sourceDir);
      }
    }
  } catch {
    // resolution still works with just the task folder
  }
  return dirs;
}

/** Platforms where the extension can drive a real file input. Others keep the markdown image lines. */
const IMAGE_PLATFORMS: readonly Platform[] = PLATFORM_META.filter((m) => m.supportsImages).map((m) => m.id);

export type PushDraftExtras = {
  persist?: boolean;
  summary?: string;
  cover?: PushImage;
  /** Pre-rendered rich HTML (e.g., inline-CSS WeChat theme output). */
  html?: string;
  /** Generated images (e.g., Xiaohongshu 3:4 cards) used when the note has no inline vault images. */
  generatedImages?: PushImage[];
};

/** POST /push on the plugin's 127.0.0.1 bridge, then mark that platform queued. */
export async function pushDraft(
  vault: Vault,
  slug: string,
  platform: Platform,
  endpoint: BridgeEndpoint,
  autoPublish = false,
  onNotes?: (notes: string[]) => void,
  outboxDir = DEFAULT_OUTBOX_DIR,
  extras?: PushDraftExtras,
): Promise<StatusJson> {
  assertSlug(slug);
  assertPlatform(platform);
  if (!Number.isInteger(endpoint.port) || endpoint.port < 1 || endpoint.port > 65535) {
    throw new Error("推送失败：桥端口无效");
  }
  const base = sanitizeVaultDir(outboxDir, DEFAULT_OUTBOX_DIR);
  const draftPath = normalizePath(`${base}/${slug}/${platform}.md`);
  const draft = vault.getAbstractFileByPath(draftPath);
  if (!(draft instanceof TFile)) throw new Error(`未找到草稿：${draftPath}`);
  const item = draftToPush(platform, await vault.read(draft), slug);
  let markdown = item.markdown;
  let images: PushItem["images"];
  const meta = platformMeta(platform);
  if (item.imagePaths && item.imagePaths.length > 0) {
    const wechatFigure=platform==="wechat" && item.imagePaths.length===1 &&
      /(?:^|\n)\s*!\[[^\]]*\]\([^)\n]+\.(?:png|jpe?g|webp)\)\s*$/i.test(item.markdown);
    if (IMAGE_PLATFORMS.includes(platform) || wechatFigure) {
      const attached = await attachImages(vault, item.imagePaths, await sourceDirsOf(vault, slug, base), wechatFigure?1:meta.maxImages);
      if(wechatFigure && !attached.images.length)throw new Error("公众号配图无法读取，请检查文末本地图片");
      if (attached.notes.length > 0) onNotes?.(attached.notes);
      if (attached.images.length > 0) images = attached.images;
      markdown = dropImageLines(markdown);
    } else {
      onNotes?.([`${PLATFORM_LABEL[platform]}：暂不支持自动传图，请在编辑器手动上传`]);
    }
  }
  if ((!images || images.length === 0) && extras?.generatedImages && extras.generatedImages.length > 0) {
    if (IMAGE_PLATFORMS.includes(platform)) {
      images = extras.generatedImages.slice(0, meta.maxImages);
    }
  }
  const wire: PushItem = { platform: item.platform, title: item.title, markdown, slug };
  if (extras?.html) {
    wire.html = extras.html;
  } else if (meta.formatMode === "semantic-html") {
    wire.html = renderSemanticHtml(markdown, item.title);
  } else if (meta.formatMode === "inline-css-html") {
    wire.html = renderWechatHtml(markdown, "clean-classic", item.title);
  }
  if (images) wire.images = images;
  if (autoPublish) wire.autoPublish = true;
  if((extras?.persist || (platform==="wechat" && extras?.cover)) && !autoPublish && ["wechat","weibo","x"].includes(platform)){
    wire.persist=!!extras.persist;
    if(platform==="wechat"){
      wire.summary=extras.summary;
      wire.cover=extras.cover;
    } else if(platform==="x" || platform==="weibo"){
      const path=normalizePath(base+"/"+slug+"/"+platform+".saved.json");
      const snapshot=JSON.stringify(parseSnapshot(JSON.stringify(wire),slug,platform));
      const previous=vault.getAbstractFileByPath(path);
      if(previous instanceof TFile) {
        const old=await vault.read(previous);
        if(old!==snapshot){
          await vault.create(path.replace(/\.json$/, "."+Date.now()+".json"),old);
          await vault.modify(previous,snapshot);
        }
      } else await vault.create(path,snapshot);
    }
  }
  return sendDraft(vault,slug,platform,base,endpoint,wire);
}

/** Restoring a local draft must leave the editor open, never publish or close it. */
export async function restoreDraft(vault:Vault,slug:string,platform:"weibo"|"x",endpoint:BridgeEndpoint,outboxDir:string){
  assertSlug(slug);
  const base=sanitizeVaultDir(outboxDir,DEFAULT_OUTBOX_DIR);
  const file=vault.getAbstractFileByPath(normalizePath(base+"/"+slug+"/"+platform+".saved.json"));
  if(!(file instanceof TFile))throw Error("未找到本地副本");
  const status=await readStatus(vault,slug,base);
  if(status[platform]==="queued")throw Error("请等待当前填稿完成");
  const wire=parseSnapshot(await vault.read(file),slug,platform);
  return sendDraft(vault,slug,platform,base,endpoint,wire);
}

async function sendDraft(vault:Vault,slug:string,platform:Platform,base:string,endpoint:BridgeEndpoint,wire:PushItem){
  if(!Number.isInteger(endpoint.port)||endpoint.port<1||endpoint.port>65535)throw Error("本地桥端口无效");
  let status: number;
  let body: unknown = null;
  try {
    const res = await requestUrl({
      url: `http://127.0.0.1:${endpoint.port}/push`,
      method: "POST",
      contentType: "application/json",
      headers: {
        "x-luo-token": endpoint.token,
      },
      body: JSON.stringify(wire),
      throw: false,
    });
    status = res.status;
    try {
      body = res.json;
    } catch {
      body = null;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "无法连接桥";
    throw new Error(`推送失败：${message}`);
  }
  const record = body && typeof body === "object" ? (body as { ok?: unknown; error?: unknown }) : {};
  if (status < 200 || status >= 300 || record.ok !== true) {
    const error = typeof record.error === "string" ? record.error : `HTTP ${status}`;
    throw new Error(`推送失败：${error}`);
  }
  return markQueued(vault, slug, platform, base);
}
