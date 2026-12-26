import { normalizePath, TFile, type Vault } from "obsidian";
import type { Domain } from "./ingest";

export function buildSourceSummary(input: { title: string; rawPath: string; ingested: string }): string {
  return `---
title: ${JSON.stringify(input.title)}
raw_path: ${JSON.stringify(input.rawPath)}
ingested: ${JSON.stringify(input.ingested)}
---

## 要点
`;
}

export function joinLog(existing: string, logLine: string): string {
  const base = existing.replace(/\s*$/, "");
  if (!base) return `${logLine}\n`;
  return `${base}\n\n${logLine}\n`;
}

export function upsertIndexMarkdown(existing: string, domain: Domain, stub: string): string {
  const normalized = existing.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const heading = `## ${domain}`;
  // Vaults often title a section with prose, e.g. `## AI 工具 ai-tools/`. Match those too
  // so an ingest lands in the existing section instead of starting a duplicate one.
  const exact = lines.findIndex((line) => line.trim() === heading);
  const headingIdx = exact === -1 ? lines.findIndex((line) => line.startsWith("## ") && line.includes(domain)) : exact;
  if (headingIdx === -1) {
    const base = normalized.replace(/\s*$/, "");
    const prefix = base.length > 0 ? `${base}\n\n` : "";
    return `${prefix}${heading}\n\n${stub}\n`;
  }

  let end = lines.length;
  for (let i = headingIdx + 1; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (line.startsWith("## ")) {
      end = i;
      break;
    }
  }

  const section = lines.slice(headingIdx + 1, end);
  if (section.some((line) => line.trim() === stub.trim())) {
    return normalized.endsWith("\n") ? normalized : `${normalized}\n`;
  }

  let insertAt = end;
  while (insertAt > headingIdx + 1 && (lines[insertAt - 1] ?? "").trim() === "") {
    insertAt -= 1;
  }
  const before = lines.slice(0, insertAt);
  const after = lines.slice(end);
  const gap = insertAt === headingIdx + 1 ? ["", stub, ""] : [stub, ""];
  const text = [...before, ...gap, ...after].join("\n");
  return text.endsWith("\n") ? text : `${text}\n`;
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

function asFile(value: { path: string }): TFile {
  if (!(value instanceof TFile)) throw new Error("Expected a file, found a folder");
  return value;
}

/** Copy note bytes. Refuses to overwrite an existing raw file. */
export async function copyNote(vault: Vault, source: TFile, rawDest: string): Promise<void> {
  const dest = normalizePath(rawDest);
  if (vault.getAbstractFileByPath(dest)) {
    throw new Error(`raw 已存在，未覆盖：${dest}`);
  }
  await ensureParentFolders(vault, dest);
  const bytes = await vault.readBinary(source);
  await vault.createBinary(dest, bytes);
}

/** Create the wiki source stub. An existing page is left unchanged. */
export async function writeSourceSummary(
  vault: Vault,
  wikiPath: string,
  markdown: string,
): Promise<"created" | "exists"> {
  const dest = normalizePath(wikiPath);
  if (vault.getAbstractFileByPath(dest)) return "exists";
  await ensureParentFolders(vault, dest);
  await vault.create(dest, markdown);
  return "created";
}

export async function appendLog(vault: Vault, logLine: string, wikiDir = "wiki"): Promise<void> {
  const cleanWiki = wikiDir.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "") || "wiki";
  const path = normalizePath(`${cleanWiki}/log.md`);
  const existing = vault.getAbstractFileByPath(path);
  if (!existing) {
    await ensureParentFolders(vault, path);
    await vault.create(path, joinLog("", logLine));
    return;
  }
  await vault.process(asFile(existing), (data) => joinLog(data, logLine));
}

export async function upsertIndex(vault: Vault, domain: Domain, stub: string, wikiDir = "wiki"): Promise<void> {
  const cleanWiki = wikiDir.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "") || "wiki";
  const path = normalizePath(`${cleanWiki}/index.md`);
  const existing = vault.getAbstractFileByPath(path);
  if (!existing) {
    await ensureParentFolders(vault, path);
    await vault.create(path, upsertIndexMarkdown("", domain, stub));
    return;
  }
  await vault.process(asFile(existing), (data) => upsertIndexMarkdown(data, domain, stub));
}
