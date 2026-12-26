import type { PushImage } from "../images";
import { platformMeta } from "../platforms";
import { humanTitle, sanitizePublishBody } from "../publish-body";

export type XhsCardThemeId =
  | "minimal-light"
  | "obsidian-dark"
  | "warm-paper"
  | "tech-grid"
  | "editorial-green";

export type XhsCardTheme = {
  id: XhsCardThemeId;
  label: string;
  labelEn: string;
  tier: "free" | "pro";
  bg: string;
  surface: string;
  text: string;
  muted: string;
  accent: string;
  accentSoft: string;
  border: string;
  grid?: boolean;
};

export const XHS_CARD_THEMES: readonly XhsCardTheme[] = [
  {
    id: "minimal-light",
    label: "极简白纸",
    labelEn: "Minimal Light",
    tier: "free",
    bg: "#FAF9F6",
    surface: "#FFFFFF",
    text: "#1C1917",
    muted: "#57534E",
    accent: "#6366F1",
    accentSoft: "#EEF2FF",
    border: "#E7E5E4",
  },
  {
    id: "obsidian-dark",
    label: "黑曜暗夜",
    labelEn: "Obsidian Dark",
    tier: "pro",
    bg: "#0F172A",
    surface: "#1E293B",
    text: "#F8FAFC",
    muted: "#94A3B8",
    accent: "#8B5CF6",
    accentSoft: "#2E1065",
    border: "#334155",
  },
  {
    id: "warm-paper",
    label: "暖棕杂志",
    labelEn: "Warm Editorial",
    tier: "pro",
    bg: "#FDF6E9",
    surface: "#FFFDF9",
    text: "#2C221E",
    muted: "#786458",
    accent: "#D97706",
    accentSoft: "#FEF3C7",
    border: "#EFE2CE",
  },
  {
    id: "tech-grid",
    label: "极客网格",
    labelEn: "Tech Grid",
    tier: "pro",
    bg: "#0B1120",
    surface: "#111827",
    text: "#E2E8F0",
    muted: "#94A3B8",
    accent: "#06B6D4",
    accentSoft: "#164E63",
    border: "#1F2937",
    grid: true,
  },
  {
    id: "editorial-green",
    label: "森系清新",
    labelEn: "Sage Editorial",
    tier: "pro",
    bg: "#F2F7F4",
    surface: "#FFFFFF",
    text: "#132A1F",
    muted: "#4B6658",
    accent: "#059669",
    accentSoft: "#D1FAE5",
    border: "#D1E2D8",
  },
];

export type XhsCardSlide = {
  index: number;
  total: number;
  kind: "cover" | "body";
  heading: string;
  paragraphs: string[];
  tags: string[];
  code?: { language: string; start: number; numbers: number[] };
  truncated?: boolean;
};

const WIDE_RE = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/;

function charWidth(ch: string): number {
  return WIDE_RE.test(ch) || /[MW@%]/.test(ch) || ch.codePointAt(0)! > 0xffff ? 2 : 1;
}

/** CJK-aware line wrapper so Chinese & English lines fit cleanly inside 1080×1440 cards. */
export function wrapDisplayLines(text: string, maxUnits: number): string[] {
  const out: string[] = [];
  for (const rawLine of text.replace(/\r\n/g, "\n").split("\n")) {
    const trimmed = rawLine.trimEnd();
    if (!trimmed) continue;
    let current = "";
    let width = 0;
    for (const ch of trimmed) {
      const w = charWidth(ch);
      if (width + w > maxUnits && current.length > 0) {
        const tail = /[A-Za-z0-9_]+$/.exec(current)?.[0] ?? "";
        const move = /[A-Za-z0-9_]/.test(ch) && tail.length > 0 && tail.length < current.length && tail.length < maxUnits / 2;
        out.push((move ? current.slice(0, -tail.length) : current).trimEnd());
        current = move ? tail + ch : ch === " " ? "" : ch;
        width = [...current].reduce((sum, char) => sum + charWidth(char), 0);
      } else {
        current += ch;
        width += w;
      }
    }
    if (current.trim()) out.push(current.trimEnd());
  }
  return out;
}

// Use the runtime's dictionary when available, with character wrapping as a fallback.
type WordBreaks = { segment(text: string): Iterable<{ index: number }> };
const Segmenter = (Intl as unknown as {
  Segmenter?: new (locale: string, options: { granularity: "word" }) => WordBreaks;
}).Segmenter;
const words = Segmenter ? new Segmenter("zh", { granularity: "word" }) : null;

// Keep the same line count, but move short tails back into a balanced measure.
function balancedLines(text: string, width: number): string[] {
  return text.split("\n").flatMap(raw => {
    const line = raw.replace(/[ \t]+([，。！？、；：])/g, "$1");
    let best = wrapDisplayLines(line, width);
    if (best.length < 2) return best;
    const breaks = new Set(Array.from(words?.segment(line) ?? [], part => part.index));
    const score = (lines: string[]) => {
      let pos = 0;
      let penalty = 0;
      for (const part of lines) {
        const start = line.indexOf(part, pos);
        if (start > 0 && words && !breaks.has(start)) penalty += 12;
        pos = start + part.length;
      }
      for (const phrase of ["小红书", "公众号", "代码块", "Markdown"]) {
        if (line.includes(phrase) && !lines.some(piece => piece.includes(phrase))) penalty += 18;
      }
      const lengths = lines.map(l => [...l].reduce((n, c) => n + charWidth(c), 0));
      const ragged = Math.max(...lengths) - Math.min(...lengths);
      return penalty + ragged + lines.filter(l => /^[。！？，、；：）】]/.test(l) || /[（【]$/.test(l)).length * 100;
    };
    for (let w = width - 1; w >= Math.floor(width * 0.55); w--) {
      const next = wrapDisplayLines(line, w);
      if (next.length === best.length && score(next) < score(best)) best = next;
    }
    return best;
  });
}

// 32 monospace columns fit at 39px. Retain whitespace when wrapping.
function wrapCode(line: string): string[] {
  const rows: string[] = [];
  let row = "";
  let width = 0;
  for (const token of line.match(/[a-zA-Z0-9_$]+|./gu) ?? []) {
    const size = [...token].reduce((n, c) => n + (WIDE_RE.test(c) || c.codePointAt(0)! > 0xffff ? 2 : 1), 0);
    if (width && size <= 32 && width + size > 32) {
      rows.push(row);
      width = 0;
      row = "";
    }
    for (const ch of token) {
      const w = WIDE_RE.test(ch) || ch.codePointAt(0)! > 0xffff ? 2 : 1;
      if (width + w > 32) {
        rows.push(row);
        row = "";
        width = 0;
      }
      width += w;
      row += ch;
    }
  }
  rows.push(row);
  return rows;
}

function cleanInlineMarkdown(line: string): string {
  return line
    .replace(/!\[[^\]]*]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)]\([^)]*\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1$2")
    .replace(/^\s*>\s?/, "")
    .replace(/^\[![\w-]+\][+-]?\s*/, "")
    .replace(/https?:\/\/[^\s]+/g, url => {
      try { return new URL(url).hostname; } catch { return url; }
    })
    .replace(/^\s*[-*+]\s+/, "• ")
    .trim();
}

function extractTags(body: string): string[] {
  const tags = new Set<string>();
  for (const match of body.matchAll(/(?:^|[\s。，！？；：,.!?;:])#([\p{L}\p{N}_-]{2,20})/gu)) {
    const tag = match[1];
    if (tag && tag !== "话题") tags.add(`#${tag}`);
    if (tags.size >= 4) break;
  }
  return [...tags];
}

/**
 * Split a Markdown note into Xiaohongshu 3:4 slides:
 * - Slide 1: Cover card (title + lead summary + extracted tags)
 * - Slides 2..N: Split by `##` headings and auto-paginated by line budget.
 */
export function splitMarkdownToCards(
  markdown: string,
  titleHint: string,
  maxSlides = platformMeta("xiaohongshu").maxImages,
): XhsCardSlide[] {
  const title = humanTitle(markdown, titleHint);
  const body = sanitizePublishBody(markdown, title);
  type Section = { heading: string; blocks: string[]; language?: string };
  const sections: Section[] = [];
  let current: Section = { heading: "", blocks: [] };
  let delimiter = "";
  const finish = () => {
    if (current.blocks.length) sections.push(current);
    current = { heading: current.heading, blocks: [] };
  };
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (current.language) {
      if (line.startsWith(delimiter) && /^([\x60]+|~+)$/.test(line)) finish();
      else current.blocks.push(raw.replace(/\t/g, "  "));
      continue;
    }
    const fence = /^(\x60{3,}|~{3,})\s*([^\s\x60]*)/.exec(line);
    if (fence) {
      finish();
      delimiter = fence[1]!;
      current.language = fence[2] || "code";
      continue;
    }
    const heading = /^#{1,3}\s+(.+)$/.exec(line);
    if (heading?.[1]) {
      finish();
      current.heading = cleanInlineMarkdown(heading[1]);
      continue;
    }
    if (!line || /^(-{3,}|\*{3,}|_{3,})$/.test(line)) continue;
    const cleaned = cleanInlineMarkdown(line);
    if (cleaned) current.blocks.push(cleaned);
  }
  finish();
  const prose = sections.filter(s => !s.language).flatMap(s => s.blocks);
  const tags = extractTags(prose.join("\n"));
  const lead = prose.find(p => !p.startsWith("#"));
  const rawSlides: Array<Omit<XhsCardSlide, "index" | "total">> = [
    { kind: "cover", heading: title, paragraphs: lead ? [lead] : [], tags },
  ];
  for (const section of sections) {
    // A trailing tag block after a fence belongs on the cover, not a whole extra page.
    if (!section.language && section === sections[sections.length-1] &&
        section.blocks.every(text => text.split(/\s+/).every(tag => tags.includes(tag)))) continue;
    const heading = section.heading || title;
    if (section.language) {
      // Wrap physical rows separately from logical source lines.
      let rows: string[] = [];
      let numbers: number[] = [];
      const flushCode = () => {
        if (rows.some(row => row.trim())) {
          rawSlides.push({ kind: "body", heading, paragraphs: rows, tags: [],
            code: { language: section.language!, start: numbers[0]!, numbers } });
        }
        rows = [];
        numbers = [];
      };
      section.blocks.forEach((line, index) => {
        const parts = wrapCode(line);
        if (rows.length && parts.length <= 12 && rows.length + parts.length > 12) flushCode();
        for (const part of parts) {
          if (rows.length >= 12) flushCode();
          rows.push(part);
          numbers.push(index + 1);
        }
      });
      flushCode();
      continue;
    }
    if (!section.heading && sections.length === 1 && section.blocks.length === 1 &&
        wrapDisplayLines(section.blocks[0]!, 28).length <= 4) continue;
    let bucket: string[] = [];
    let count = 0;
    let part = 0;
    const flush = () => {
      if (!bucket.length) return;
      part++;
      rawSlides.push({ kind: "body", heading: part === 1 ? heading : heading + " (" + part + ")", paragraphs: bucket, tags: [] });
      count = 0;
      bucket = [];
    };
    for (const block of section.blocks) {
      const lines = wrapDisplayLines(block, block.startsWith("• ") ? 36 : 40);
      if (count + lines.length + 1 > 12) flush();
      if (lines.length <= 11) {
        bucket.push(block);
        count += lines.length + 1;
      } else {
        for (let i = 0; i < lines.length; i += 11) {
          bucket.push(lines.slice(i, i + 11).join("\n"));
          flush();
        }
      }
    }
    flush();
  }
  const capped = rawSlides.slice(0, Math.max(1, Math.floor(maxSlides) || 1));
  if (rawSlides.length > capped.length) {
    const last = capped[capped.length - 1]!;
    last.truncated = true;
  }
  return capped.map((slide, idx) => ({
    ...slide,
    index: idx + 1,
    total: capped.length,
  }));
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function getXhsTheme(themeId: string | undefined): XhsCardTheme {
  return XHS_CARD_THEMES.find((t) => t.id === themeId) ?? XHS_CARD_THEMES[0]!;
}

/**
 * Render one slide as a standalone 1080×1440 (3:4) SVG string ready for preview
 * or client-side Canvas PNG rasterization.
 */
export function renderCardSvg(
  slide: XhsCardSlide,
  themeId: XhsCardThemeId = "minimal-light",
  footerText = "稿舟",
): string {
  const theme = getXhsTheme(themeId);
  const pageLabel = `${String(slide.index).padStart(2, "0")} / ${String(slide.total).padStart(2, "0")}`;
  const fontStack =
    "-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', sans-serif";

  const gridDef = theme.grid
    ? `<defs><pattern id="grid" width="48" height="48" patternUnits="userSpaceOnUse"><path d="M 48 0 L 0 0 0 48" fill="none" stroke="${theme.border}" stroke-width="1" opacity="0.45"/></pattern></defs><rect width="1080" height="1440" fill="url(#grid)"/>`
    : "";

  const elements: string[] = [];
  const excerpt = (text: string, width: number, count: number) => {
    const lines = balancedLines(text, width);
    if (lines.length <= count) return lines;
    const visible = lines.slice(0, count);
    visible[count - 1] = [...visible[count - 1]!].slice(0, -2).join("") + "…";
    return visible;
  };

  const dark = theme.id === "obsidian-dark" || theme.id === "tech-grid";
  const ink = theme.id === "obsidian-dark" ? "#C4B5FD" : theme.id === "warm-paper" ? "#92400E" :
    theme.id === "minimal-light" ? "#4338CA" : theme.id === "editorial-green" ? "#047857" : theme.accent;
  const textAt = (role: string, x: number, y: number, size: number, color: string, value: string, weight = 400) => {
    elements.push(`<text data-role="${role}" x="${x}" y="${y}" font-size="${size}" font-family="${fontStack}" font-weight="${weight}" fill="${color}">${escapeXml(value)}</text>`);
  };
  const lineAt = (y: number) => elements.push(`<path d="M92 ${y}H988" stroke="${theme.border}" stroke-width="3"/>`);
  const meter = (slide.index / Math.max(1, slide.total)) * 224;
  elements.push(`<rect x="758" y="91" width="224" height="8" rx="4" fill="${theme.border}"/><rect x="758" y="91" width="${meter}" height="8" rx="4" fill="${theme.accent}"/>`);
  if (slide.kind === "cover") {
    const titleLines = excerpt(slide.heading, 16, 4);
    const leadLines = slide.paragraphs[0] ? excerpt(slide.paragraphs[0], 28, 4) : [];
    const titleSize = titleLines.length > 3 ? 84 : titleLines.length === 1 ? 102 : 96;
    const step = titleSize + 27;
    const height = titleLines.length * step + leadLines.length * 68;
    let y = Math.round(627 - height / 2 + titleSize);
    elements.push(`<rect x="96" y="${y - titleSize - 52}" width="154" height="12" rx="6" fill="${theme.accent}"/>`);
    for (const line of titleLines) {
      textAt("title", 92, y, titleSize, theme.text, line, 700);
      y += step;
    }
    y += 20;
    for (const line of leadLines) {
      textAt("lead", 96, y, 46, theme.muted, line);
      y += 68;
    }
    let x = 96;
    for (const tag of slide.tags) {
      const width = 46 + [...tag].reduce((w, c) => w + charWidth(c) * 20, 0);
      if (x + width > 984) continue;
      elements.push(`<rect x="${x}" y="1136" width="${width}" height="76" rx="20" fill="${theme.accentSoft}"/>`);
      textAt("tag", x + 22, 1187, 34, ink, tag, 600);
      x += width + 16;
    }
  } else {
    const headings = excerpt(slide.heading, 23, 2);
    let y = 246;
    for (const line of headings) {
      textAt("heading", 92, y, 65, theme.text, line, 700);
      y += 86;
    }
    lineAt(y - 28);
    const top = y + 20;
    const space = 1254 - top;
    if (slide.code) {
      const height = Math.min(space, Math.max(580, 170 + slide.paragraphs.length * 65));
      const start = top + Math.round((space - height) * 0.31);
      const panel = dark ? "#070F20" : theme.id === "warm-paper" ? "#302720" : theme.id === "editorial-green" ? "#10362D" : "#172036";
      const accent = theme.id === "warm-paper" ? "#FBC880" : theme.id === "editorial-green" ? "#80EAC2" : "#94C9FF";
      elements.push(`<rect x="84" y="${start}" width="912" height="${height}" rx="28" fill="${panel}"/>`);
      textAt("language", 128, start + 68, 32, accent, slide.code.language.slice(0, 22).toUpperCase(), 700);
      elements.push(`<path d="M124 ${start + 102}H956" stroke="#FFFFFF" opacity=".2" stroke-width="2"/>`);
      elements.push(`<path data-role="code-gutter" d="M167 ${start+133}V${start+height-32}" stroke="${accent}" stroke-width="2" opacity=".33"/>`);
      const longest = Math.max(1, ...slide.paragraphs.map(v => [...v].reduce((w, c) => w + (WIDE_RE.test(c) || c.codePointAt(0)! > 0xffff ? 2 : 1), 0)));
      const size = Math.min(44, Math.floor(706 / (longest * 0.62)));
      const gap = Math.min(80, Math.floor((height - 140) / slide.paragraphs.length));
      y = Math.round(start + 102 + (height - 102 - (slide.paragraphs.length - 1) * gap) / 2 + size * 0.32);
      slide.paragraphs.forEach((line, i) => {
        const number = slide.code!.numbers[i];
        if (number !== slide.code!.numbers[i - 1]) textAt("number", 112, y, 26, "#9CABBE", String(number));
        const spans = line.split(/(\b(?:const|let|var|function|return|if|else|import|from|class|def|async|await|export|true|false|null)\b)/g)
          .map((s, j) => j % 2 ? `<tspan fill="${accent}" font-weight="700">${escapeXml(s)}</tspan>` : escapeXml(s)).join("");
        elements.push(`<text data-role="code" x="${number === slide.code!.numbers[i - 1] ? 232 : 188}" y="${y}" xml:space="preserve" font-family="Consolas, Menlo, monospace" font-size="${size}" fill="#F1F5F9">${spans}</text>`);
        y += gap;
      });
    } else {
      // Fit the whole page first. Short pages get larger type and more leading.
      const layout = (size: number) => {
        const lines = slide.paragraphs.map(p => p.startsWith("• ")
          ? balancedLines(p.slice(2), Math.floor(1360 / size))
          : balancedLines(p, Math.floor(1440 / size)));
        const step = Math.round(size * 1.56);
        const gap = Math.round(size * 0.78);
        const height = lines.reduce((n, l) => n + l.length * step + gap, -gap);
        return { size, lines, step, gap, height };
      };
      let plan = layout(56);
      for (const size of [52, 48, 45, 42, 39, 36, 34]) {
        if (plan.height <= space) break;
        plan = layout(size);
      }
      y = top + plan.size + Math.round(Math.max(0, space - plan.height) * 0.38);
      for (const [index, lines] of plan.lines.entries()) {
        const bullet = slide.paragraphs[index]?.startsWith("• ");
        if (bullet) {
          elements.push(`<circle data-role="bullet" cx="113" cy="${y - Math.round(plan.size * .36)}" r="9" fill="${theme.accent}"/>`);
        }
        for (const line of lines) {
          const tag = line.startsWith("#");
          textAt("body", bullet ? 154 : 96, y, tag ? Math.min(plan.size, 37) : plan.size, tag ? ink : theme.text, line, tag ? 600 : 400);
          y += plan.step;
        }
        y += plan.gap;
      }
    }
  }
  if (slide.truncated) textAt("continued", 760, 1340, 28, ink, "… 未完");
  lineAt(1292);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1440" viewBox="0 0 1080 1440">`,
    `<rect width="1080" height="1440" fill="${theme.bg}"/>`,
    gridDef,
    `<rect x="44" y="44" width="992" height="1352" rx="36" fill="${theme.surface}" stroke="${theme.border}" stroke-width="2"/>`,
    `<text x="96" y="110" font-family="${fontStack}" font-size="28" font-weight="600" fill="${theme.muted}">${escapeXml(pageLabel)}</text>`,
    ...elements,
    `<text x="96" y="1340" font-family="${fontStack}" font-size="26" fill="${theme.muted}">${escapeXml(footerText)}</text>`,
    `</svg>`,
  ].join("");
}

/**
 * Rasterize SVG cards to base64 PNG PushImage objects in Obsidian's Electron renderer.
 * Falls back cleanly if DOM Canvas is unavailable (e.g., headless Node unit tests).
 */
export async function rasterizeCardsToPushImages(
  slides: readonly XhsCardSlide[],
  themeId: XhsCardThemeId = "minimal-light",
  footerText = "稿舟",
  limit = platformMeta("xiaohongshu").maxImages,
): Promise<PushImage[]> {
  if (typeof document === "undefined" || typeof Image === "undefined") return [];
  const results: PushImage[] = [];
  for (const slide of slides.slice(0, limit)) {
    const svg = renderCardSvg(slide, themeId, footerText);
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    const pngBase64 = await new Promise<string | null>((resolve) => {
      const img = new Image();
      img.onload = () => {
        const canvas = createEl("canvas");
        canvas.width = 1080;
        canvas.height = 1440;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, 1080, 1440);
        const out = canvas.toDataURL("image/png");
        const prefix = "data:image/png;base64,";
        resolve(out.startsWith(prefix) ? out.slice(prefix.length) : null);
      };
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
    if (!pngBase64) throw new Error("小红书卡片生成失败，第 " + slide.index + " 张未输出");
    results.push({
      name: `xhs-card-${String(slide.index).padStart(2, "0")}.png`,
      mime: "image/png",
      data: pngBase64,
    });
  }
  return results;
}
