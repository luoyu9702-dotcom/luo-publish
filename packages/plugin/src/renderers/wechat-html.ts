import { sanitizePublishBody } from "../publish-body";

export type WechatThemeId = "clean-classic" | "indigo-tech" | "editorial-serif";

export type WechatTheme = {
  id: WechatThemeId;
  label: string;
  labelEn: string;
  tier: "free" | "pro";
  fontFamily: string;
  textColor: string;
  mutedColor: string;
  accentColor: string;
  quoteBg: string;
  codeBg: string;
  codeText: string;
};

export const WECHAT_THEMES: readonly WechatTheme[] = [
  {
    id: "clean-classic",
    label: "简洁经典",
    labelEn: "Clean Classic",
    tier: "free",
    fontFamily: "-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Helvetica Neue', sans-serif",
    textColor: "#222222",
    mutedColor: "#666666",
    accentColor: "#4F46E5",
    quoteBg: "#F6F7FB",
    codeBg: "#F3F4F6",
    codeText: "#1F2937",
  },
  {
    id: "indigo-tech",
    label: "极客靛蓝",
    labelEn: "Indigo Tech",
    tier: "pro",
    fontFamily: "-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif",
    textColor: "#1E293B",
    mutedColor: "#64748B",
    accentColor: "#6366F1",
    quoteBg: "#EEF2FF",
    codeBg: "#0F172A",
    codeText: "#E2E8F0",
  },
  {
    id: "editorial-serif",
    label: "人文衬线",
    labelEn: "Editorial Serif",
    tier: "pro",
    fontFamily: "Optima, 'Songti SC', Georgia, serif",
    textColor: "#2C221E",
    mutedColor: "#786458",
    accentColor: "#B45309",
    quoteBg: "#FEF3C7",
    codeBg: "#FAF5EB",
    codeText: "#3F3128",
  },
];

export function getWechatTheme(id: string | undefined): WechatTheme {
  return WECHAT_THEMES.find((t) => t.id === id) ?? WECHAT_THEMES[0]!;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderInline(
  raw: string,
  theme: WechatTheme,
  refs: Array<{ label: string; url: string }>,
): string {
  const emphasis = (value: string) => escapeHtml(value)
    .replace(/\*\*([^*]+)\*\*/g, '<strong style="color:' + theme.textColor + ';font-weight:700;">$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em style="color:' + theme.mutedColor + ';">$2</em>');
  // Parse before escaping. Inline code must not generate emphasis or references.
  let html = "";
  let cursor = 0;
  for (const token of raw.matchAll(/\x60([^\x60]+)\x60|!\[([^\]]*)\]\([^)]+\)|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g)) {
    const index = token.index ?? 0;
    html += emphasis(raw.slice(cursor, index));
    if (token[1]) {
      html += '<code style="padding:2px 5px;border-radius:4px;background:' + theme.quoteBg +
        ';color:' + theme.accentColor + ';font-family:Menlo,Consolas,monospace;font-size:14px;overflow-wrap:anywhere;">' +
        escapeHtml(token[1]) + '</code>';
    } else if (token[3] && token[4]) {
      const label = token[3], url = token[4];
      let n = refs.findIndex(ref => ref.url === url);
      if (n < 0) n = refs.push({label, url}) - 1;
      html += '<span style="color:' + theme.accentColor + ';border-bottom:1px dashed ' + theme.accentColor +
        ';">' + emphasis(label) + '</span><sup style="color:' + theme.accentColor + ';font-size:12px;">[' + (n+1) + ']</sup>';
    }
    cursor = index + token[0].length;
  }
  return html + emphasis(raw.slice(cursor));
}

const CALLOUT_LABELS: Record<string, { title: string; color: string; bg: string }> = {
  NOTE: { title: "说明", color: "#2563EB", bg: "#EFF6FF" },
  TIP: { title: "技巧", color: "#059669", bg: "#ECFDF5" },
  IMPORTANT: { title: "重点", color: "#7C3AED", bg: "#F5F3FF" },
  WARNING: { title: "注意", color: "#D97706", bg: "#FFFBEB" },
  CAUTION: { title: "警告", color: "#DC2626", bg: "#FEF2F2" },
};

/**
 * Convert Obsidian Markdown into inline-CSS HTML tailored for WeChat Official Accounts.
 * WeChat strips external CSS and `<style>` blocks, so every node carries explicit inline styles.
 */
export function renderWechatHtml(markdown: string, themeId: WechatThemeId = "clean-classic", title = ""): string {
  const theme = getWechatTheme(themeId);
  const body = sanitizePublishBody(markdown, title);
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const blocks: string[] = [];
  const refs: Array<{ label: string; url: string }> = [];

  let i = 0;
  while (i < lines.length) {
    const raw = lines[i] ?? "";
    const trimmed = raw.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    const fence = /^(\x60{3,}|~{3,})\s*([\w+#.-]*)/.exec(trimmed);
    if (fence) {
      const lang = fence[2] || "code";
      const close = new RegExp("^" + fence[1]![0] + "{" + fence[1]!.length + ",}$");
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !close.test((lines[i] ?? "").trim())) {
        codeLines.push(lines[i] ?? "");
        i += 1;
      }
      i += 1;
      const codeHtml = escapeHtml(codeLines.join("\n"));
      blocks.push(
        `<section style="margin:18px 0;border-radius:8px;overflow:hidden;background:${theme.codeBg};">` +
          `<section style="padding:6px 12px;font-size:12px;color:${theme.codeText};letter-spacing:0.06em;border-bottom:1px solid rgba(148,163,184,0.2);">${escapeHtml(lang)}</section>` +
          `<pre style="margin:0;padding:14px;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;tab-size:2;font-family:Menlo,Consolas,monospace;font-size:13px;line-height:1.6;color:${theme.codeText};"><code>${codeHtml}</code></pre>` +
          `</section>`,
      );
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(`<hr style="border:none;border-top:1px solid #E5E7EB;margin:24px 0;"/>`);
      i += 1;
      continue;
    }

    // Headings
    const heading = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (heading?.[1] && heading[2]) {
      const depth = heading[1].length;
      const content = renderInline(heading[2].trim(), theme, refs);
      if (depth === 1) {
        blocks.push(
          `<h1 style="margin:26px 0 14px;font-size:22px;font-weight:700;color:${theme.textColor};line-height:1.4;">${content}</h1>`,
        );
      } else if (depth === 2) {
        blocks.push(
          `<h2 style="margin:32px 0 14px;padding-left:12px;border-left:4px solid ${theme.accentColor};font-size:19px;font-weight:700;color:${theme.textColor};line-height:1.4;">${content}</h2>`,
        );
      } else {
        blocks.push(
          `<h3 style="margin:18px 0 10px;font-size:16px;font-weight:700;color:${theme.accentColor};line-height:1.4;">${content}</h3>`,
        );
      }
      i += 1;
      continue;
    }

    // Blockquote or Obsidian Callout (`> [!NOTE] Title`)
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test((lines[i] ?? "").trim())) {
        quoteLines.push((lines[i] ?? "").trim().replace(/^>\s?/, ""));
        i += 1;
      }
      const first = quoteLines[0] ?? "";
      const callout = /^\[!([A-Z]+)\]\s*(.*)$/i.exec(first);
      if (callout?.[1]) {
        const key = callout[1].toUpperCase();
        const meta = CALLOUT_LABELS[key] ?? CALLOUT_LABELS.NOTE!;
        const calloutTitle = callout[2]?.trim() || meta.title;
        const inner = quoteLines
          .slice(1)
          .filter(Boolean)
          .map((l) => `<p style="margin:6px 0;font-size:15px;line-height:1.75;color:${theme.textColor};">${renderInline(l, theme, refs)}</p>`)
          .join("");
        blocks.push(
          `<section style="margin:16px 0;padding:12px 16px;border-left:4px solid ${meta.color};border-radius:6px;background:${meta.bg};">` +
            `<p style="margin:0 0 4px;font-size:14px;font-weight:700;color:${meta.color};">${escapeHtml(calloutTitle)}</p>${inner}</section>`,
        );
      } else {
        const inner = quoteLines
          .filter(Boolean)
          .map((l) => renderInline(l, theme, refs))
          .join("<br/>");
        blocks.push(
          `<blockquote style="margin:16px 0;padding:12px 16px;border-left:4px solid ${theme.accentColor};background:${theme.quoteBg};color:${theme.mutedColor};font-size:15px;line-height:1.75;">${inner}</blockquote>`,
        );
      }
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^[-*+]\s+/, ""));
        i += 1;
      }
      const lis = items
        .map((it) => `<li style="margin:8px 0;line-height:1.8;">${renderInline(it, theme, refs)}</li>`)
        .join("");
      blocks.push(`<ul style="margin:16px 0;padding-left:24px;font-size:16px;color:${theme.textColor};">${lis}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      const lis = items
        .map((it) => `<li style="margin:8px 0;line-height:1.8;">${renderInline(it, theme, refs)}</li>`)
        .join("");
      blocks.push(`<ol style="margin:16px 0;padding-left:24px;font-size:16px;color:${theme.textColor};">${lis}</ol>`);
      continue;
    }

    // Paragraph (join contiguous plain lines)
    // No block matched above, so this line must be consumed even when
    // it starts like a rule (for example "***emphasis***").
    const paraLines: string[] = [trimmed];
    i += 1;
    while (
      i < lines.length &&
      (lines[i] ?? "").trim().length > 0 &&
      !/^(```|~~~|#{1,4}\s|>\s?|[-*+]\s|\d+\.\s|(?:-{3,}|\*{3,}|_{3,})$)/.test((lines[i] ?? "").trim())
    ) {
      paraLines.push((lines[i] ?? "").trim());
      i += 1;
    }
    const paraHtml = paraLines.map((l) => renderInline(l, theme, refs)).join("<br/>");
    if (!paraHtml.trim()) continue;
    blocks.push(
      `<p style="margin:16px 0;font-size:16px;line-height:1.85;overflow-wrap:anywhere;letter-spacing:0.02em;color:${theme.textColor};">${paraHtml}</p>`,
    );
  }

  if (refs.length > 0) {
    const refItems = refs
      .map(
        (ref, idx) =>
          `<p style="margin:10px 0;font-size:13px;line-height:1.7;overflow-wrap:anywhere;word-break:break-all;color:${theme.mutedColor};">[${idx + 1}] ${escapeHtml(ref.label)}: ${escapeHtml(ref.url)}</p>`,
      )
      .join("");
    blocks.push(
      `<section style="margin:26px 0 8px;padding-top:14px;border-top:1px dashed #D1D5DB;">` +
        `<p style="margin:0 0 8px;font-size:14px;font-weight:700;color:${theme.mutedColor};">参考链接</p>${refItems}</section>`,
    );
  }

  return `<section style="font-family:${theme.fontFamily};color:${theme.textColor};padding:8px 4px;max-width:100%;box-sizing:border-box;overflow-wrap:anywhere;">${blocks.join("")}</section>`;
}
