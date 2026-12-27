import { normalizePath, TFile, type Vault } from "obsidian";
import { humanTitle, normalizeImageLinks, sanitizePublishBody, shapeDraft } from "./publish-body";
import { ALL_PLATFORMS, PLATFORM_LABEL, PLATFORMS as PLATFORM_IDS, type Platform } from "./platforms";
import { DEFAULT_OUTBOX_DIR, sanitizeVaultDir } from "./settings";

export type { Platform };

export const PLATFORMS: readonly Platform[] = PLATFORM_IDS;

/** Platforms the bridge/extension can fill (all 10 registered platforms). */
export const FILLABLE_PLATFORMS: readonly Platform[] = ALL_PLATFORMS;

/** Keys that may appear in status.json. One per registered platform. */
export type StatusKey = Platform;

export const KNOWN_STATUS_KEYS: readonly string[] = [...ALL_PLATFORMS];

export type DraftState = "generated" | "queued" | "filled" | "saved" | "published" | "failed" | "login_required" | "needs_review";

export const DRAFT_STATE_LABELS: Record<DraftState, string> = {
  generated: "已生成",
  queued: "已入队",
  filled: "已填入",
  saved: "已保存",
  published: "已发布",
  failed: "失败",
  login_required: "待登录",
  needs_review: "待核对",
};

export const STATUS_KEY_LABELS: Record<string, string> = { ...PLATFORM_LABEL };

export type StatusJson = Record<string, DraftState>;

export function initialStatus(keys: readonly StatusKey[] = PLATFORMS): StatusJson {
  const status: StatusJson = {};
  for (const key of keys) status[key] = "generated";
  return status;
}

function header(platform: string, slug: string, title: string): string {
  return `---
platform: ${platform}
slug: ${JSON.stringify(slug)}
title: ${JSON.stringify(title)}
---

`;
}

/**
 * Build one draft file per platform and collect the clamp/limit notes. Notes come
 * from shapeDraft (title truncation, body too short for B站, etc.) so the caller can
 * surface them in a Notice after writing the task folder.
 */
export function buildOutboxWithNotes(
  slug: string,
  body: string,
  titleHint: string,
  titleOverrides: Partial<Record<Platform, string>> = {},
  platforms: readonly Platform[] = PLATFORMS,
): { files: Record<string, string>; notes: string[] } {
  const title = humanTitle(body, titleHint);
  const article = normalizeImageLinks(sanitizePublishBody(body, title));
  const files: Record<string, string> = {};
  const notes: string[] = [];
  for (const platform of platforms) {
    const item = shapeDraft(platform, titleOverrides[platform] ?? title, article);
    files[platform] = `${header(platform, slug, item.title)}${item.markdown}`;
    if (platform === "x" || platform === "jike" || platform === "weibo" || platform === "xiaohongshu") {
      const images = article.match(/!\[[^\]]*]\([^)]+\)/g);
      if (images) files[platform] += "\n" + images.join("\n") + "\n";
    }
    notes.push(...item.notes);
  }
  return { files, notes };
}

export function buildOutbox(
  slug: string,
  body: string,
  titleHint: string,
  titleOverrides: Partial<Record<Platform, string>> = {},
  platforms: readonly Platform[] = PLATFORMS,
): Record<string, string> {
  return buildOutboxWithNotes(slug, body, titleHint, titleOverrides, platforms).files;
}

/** Filename-safe slug from any text. Throws instead of writing an unusable folder name. */
export function slugFromText(value: string): string {
  const slug = value.trim().replace(/\s+/g, "-").replace(/[\\/:*?"<>|]/g, "");
  if (!slug || slug === "." || slug === "..") {
    throw new Error("无法从笔记名得到 slug");
  }
  return slug;
}

export function slugFromBasename(basename: string): string {
  return slugFromText(basename);
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Task folder names present in the vault, from `<outboxDir>/<slug>/status.json` paths. */
export function listOutboxSlugs(paths: readonly string[], outboxDir = DEFAULT_OUTBOX_DIR): string[] {
  const base = sanitizeVaultDir(outboxDir, DEFAULT_OUTBOX_DIR);
  const re = new RegExp(`^${escapeRegex(base)}\\/([^/]+)\\/status\\.json$`);
  const slugs = new Set<string>();
  for (const rawPath of paths) {
    const match = re.exec(rawPath.replace(/\\/g, "/"));
    const slug = match?.[1];
    if (slug) slugs.add(slug);
  }
  return [...slugs].sort((a, b) => a.localeCompare(b));
}

export function titleFromNote(markdown: string, fallback: string): string {
  return humanTitle(markdown, fallback);
}

async function ensureParentFolders(vault: Vault, filePath: string): Promise<void> {
  const parts = normalizePath(filePath).split("/");
  parts.pop();
  let current = "";
  for (const part of parts) {
    if (!part) continue;
    current = current ? `${current}/${part}` : part;
    if (vault.getAbstractFileByPath(current)) continue;
    await vault.createFolder(current);
  }
}

export type OutboxWriteResult = { dir: string; notes: string[] };

export async function writeOutbox(
  vault: Vault,
  slug: string,
  body: string,
  title: string,
  sourcePath = "",
  titleOverrides: Partial<Record<Platform, string>> = {},
  outboxDir = DEFAULT_OUTBOX_DIR,
  platforms: readonly Platform[] = PLATFORMS,
  extend = false,
): Promise<OutboxWriteResult> {
  if (!slug || slug.includes("/") || slug.includes("\\") || slug === "." || slug === "..") {
    throw new Error(`无效的 slug：${slug}`);
  }
  const base = sanitizeVaultDir(outboxDir, DEFAULT_OUTBOX_DIR);
  const dir = normalizePath(`${base}/${slug}`);
  const statusPath = normalizePath(`${dir}/status.json`);
  const existing = vault.getAbstractFileByPath(statusPath);
  if (existing && !(existing instanceof TFile)) throw new Error("状态路径指向文件夹");
  if (existing && !extend) {
    throw new Error(`分发任务已存在，未覆盖：${dir}`);
  }
  const parse = (text: string): Record<string, unknown> => {
    const data: unknown = JSON.parse(text);
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("分发状态格式无效");
    const record = data as Record<string, unknown>;
    if (record.source && sourcePath && record.source !== sourcePath) throw new Error("同名分发任务属于其他笔记");
    return record;
  };
  if (existing) parse(await vault.read(existing));
  const notes: string[] = [];
  const ready: Platform[] = [];
  for (const platform of platforms) {
    const path = normalizePath(dir + "/" + platform + ".md");
    try {
      if (!extend || !vault.getAbstractFileByPath(path)) {
        const draft = buildOutboxWithNotes(slug, body, title, titleOverrides, [platform]);
        await ensureParentFolders(vault, path);
        await vault.create(path, draft.files[platform] ?? "");
        notes.push(...draft.notes);
      }
      ready.push(platform);
    } catch (err) {
      if (!extend) throw err;
      notes.push(PLATFORM_LABEL[platform] + "：" + String(err));
    }
  }
  if (!ready.length && platforms.length) throw new Error(notes.join("\n"));
  const merge = (text: string) => {
    const meta = parse(text);
    for (const key of ready) meta[key] ??= "generated";
    if (sourcePath) meta.source ??= sourcePath;
    return JSON.stringify(meta, null, 2) + "\n";
  };
  if (existing) {
    if (vault.process) await vault.process(existing, merge);
    else await vault.modify(existing, merge(await vault.read(existing)));
  } else {
    await ensureParentFolders(vault, statusPath);
    await vault.create(statusPath, merge("{}"));
  }
  return { dir, notes };
}

export async function createOutboxFromNote(
  vault: Vault,
  file: TFile,
  titleOverrides: Partial<Record<Platform, string>> = {},
  outboxDir = DEFAULT_OUTBOX_DIR,
  platforms: readonly Platform[] = PLATFORMS,
  extend = false,
): Promise<OutboxWriteResult> {
  const body = await vault.read(file);
  const title = titleFromNote(body, file.basename);
  const slug = slugFromBasename(file.basename);
  return writeOutbox(vault, slug, body, title, file.path, titleOverrides, outboxDir, platforms, extend);
}
