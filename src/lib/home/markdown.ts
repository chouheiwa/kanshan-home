// Pure, DOM-free lightweight Markdown block & inline parser for ChatBubble.
// Supports GFM pipe tables, headings, blockquotes, unordered/ordered lists (even directly following a heading/bold line
// with only a single newline), horizontal rules, paragraphs, **bold**, *italic*, and `inline code`.

export type TableAlign = "left" | "center" | "right";

export type MarkdownBlock =
  | { type: "heading"; level: number; text: string }
  | { type: "blockquote"; lines: string[] }
  | { type: "p"; lines: string[] }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "table"; headers: string[]; aligns: TableAlign[]; rows: string[][] }
  | { type: "hr" };

export type InlineToken =
  | { type: "text"; text: string }
  | { type: "bold"; text: string }
  | { type: "italic"; text: string }
  | { type: "code"; text: string };

const HEADING_RE = /^\s*(#{1,6})\s+(.+?)\s*#*$/;
const BLOCKQUOTE_RE = /^\s*>\s?(.*)$/;
const HR_RE = /^\s*(?:[-*_]\s*){3,}$/;
const UL_RE = /^\s*[-*•]\s+(.+)$/;
const OL_RE = /^\s*\d+[.)]\s+(.+)$/;
const TABLE_SEP_RE = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?\s*$/;

/** Split a GFM table row into trimmed cell strings, stripping optional outer pipes. */
export function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|") && !trimmed.endsWith("\\|")) trimmed = trimmed.slice(0, -1);
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] === "\\" && trimmed[i + 1] === "|") {
      cur += "|";
      i++;
    } else if (trimmed[i] === "|") {
      cells.push(cur.trim());
      cur = "";
    } else {
      cur += trimmed[i];
    }
  }
  cells.push(cur.trim());
  return cells;
}

function parseAligns(sepLine: string, colCount: number): TableAlign[] {
  const raw = splitTableRow(sepLine);
  const out: TableAlign[] = [];
  for (let i = 0; i < colCount; i++) {
    const c = (raw[i] ?? "").trim();
    const left = c.startsWith(":");
    const right = c.endsWith(":");
    if (left && right) out.push("center");
    else if (right) out.push("right");
    else out.push("left");
  }
  return out;
}

function isTableStart(lines: string[], idx: number): boolean {
  if (idx + 1 >= lines.length) return false;
  const header = lines[idx];
  const sep = lines[idx + 1];
  if (!header.includes("|")) return false;
  if (!TABLE_SEP_RE.test(sep)) return false;
  const hCells = splitTableRow(header);
  const sCells = splitTableRow(sep);
  return hCells.length >= 2 && sCells.length >= 2;
}

/** Parse chat markdown into structured blocks with a line-by-line state machine. */
export function parseMarkdownBlocks(text: string): MarkdownBlock[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // 1. GFM pipe table: header + separator + body rows
    if (isTableStart(lines, i)) {
      const headers = splitTableRow(lines[i]);
      const aligns = parseAligns(lines[i + 1], headers.length);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length) {
        const rowLine = lines[i].trim();
        if (!rowLine || !rowLine.includes("|")) break;
        if (HEADING_RE.test(rowLine) || HR_RE.test(rowLine)) break;
        const cells = splitTableRow(lines[i]);
        // Normalize column count to header length
        while (cells.length < headers.length) cells.push("");
        rows.push(cells.slice(0, headers.length));
        i++;
      }
      blocks.push({ type: "table", headers, aligns, rows });
      continue;
    }

    // 2. Horizontal rule (must check before UL so `---` isn't misread)
    if (HR_RE.test(trimmed)) {
      blocks.push({ type: "hr" });
      i++;
      continue;
    }

    // 3. ATX Heading (# ... ######)
    const hMatch = line.match(HEADING_RE);
    if (hMatch) {
      blocks.push({ type: "heading", level: hMatch[1].length, text: hMatch[2].trim() });
      i++;
      continue;
    }

    // 3b. Blockquote (> ...)
    if (BLOCKQUOTE_RE.test(line)) {
      const qLines: string[] = [];
      while (i < lines.length) {
        const m = lines[i].match(BLOCKQUOTE_RE);
        if (!m) break;
        const inner = m[1].trim();
        if (inner) qLines.push(inner);
        i++;
      }
      if (qLines.length > 0) {
        blocks.push({ type: "blockquote", lines: qLines });
      }
      continue;
    }

    // 4. Unordered list (- / * / •)
    const ulMatch = line.match(UL_RE);
    if (ulMatch) {
      const items: string[] = [ulMatch[1].trim()];
      i++;
      while (i < lines.length) {
        const nextTrim = lines[i].trim();
        if (!nextTrim || HR_RE.test(nextTrim) || BLOCKQUOTE_RE.test(lines[i]) || isTableStart(lines, i)) break;
        const m = lines[i].match(UL_RE);
        if (!m) break;
        items.push(m[1].trim());
        i++;
      }
      blocks.push({ type: "ul", items });
      continue;
    }

    // 5. Ordered list (1. / 1))
    const olMatch = line.match(OL_RE);
    if (olMatch) {
      const items: string[] = [olMatch[1].trim()];
      i++;
      while (i < lines.length) {
        const nextTrim = lines[i].trim();
        if (!nextTrim || HR_RE.test(nextTrim) || BLOCKQUOTE_RE.test(lines[i]) || isTableStart(lines, i)) break;
        const m = lines[i].match(OL_RE);
        if (!m) break;
        items.push(m[1].trim());
        i++;
      }
      blocks.push({ type: "ol", items });
      continue;
    }

    // 6. Paragraph — stops immediately before blank line, heading, blockquote, hr, list, or table
    const pLines: string[] = [trimmed];
    i++;
    while (i < lines.length) {
      const next = lines[i];
      const nextTrim = next.trim();
      if (
        !nextTrim ||
        isTableStart(lines, i) ||
        HR_RE.test(nextTrim) ||
        HEADING_RE.test(next) ||
        BLOCKQUOTE_RE.test(next) ||
        UL_RE.test(next) ||
        OL_RE.test(next)
      ) {
        break;
      }
      pLines.push(nextTrim);
      i++;
    }
    blocks.push({ type: "p", lines: pLines });
  }

  return blocks;
}

const INLINE_RE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*(?!\s)[^*\n]+?(?<!\s)\*)/g;

/** Tokenize inline `code`, **bold**, and *italic* spans cleanly without breaking bullet lists or multiplication. */
export function parseInlineTokens(s: string): InlineToken[] {
  if (!s) return [];
  const out: InlineToken[] = [];
  let last = 0;
  for (const m of s.matchAll(INLINE_RE)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push({ type: "text", text: s.slice(last, idx) });
    const raw = m[0];
    if (raw.startsWith("`") && raw.endsWith("`") && raw.length >= 2) {
      out.push({ type: "code", text: raw.slice(1, -1) });
    } else if (raw.startsWith("**") && raw.endsWith("**") && raw.length >= 4) {
      out.push({ type: "bold", text: raw.slice(2, -2) });
    } else if (raw.startsWith("*") && raw.endsWith("*") && raw.length >= 3) {
      out.push({ type: "italic", text: raw.slice(1, -1) });
    } else {
      out.push({ type: "text", text: raw });
    }
    last = idx + raw.length;
  }
  if (last < s.length) out.push({ type: "text", text: s.slice(last) });
  return out;
}
