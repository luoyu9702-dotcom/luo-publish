export type Domain = string;

export type IngestDirs = {
  rawSourcesDir?: string;
  wikiDir?: string;
};

export type IngestPlan = {
  rawDest: string;
  sourceWikiPath: string;
  indexStub: string;
  logLine: string;
};

function shanghaiPart(parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes): string {
  const found = parts.find((part) => part.type === type);
  if (!found) throw new Error(`missing date part ${type}`);
  return found.value;
}

/** `YYYY-MM-DD HH:mm` in Asia/Shanghai. */
export function formatShanghaiStamp(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const year = shanghaiPart(parts, "year");
  const month = shanghaiPart(parts, "month");
  const day = shanghaiPart(parts, "day");
  const hour = shanghaiPart(parts, "hour");
  const minute = shanghaiPart(parts, "minute");
  return `${year}-${month}-${day} ${hour}:${minute}`;
}

function cleanDir(raw: string | undefined, fallback: string): string {
  const trimmed = (raw ?? "").trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  return trimmed || fallback;
}

export function planIngest(_vaultRoot: string, notePath: string, domain: Domain, dirs: IngestDirs = {}): IngestPlan {
  const base = notePath.split(/[/\\]/).pop()!.replace(/\.md$/i, "");
  const rawBase = cleanDir(dirs.rawSourcesDir, "raw/sources");
  const wikiBase = cleanDir(dirs.wikiDir, "wiki");
  const rawDest = `${rawBase}/${domain}/${base}.md`;
  const sourceWikiPath = `${wikiBase}/sources/${base}.md`;
  const stamp = formatShanghaiStamp(new Date());
  const logLine = `## [${stamp} Asia/Shanghai] ingest | ${base}`;
  const indexStub = `- [${base}](sources/${base}.md)`;
  return { rawDest, sourceWikiPath, indexStub, logLine };
}
