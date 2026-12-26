import { normalizePath, TFile, type Vault } from "obsidian";
import { planIngest } from "./ingest";
import { DEFAULT_DOMAINS, DEFAULT_RAW_SOURCES_DIR, DEFAULT_WIKI_DIR, sanitizeVaultDir } from "./settings";

const FALLBACK_DOMAIN_IDS: readonly string[] = [
  ...DEFAULT_DOMAINS.map((d) => d.id),
  "ai-tools",
  "ai-agents",
  "quant",
  "overseas-accounts",
  "digital-human",
];

export type IngestLookupOptions = {
  rawSourcesDir?: string;
  wikiDir?: string;
  domains?: readonly string[];
};

function noteBase(notePath: string): string {
  return notePath.split(/[/\\]/).pop()?.replace(/\.md$/i, "") ?? "";
}

function rawPathFromWiki(markdown: string): string | null {
  const fence = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown);
  const line = /^raw_path:\s*(.+)$/m.exec(fence?.[1] ?? "");
  if (!line?.[1]) return null;
  const raw = line[1].trim();
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === "string" ? parsed : null;
  } catch {
    return raw.replace(/^["']|["']$/g, "");
  }
}

/** Vault-relative raw path that stays inside the configured rawSourcesDir. */
function existingRaw(vault: Vault, rel: string, rawBase: string): string | null {
  if (rel.split(/[/\\]/).includes("..")) return null;
  const normalized = normalizePath(rel);
  if (!normalized.startsWith(`${rawBase}/`)) return null;
  return vault.getAbstractFileByPath(normalized) ? normalized : null;
}

/**
 * Vault-relative raw path when this note was already ingested, otherwise null.
 * Uses Obsidian's Vault API and respects custom raw/wiki directories.
 */
export async function findIngestedRawPath(
  vault: Vault,
  notePath: string,
  options: IngestLookupOptions = {},
): Promise<string | null> {
  const base = noteBase(notePath);
  if (!base || base === "." || base === "..") return null;
  const rawBase = sanitizeVaultDir(options.rawSourcesDir, DEFAULT_RAW_SOURCES_DIR);
  const wikiBase = sanitizeVaultDir(options.wikiDir, DEFAULT_WIKI_DIR);

  const wikiPath = normalizePath(`${wikiBase}/sources/${base}.md`);
  const wikiFile = vault.getAbstractFileByPath(wikiPath);
  if (wikiFile instanceof TFile) {
    try {
      const linked = rawPathFromWiki(await vault.read(wikiFile));
      if (linked) {
        const found = existingRaw(vault, linked, rawBase);
        if (found) return found;
      }
    } catch {
      // Unreadable wiki stub. Fall through to the raw copies.
    }
  }

  const domainIds = options.domains && options.domains.length > 0 ? options.domains : FALLBACK_DOMAIN_IDS;
  for (const domain of domainIds) {
    const planned = planIngest("", `${base}.md`, domain, { rawSourcesDir: rawBase, wikiDir: wikiBase });
    const found = existingRaw(vault, planned.rawDest, rawBase);
    if (found) return found;
  }
  return null;
}
