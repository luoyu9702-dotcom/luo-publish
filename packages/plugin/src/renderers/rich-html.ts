import { sanitizePublishBody } from "../publish-body";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderInline(raw: string): string {
  let out = escapeHtml(raw);
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  return out;
}

/**
 * Clean semantic HTML renderer for rich-text editors (Zhihu, Bilibili Column, Toutiao).
 * Converts Markdown headings, bold/italic, links, lists, blockquotes, callouts, and
 * fenced code blocks into standard HTML tags so raw `#` / `**` / ``` markers never leak.
 */
export function renderSemanticHtml(markdown: string, title = ""): string {
  const body = sanitizePublishBody(markdown, title);
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const blocks: string[] = [];

  let i = 0;
  while (i < lines.length) {
    const trimmed = (lines[i] ?? "").trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    const fence = /^```(\w*)/.exec(trimmed);
    if (fence) {
      const lang = fence[1] ? ` class="language-${escapeHtml(fence[1])}"` : "";
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^```/.test((lines[i] ?? "").trim())) {
        codeLines.push(lines[i] ?? "");
        i += 1;
      }
      i += 1;
      blocks.push(`<pre><code${lang}>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push("<hr/>");
      i += 1;
      continue;
    }

    const heading = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (heading?.[1] && heading[2]) {
      const tag = `h${Math.min(4, Math.max(2, heading[1].length))}`;
      blocks.push(`<${tag}>${renderInline(heading[2].trim())}</${tag}>`);
      i += 1;
      continue;
    }

    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test((lines[i] ?? "").trim())) {
        quoteLines.push((lines[i] ?? "").trim().replace(/^>\s?/, ""));
        i += 1;
      }
      const first = quoteLines[0] ?? "";
      const callout = /^\[!([A-Z]+)\]\s*(.*)$/i.exec(first);
      if (callout?.[1]) {
        const label = callout[2]?.trim() || callout[1].toUpperCase();
        const rest = quoteLines
          .slice(1)
          .filter(Boolean)
          .map((l) => `<p>${renderInline(l)}</p>`)
          .join("");
        blocks.push(`<blockquote><p><strong>${escapeHtml(label)}</strong></p>${rest}</blockquote>`);
      } else {
        const inner = quoteLines.filter(Boolean).map(renderInline).join("<br/>");
        blocks.push(`<blockquote><p>${inner}</p></blockquote>`);
      }
      continue;
    }

    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^[-*+]\s+/, ""));
        i += 1;
      }
      blocks.push(`<ul>${items.map((it) => `<li>${renderInline(it)}</li>`).join("")}</ul>`);
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push(`<ol>${items.map((it) => `<li>${renderInline(it)}</li>`).join("")}</ol>`);
      continue;
    }

    // No block matched above, so this line must be consumed even when
    // it starts like a rule (for example "***emphasis***").
    const paraLines: string[] = [trimmed];
    i += 1;
    while (
      i < lines.length &&
      (lines[i] ?? "").trim().length > 0 &&
      !/^(```|#{1,4}\s|>\s?|[-*+]\s|\d+\.\s|(?:-{3,}|\*{3,}|_{3,})$)/.test((lines[i] ?? "").trim())
    ) {
      paraLines.push((lines[i] ?? "").trim());
      i += 1;
    }
    blocks.push(`<p>${paraLines.map(renderInline).join("<br/>")}</p>`);
  }

  return blocks.join("");
}
