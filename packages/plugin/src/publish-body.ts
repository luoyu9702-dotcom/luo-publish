import type { Platform } from "./outbox";
import { PLATFORM_LABEL, PLATFORM_LIMITS } from "./platforms";

const META_KEY = /^(source|author|author_name|post_id|url|created_at|quoted_id|ingested|note)\s*:/i;

export { PLATFORM_LABEL, PLATFORM_LIMITS };

export type ShapedDraft = { title: string; markdown: string; notes: string[] };

/** A filename slug such as 2026-10-23-goan999999-codex-ecc, not a sentence. */
export function isSlugLike(value: string): boolean {
  const text = value.trim();
  if (!text) return true;
  if (/\s/.test(text)) return false;
  return text.includes("-") || /^\d{4}[-_]/.test(text);
}

function unescapeYaml(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    const inner = trimmed.slice(1, -1);
    try {
      const parsed: unknown = JSON.parse(trimmed.startsWith("'") ? JSON.stringify(inner) : trimmed);
      if (typeof parsed === "string") return parsed;
    } catch {
      return inner;
    }
  }
  return trimmed;
}

/** Drop one leading `---` YAML block. The body after it is kept, including blank lines. */
export function stripFrontmatter(markdown: string): string {
  const text = markdown.replace(/^\uFEFF/, "");
  const match = /^---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n?/.exec(text);
  if (!match) return text;
  return text.slice(match[0].length).replace(/^\r?\n/, "");
}

export function firstFrontmatter(markdown: string): string {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown.replace(/^\uFEFF/, ""));
  return match?.[1] ?? "";
}

function yamlScalar(yaml: string, key: string): string {
  const match = new RegExp(`^${key}:\\s*(.+)$`, "m").exec(yaml);
  if (!match?.[1]) return "";
  return unescapeYaml(match[1]);
}

/** One frontmatter scalar, unquoted. Empty string when the key is absent. */
export function frontmatterValue(markdown: string, key: string): string {
  return yamlScalar(firstFrontmatter(markdown), key);
}

function hasMetaKey(yaml: string): boolean {
  return /^(source|author|author_name|post_id|url|created_at|quoted_id|ingested|note|platform|slug|title)\s*:/m.test(
    yaml,
  );
}

/** Remove the opening YAML block, then a following properties block (even under a heading). */
function stripLeadingMetaBlocks(markdown: string): string {
  let body = stripFrontmatter(markdown).replace(/^\n+/, "");
  for (let i = 0; i < 4; i += 1) {
    const match = /^(?:#{1,6}[^\n]*\n+)?---\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n?/.exec(body);
    if (!match || !hasMetaKey(match[1] ?? "")) break;
    body = body.slice(match[0].length).replace(/^\n+/, "");
  }
  return body;
}

function dropMetaLines(markdown: string): string {
  let fence = false;
  const kept: string[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    if (/^```/.test(line.trim())) {
      fence = !fence;
      kept.push(line);
      continue;
    }
    if (!fence && META_KEY.test(line.trim())) continue;
    kept.push(line);
  }
  return kept.join("\n");
}

function stripLeadingSlugHeading(body: string): string {
  const match = /^#{1,6}\s+(\S[^\n]*)\n+/.exec(body);
  if (!match?.[1] || !isSlugLike(match[1].trim())) return body;
  return body.slice(match[0].length);
}

function stripLeadingTitle(body: string, title: string): string {
  const chosen = title.trim();
  if (!chosen) return body;
  const escaped = chosen.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return body.replace(new RegExp(`^ {0,3}#{1,6}[ \\t]+${escaped}(?:[ \\t]+#+)?[ \\t]*(?:\\n+|$)`), "").replace(new RegExp(`^${escaped}\\s*\\n+`), "");
}

/**
 * Publishable article text. Frontmatter and ingest properties are gone.
 * A title that is already sent in its own field is not repeated as the first line.
 * Blank lines between paragraphs stay.
 */
export function sanitizePublishBody(markdown: string, title = ""): string {
  let body = stripLeadingSlugHeading(dropMetaLines(stripLeadingMetaBlocks(markdown)));
  body = stripLeadingTitle(body, title);
  body = body.replace(/^\n+/, "").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").replace(/\s*$/, "");
  return body.length ? `${body}\n` : "";
}

/** Human title: YAML title, else an H1, else the first sentence when the fallback is only a slug. */
export function humanTitle(markdown: string, fallback: string): string {
  const yamlTitle = yamlScalar(firstFrontmatter(markdown), "title");
  if (yamlTitle && !isSlugLike(yamlTitle)) return yamlTitle;
  const body = sanitizePublishBody(markdown, "");
  let section: string | undefined;
  let fence = "";
  for (const line of body.split("\n")) {
    const marker = /^ {0,3}(\x60{3,}|~{3,})/.exec(line)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length && marker === line.trim()) fence = "";
      continue;
    }
    if (fence) continue;
    const heading = /^ {0,3}(#{1,6})[ \t]+(.+)$/.exec(line);
    const value = heading?.[2]?.replace(/[ \t]+#+[ \t]*$/, "").trim();
    if (!value || isSlugLike(value)) continue;
    if (heading?.[1] === "#") return value;
    section ??= value;
  }
  if (section) return section;
  const hint = fallback.trim();
  if (!hint || isSlugLike(hint)) {
    for (const line of body.split(/\r?\n/)) {
      const trimmed = line.trim().replace(/^#{1,6}\s+/, "");
      if (!trimmed || trimmed === "#话题") continue;
      if (isSlugLike(trimmed) || /^https?:\/\//.test(trimmed) || trimmed.startsWith("![")) continue;
      if (trimmed.length > 120) break;
      return trimmed;
    }
  }
  return hint || yamlTitle || "未命名";
}

/** Keep vault links available for attachment resolution without changing code examples. */
export function normalizeImageLinks(text: string): string {
  let fence = false;
  return text.split("\n").map(line => {
    if (/^\s*\x60{3}/.test(line)) fence = !fence;
    if (fence) return line;
    return line.replace(/!\[\[([^\]|\n]+\.(?:png|jpe?g|webp|gif|bmp|svg))(?:\|[^\]\n]*)?\]\]/gi,
      (_, path: string) => "![](" + encodeURI(path).replace(/\(/g,"%28").replace(/\)/g,"%29") + ")");
  }).join("\n");
}

/** Drop image markdown once the same files travel as real uploads. */
export function dropImageLines(markdown: string): string {
  const kept: string[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    if (/^\s*!\[[^\]]*]\([^)]*\)\s*$/.test(line)) {
      continue;
    }
    kept.push(line.replace(/!\[([^\]]*)]\([^)]*\)/g, "$1"));
  }
  const body = kept
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^\n+/, "")
    .replace(/\s+$/, "");
  return body ? `${body}\n` : "";
}

/** Wide characters (CJK, kana, Hangul, fullwidth) count as 2 units, and HTTP(S) URLs count as 23 units (X t.co). */
const WIDE_CHAR = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/;
const URL_TOKEN_RE = /https?:\/\/[^\s)<>，。；：！？、（）【】“”]+/gi;
export const X_URL_WEIGHT = 23;

type WeightedToken = { raw: string; weight: number };

function tokenizeWeighted(text: string): WeightedToken[] {
  const tokens: WeightedToken[] = [];
  let cursor = 0;
  for (const match of text.matchAll(URL_TOKEN_RE)) {
    const start = match.index ?? 0;
    if (start > cursor) {
      for (const ch of text.slice(cursor, start)) {
        tokens.push({ raw: ch, weight: WIDE_CHAR.test(ch) || ch.codePointAt(0)! > 0xffff ? 2 : 1 });
      }
    }
    const url = match[0].replace(/[.,;:!?]+$/, "");
    tokens.push({ raw: url, weight: X_URL_WEIGHT });
    cursor = start + url.length;
  }
  if (cursor < text.length) {
    for (const ch of text.slice(cursor)) {
      tokens.push({ raw: ch, weight: WIDE_CHAR.test(ch) || ch.codePointAt(0)! > 0xffff ? 2 : 1 });
    }
  }
  return tokens;
}

export function weightedLength(text: string): number {
  let units = 0;
  for (const tok of tokenizeWeighted(text)) units += tok.weight;
  return units;
}

const TRAILING_PUNCT = /[\s,.;:!?，。；：！？、…—)\]}]+$/;

function trimTrailing(text: string): string {
  return text.replace(TRAILING_PUNCT, "");
}

/** Cut at a weighted-character budget, e.g. X's 280, never chopping inside a URL. */
export function truncateWeighted(text: string, limit: number): { text: string; truncated: boolean } {
  if (limit <= 0) return { text: "", truncated: text.length > 0 };
  let units = 0;
  const tokens = tokenizeWeighted(text);
  for (let i = 0; i < tokens.length; i += 1) {
    units += tokens[i]!.weight;
    if (units > limit) {
      let prefix = tokens.slice(0, i).map(t => t.raw).join("");
      // Keep the last complete sentence, excluding punctuation inside links.
      let end = 0;
      let offset = 0;
      for (const t of tokens.slice(0, i)) {
        offset += t.raw.length;
        if (/^[。！？!?]$/.test(t.raw) || (t.raw === "." && /\s/.test(text[offset] ?? ""))) end = offset;
      }
      if (end) prefix = prefix.slice(0, end);
      else {
        const next = tokens[i]!.raw;
        if (/^[a-zA-Z0-9_]$/.test(next) && tokens[i - 1]?.weight === 1) {
          const whole = prefix.replace(/[#@]?[a-zA-Z0-9_]+$/, "").trimEnd();
          if (whole) prefix = whole;
        }
      }
      return { text: prefix.trimEnd(), truncated: true };
    }
  }
  return { text, truncated: false };
}

/** Convert unclosed `#tag` tokens into Weibo's closed `#tag#` syntax. */
export function formatWeiboHashtags(text: string): string {
  return text.replace(
    /(^|[\s。，！？；：,.!?;:])#([\p{L}\p{N}_-]{2,24})(#?)(?![\p{L}\p{N}_-])/gu,
    (_m, lead: string, tag: string, close: string) => `${lead}#${tag}${close || "#"}`,
  );
}

/** Cut at a plain-character budget, e.g. 小红书's 20-character title. */
export function truncatePlain(text: string, limit: number): { text: string; truncated: boolean } {
  const chars = [...text];
  if (chars.length <= limit) return { text, truncated: false };
  return { text: trimTrailing(chars.slice(0, limit).join("")), truncated: true };
}

export function clampTitle(title: string, limit: number): { title: string; clamped: boolean } {
  const cut = truncatePlain(title.trim(), limit);
  return { title: cut.text, clamped: cut.truncated };
}

/** X has one plain-text box: drop markdown syntax that would show up literally. */
function flattenSocialText(markdown: string, bullets = false, weibo = false): string {
  const lines: string[] = [];
  let fence = false;
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (/^\s*```/.test(line)) {
      fence = !fence;
      continue;
    }
    if (fence || /^\s*(?:return|throw|const|let|var)\s+.*[;{}]\s*$/.test(line)) {
      lines.push(raw);
      continue;
    }
    if (/^\s*!\[[^\]]*]\([^)]*\)\s*$/.test(line)) {
      // The outbox stores media references separately from the visible caption.
      continue;
    }
    if (/^\s*(\*\*\*|---|___)\s*$/.test(line)) continue;
    let text = line;
    text = text.replace(/^\s{0,3}#{1,6}\s+/, "");
    text = text.replace(/^\s{0,3}>\s?/, "");
    // Existing short-post drafts have already lost the blockquote prefix.
    text = text.replace(/^\s{0,3}\[![\w-]+\][+-]?(?:[ \t]+|$)/, "");
    text = text.replace(/^\s*[-*+]\s+/, bullets ? "• " : "");
    if (!bullets) text = text.replace(/^\s*\d+\.\s+/, "");
    text = text.replace(/!\[([^\]]*)]\([^)]*\)/g, "$1");
    text = text.replace(/(?<!!)\[([^\]]+)]\(([^)\s]+)\)/g, (_match, label: string, url: string) => {
      const clean = label.trim();
      return clean && clean !== url ? `${clean} ${url}` : url;
    });
    text = text.replace(/`([^`]+)`/g, "$1");
    text = text.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/__([^_]+)__/g, "$1");
    text = text.replace(/~~([^~]+)~~/g, "$1");
    text = text.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1$2").replace(/(^|[^_])_([^_\n]+)_/g, "$1$2");
    if (weibo) text = formatWeiboHashtags(text);
    if (/^(?:#[\p{L}\p{N}_-]+#?[ \t]*)+$/u.test(text.trim())) {
      text = [...new Set(text.trim().split(/\s+/))].join(" ");
    }
    lines.push(text);
  }
  return lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^\n+/, "")
    .replace(/\s+$/, "");
}

// Keep standalone links and topics intact when an editor needs an excerpt.
function fitCaption(input: string, limit: number, weighted: boolean) {
  const length = (s: string) => weighted ? weightedLength(s) : [...s].length;
  const cut = weighted ? truncateWeighted : truncatePlain;
  if (length(input) <= limit) return { text: input, truncated: false };
  const lines = input.split("\n");
  const footer: string[] = [];
  while (lines.length) {
    const last = lines[lines.length - 1]!.trim();
    if (!last) { lines.pop(); continue; }
    if (!/^(?:https?:\/\/\S+|(?:#[\p{L}\p{N}_-]+#?[ \t]*)+)$/u.test(last)) break;
    if (length([last, ...footer].join("\n\n")) + 20 > limit) break;
    footer.unshift(last);
    lines.pop();
  }
  const suffix = footer.join("\n\n");
  const space = Math.max(0, limit - (suffix ? length(suffix) + 2 : 0));
  const main = lines.join("\n").trimEnd();
  let prefix = cut(main, space).text.trimEnd();
  if (prefix !== main && !weighted) {
    const end = Math.max(...["。","！","？","!","?","\n"].map(p => prefix.lastIndexOf(p)));
    if (end >= prefix.length * 0.55) prefix = prefix.slice(0, end + 1).trimEnd();
  }
  if (prefix !== main) {
    const next = main.slice(prefix.length);
    if (!/^\s/.test(next)) prefix = prefix.replace(/(?:^|\s)(?:https?:\/\/\S*|#[^\s#]*)$/u, "").trimEnd();
  }
  return {text: [prefix, suffix].filter(Boolean).join("\n\n"), truncated: true};
}

/**
 * One platform's final title and body, kept inside that platform's hard limits.
 * Notes explain every clamp/truncation so the caller can show them in a Notice.
 */
export function shapeDraft(
  platform: Platform,
  title: string,
  article: string,
  options: { ensureTopic?: boolean } = {},
): ShapedDraft {
  const label = PLATFORM_LABEL[platform];
  const limits = PLATFORM_LIMITS[platform];
  const notes: string[] = [];
  let nextTitle = title.trim();
  if (limits.title) {
    const clamped = clampTitle(nextTitle, limits.title);
    nextTitle = clamped.title;
    if (clamped.clamped) notes.push(`${label}：标题超过 ${limits.title} 字，已截断`);
  }
  let body = article;
  if (platform === "x") {
    const limit = limits.body ?? 280;
    const fitTitle = truncateWeighted(nextTitle, limit - 3);
    if (fitTitle.truncated) notes.push("X：标题过长，已截断");
    nextTitle = fitTitle.text;
    const budget = Math.max(0, limit - weightedLength(nextTitle) - (nextTitle ? 3 : 1));
    const flattened = flattenSocialText(body);
    if (weightedLength(flattened) > budget && /^\s*\x60{3}/m.test(body)) {
      // Omit whole fenced blocks and their otherwise orphaned section headings.
      body = flattenSocialText(body.replace(/(?:^#{1,6}[ \t]+[^\n]+\n\s*)?^[ \t]*\x60{3}[^\n]*\n[\s\S]*?^(?:[ \t]*\x60{3})[ \t]*$/gm, ""));
      if (!body) body = flattened;
      if (body !== flattened) {
        body = body.replace(/^第[一二三四五六七八九十百\d]+[节章][：:]\s*/gm, "");
        notes.push("X：长文中已略去代码块，请核对摘要");
      }
    } else body = flattened;
    const cut = fitCaption(body, budget, true);
    body = cut.text;
    if (cut.truncated) {
      notes.push(`${label}：标题加正文超过 ${limits.body} 字（中文按 2 字计），已截断`);
    }
  } else if (platform === "weibo" || platform === "jike") {
    body = flattenSocialText(body, platform === "weibo", platform === "weibo");
    if (platform === "weibo") {
      if (limits.body && [...nextTitle].length > limits.body - 2) {
        nextTitle = truncatePlain(nextTitle, limits.body - 2).text;
        notes.push("微博：标题过长，已截断");
      }
    }
    if (limits.body) {
      const available = platform === "weibo" ? Math.max(0, limits.body - [...nextTitle].length - 2) : limits.body;
      const cut = platform === "weibo" ? fitCaption(body, available, false) : truncatePlain(body, available);
      body = cut.truncated && platform === "weibo" ? cut.text.replace(/(?:^|\s)#[^#\s]*$/u, "").trimEnd() : cut.text;
      if (cut.truncated) notes.push(`${label}：正文超过 ${limits.body} 字，已截断`);
    }
  } else {
    if (platform === "xiaohongshu") {
      body = flattenSocialText(body, true);
      if (options.ensureTopic === true && !/(^|\s)#[\p{L}\p{N}]/u.test(body)) body += "\n\n#话题";
    }
    if (limits.body) {
      const cut = platform === "xiaohongshu" ? fitCaption(body, limits.body, false) : truncatePlain(body, limits.body);
      body = cut.text;
      if (cut.truncated) notes.push(`${label}：正文超过 ${limits.body} 字，已截断`);
    }
    if (limits.minBody && body.trim().length < limits.minBody) {
      notes.push(`${label}：正文不足 ${limits.minBody} 字，平台可能拒收（需满 ${limits.minBody} 字或 3 张图），请补充后再发`);
    }
  }
  body = body
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^\n+/, "");
  if (body && !body.endsWith("\n")) body += "\n";
  return { title: nextTitle, markdown: body, notes };
}

/** Title, body, and the sanitized article (before platform shaping) for one platform. */
export function publishArticle(
  platform: Platform,
  text: string,
): { title: string; markdown: string; article: string } {
  const title = humanTitle(text, yamlScalar(firstFrontmatter(text), "title"));
  const article = normalizeImageLinks(sanitizePublishBody(text, title));
  const shaped = shapeDraft(platform, title, article);
  return { title: shaped.title, markdown: shaped.markdown, article };
}

/** Title plus body for one platform. Safe to run on a raw note or an existing outbox draft. */
export function publishDraft(platform: Platform, text: string): { title: string; markdown: string } {
  const { title, markdown } = publishArticle(platform, text);
  return { title, markdown };
}
