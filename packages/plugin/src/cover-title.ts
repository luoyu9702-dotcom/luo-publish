/// <reference lib="es2022.intl" />

// Keep type clear of the sail and leave space above the sloping waterline.
const lineWidth = 850;
const maxRows = 3;
const opening = /[（【《「『“‘〈〔〖(\[{]$/u;
const closing = /^[，、。；：？！）】》」』”’〉〕〗…,.!?;:%％)\]}]/u;
const clauseEnd = /[，、。；：？！,!?;:]/u;
const graphemes = new Intl.Segmenter("zh-CN", { granularity: "grapheme" });
const words = new Intl.Segmenter("zh-CN", { granularity: "word" });

type Cut = { at: number; penalty: number };
type Layout = { lines: string[]; score: number };

function breakpoints(text: string, emergency: boolean): Cut[] {
  const natural = new Set(Array.from(words.segment(text), word => word.index));
  const result: Cut[] = [{ at: 0, penalty: 0 }];
  for (const { index: at } of graphemes.segment(text)) {
    if (!at || text[at] === " ") continue;
    const left = text.slice(0, at);
    const right = text.slice(at);
    const before = left.trimEnd();
    // Prefer spaces and complete clauses. ICU sometimes separates the suffix
    // of a Chinese word, or places a boundary inside a dotted version number.
    const badPunctuation = opening.test(before) || closing.test(right);
    const joined = /[\p{Script=Latin}\p{N}_.+/-]$/u.test(left) &&
      /^[\p{Script=Latin}\p{N}_.+/-]/u.test(right);
    const internal = joined || !natural.has(at);
    if (!emergency && (badPunctuation || internal)) continue;
    const penalty = badPunctuation ? 150 : internal ? 20 : left.endsWith(" ") ? 0 :
      clauseEnd.test(before.slice(-1)) ? 0.01 :
      /^[的了着过吗呢吧啊号]/u.test(right) ? 0.65 : 0.18;
    result.push({ at, penalty });
  }
  result.push({ at: text.length, penalty: 0 });
  return result;
}

// Evaluate complete layouts rather than filling the first row greedily.
// Each cell represents the best way to reach one boundary in this many rows.
function fit(text: string, cuts: Cut[], measure: (line: string) => number): Layout | undefined {
  const total = measure(text);
  if (total <= lineWidth) return { lines: [text], score: 0 };
  if (total > maxRows * (lineWidth + 40)) return;
  let prev = new Map<number, Layout>([[0, { lines: [], score: 0 }]]);
  let best: Layout | undefined;
  for (let row = 1; row <= maxRows && prev.size; row++) {
    const next = new Map<number, Layout>();
    for (const [start, layout] of prev) {
      for (const { at, penalty } of cuts) {
        if (at <= start || (row === maxRows && at !== text.length)) continue;
        const line = text.slice(start, at).trim();
        if (!line) continue;
        const width = measure(line);
        if (width > lineWidth) break;
        // Sum of squared widths minimizes imbalance for a fixed row count.
        const orphan = width < lineWidth * 0.19 ? 2 : 0;
        const score = layout.score + (width / lineWidth) ** 2 + penalty + orphan;
        if (score < (next.get(at)?.score ?? Infinity)) {
          next.set(at, { score, lines: [...layout.lines, line] });
        }
      }
    }
    const full = next.get(text.length);
    if (full) {
      const score = full.score - (total / lineWidth) ** 2 / row + (row - 1) * 0.42;
      if (!best || score < best.score) best = { lines: full.lines, score };
    }
    next.delete(text.length);
    prev = next;
  }
  return best;
}

export function layoutCoverTitle(ctx: CanvasRenderingContext2D, title: string) {
  // The platform allows 64 characters. Keep processing bounded for pasted documents.
  const units: string[] = [];
  for (const { segment } of graphemes.segment(title.trim().replace(/\s+/gu, " "))) {
    if (units.length === 64) { units[63] = "…"; break; }
    units.push(segment);
  }
  const text = units.join("");
  let chosen: { lines: string[]; size: number; score: number } | undefined;
  for (const emergency of [false, true]) {
    const cuts = breakpoints(text, emergency);
    for (let size = 92; size >= 32; size -= 4) {
      const sizeCost = (92 - size) * 0.037;
      if (chosen && sizeCost >= chosen.score) break;
      ctx.font = coverFont(size);
      const cache = new Map<string, number>();
      const layout = fit(text, cuts, line => {
        const hit = cache.get(line);
        if (hit !== undefined) return hit;
        const width = ctx.measureText(line).width;
        cache.set(line, width);
        return width;
      });
      if (!layout) continue;
      const score = layout.score + sizeCost;
      if (!chosen || score < chosen.score) chosen = { lines: layout.lines, size, score };
      if (layout.lines.length === 1) break;
    }
    if (chosen) break;
  }
  // Only reached for unusual fonts with single glyphs wider than the text area.
  return chosen ?? { lines: [text], size: 32, score: 0 };
}

export function coverFont(size: number) {
  return 'bold ' + size + 'px "Microsoft YaHei", "PingFang SC", sans-serif';
}
