import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  UnderlineType,
  WidthType,
} from 'docx';
import mammoth from 'mammoth';
import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import type { DocPageMarginPreset, EditableRichDoc } from '../types/pdf';
import { sanitizeWinAnsi } from './pdfEngine';

export interface ParsedDocxBlock {
  kind: 'h1' | 'h2' | 'bullet' | 'paragraph';
  text: string;
}

export type RichAlign = 'left' | 'center' | 'right' | 'justify';
export type RichFontFamily = 'sans' | 'serif' | 'mono';

export interface RichTextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: string; // #RRGGBB
  highlight?: string; // #RRGGBB
  fontFamily?: RichFontFamily;
  fontSizePt?: number;
}

export interface RichTableRow {
  isHeader: boolean;
  cells: RichTextRun[][];
}

export type RichDocBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; align: RichAlign; runs: RichTextRun[] }
  | { kind: 'paragraph'; align: RichAlign; runs: RichTextRun[] }
  | { kind: 'list-item'; ordered: boolean; index: number; align: RichAlign; runs: RichTextRun[] }
  | { kind: 'table'; rows: RichTableRow[] }
  | { kind: 'image'; dataUrl: string; widthPx?: number }
  | { kind: 'hr' }
  | { kind: 'page-break' };

const ALLOWED_TAGS = new Set([
  'p',
  'div',
  'br',
  'h1',
  'h2',
  'h3',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'strike',
  'del',
  'span',
  'font',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'img',
  'hr',
  'blockquote',
  'a',
]);

const VOID_TAGS = new Set(['br', 'hr', 'img']);

const SAFE_STYLE_PROPS = new Set([
  'color',
  'background-color',
  'text-align',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'text-decoration',
  'width',
  'max-width',
]);

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function normalizeColorToHex(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  const rgbMatch = trimmed.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbMatch) {
    const toHex = (n: string) =>
      Math.max(0, Math.min(255, Number(n)))
        .toString(16)
        .padStart(2, '0');
    return `#${toHex(rgbMatch[1])}${toHex(rgbMatch[2])}${toHex(rgbMatch[3])}`.toUpperCase();
  }
  const named: Record<string, string> = {
    black: '#0F172A',
    red: '#C83228',
    blue: '#1D4ED8',
    green: '#15803D',
    orange: '#B45309',
    yellow: '#FEF08A',
    gray: '#64748B',
    grey: '#64748B',
    white: '#FFFFFF',
  };
  return named[trimmed];
}

function sanitizeInlineStyle(rawStyle: string): string {
  const safeParts: string[] = [];
  for (const decl of rawStyle.split(';')) {
    const idx = decl.indexOf(':');
    if (idx <= 0) continue;
    const prop = decl.slice(0, idx).trim().toLowerCase();
    const val = decl.slice(idx + 1).trim();
    if (!SAFE_STYLE_PROPS.has(prop)) continue;
    // Block url(...), expression(...), javascript:, behavior:, @import, CSS escape backslashes
    if (/url\s*\(|expression\s*\(|javascript:|behavior:|@import|-moz-binding|\\/i.test(val)) {
      continue;
    }
    if (!val || val.length > 120) continue;
    safeParts.push(`${prop}: ${val.replace(/["<>]/g, '')}`);
  }
  return safeParts.join('; ');
}

function isSafeDataImageUrl(url: string): boolean {
  return /^data:image\/(png|jpe?g|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(url.trim());
}

function isSafeLinkUrl(url: string): boolean {
  const decoded = decodeHtmlEntities(url).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return /^(https?:\/\/|mailto:)/i.test(decoded);
}

/**
 * Pure allowlist HTML sanitizer for untrusted DOCX / clipboard rich text.
 * Works identically in Node.js unit tests and the browser without DOM sinks.
 */
export function sanitizeRichDocHtml(rawHtml: string): string {
  if (!rawHtml) return '';

  // Remove HTML comments and dangerous container blocks completely (including unclosed tails)
  let cleaned = rawHtml
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(
      /<\s*(script|style|iframe|object|embed|svg|math|form|noscript|head|title|meta|link)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
      ''
    )
    .replace(
      /<\s*(script|style|iframe|object|embed|svg|math|form|input|button|textarea|select|meta|link)\b[^>]*\/?\s*>/gi,
      ''
    )
    .replace(/<\s*(script|style|iframe|object|embed|svg|math|noscript)\b[\s\S]*$/gi, '');

  // Rewrite every remaining tag strictly against ALLOWED_TAGS and allowlisted attributes
  cleaned = cleaned.replace(
    /<\s*(\/?)\s*([a-z0-9]+)([^>]*)>/gi,
    (_match, slash: string, rawTag: string, rawAttrs: string) => {
      const tag = rawTag.toLowerCase();
      if (!ALLOWED_TAGS.has(tag)) {
        return '';
      }
      if (slash) {
        return VOID_TAGS.has(tag) ? '' : `</${tag}>`;
      }

      const attrs: string[] = [];
      const attrRegex =
        /([a-z0-9-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gi;
      let m: RegExpExecArray | null;
      while ((m = attrRegex.exec(rawAttrs)) !== null) {
        const name = m[1].toLowerCase();
        const value = (m[2] ?? m[3] ?? m[4] ?? '').trim();

        // Never allow inline event handlers or raw srcdoc
        if (name.startsWith('on') || name === 'srcdoc') continue;

        if (name === 'style') {
          const safeStyle = sanitizeInlineStyle(value);
          if (safeStyle) attrs.push(`style="${safeStyle}"`);
        } else if (name === 'data-page-break' && value === 'true') {
          attrs.push('data-page-break="true"');
        } else if (tag === 'img' && name === 'src') {
          if (isSafeDataImageUrl(value)) {
            attrs.push(`src="${value.replace(/"/g, '')}"`);
          }
        } else if (tag === 'img' && name === 'alt') {
          attrs.push(`alt="${escapeHtmlText(value.slice(0, 120))}"`);
        } else if (tag === 'a' && name === 'href') {
          if (isSafeLinkUrl(value)) {
            attrs.push(`href="${escapeHtmlText(value)}"`);
            attrs.push('rel="noopener noreferrer"');
            attrs.push('target="_blank"');
          }
        } else if (tag === 'font' && name === 'color') {
          const hex = normalizeColorToHex(value);
          if (hex) attrs.push(`color="${hex}"`);
        } else if (tag === 'font' && name === 'face') {
          const cleanFace = value.replace(/[^a-z0-9,\s-]/gi, '').slice(0, 60);
          if (cleanFace) attrs.push(`face="${cleanFace}"`);
        } else if (tag === 'font' && name === 'size') {
          const num = Number(value);
          if (num >= 1 && num <= 7) attrs.push(`size="${num}"`);
        } else if ((tag === 'td' || tag === 'th') && (name === 'colspan' || name === 'rowspan')) {
          const span = Number(value);
          if (Number.isInteger(span) && span >= 1 && span <= 12) {
            attrs.push(`${name}="${span}"`);
          }
        } else if (name === 'align' && /^(left|center|right|justify)$/i.test(value)) {
          attrs.push(`align="${value.toLowerCase()}"`);
        }
      }

      // Drop <img> tags whose src failed validation
      if (tag === 'img' && !attrs.some((a) => a.startsWith('src='))) {
        return '';
      }

      const attrStr = attrs.length > 0 ? ` ${attrs.join(' ')}` : '';
      return VOID_TAGS.has(tag) ? `<${tag}${attrStr} />` : `<${tag}${attrStr}>`;
    }
  );

  return cleaned.trim();
}

/**
 * Parses lightweight structured prose (`# Heading`, `## Subheading`, `- Bullet`, paragraphs)
 * into semantic blocks for DOCX and PDF generation.
 */
export function parseStructuredText(content: string): ParsedDocxBlock[] {
  const lines = content.split(/\r?\n/);
  const blocks: ParsedDocxBlock[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('## ')) {
      blocks.push({ kind: 'h2', text: line.slice(3).trim() });
    } else if (line.startsWith('# ')) {
      blocks.push({ kind: 'h1', text: line.slice(2).trim() });
    } else if (line.startsWith('- ') || line.startsWith('• ')) {
      blocks.push({ kind: 'bullet', text: line.slice(2).trim() });
    } else {
      blocks.push({ kind: 'paragraph', text: line });
    }
  }

  return blocks;
}

/**
 * Converts legacy plain/structured text (from OCR, .txt, or PDF extraction) into clean WYSIWYG HTML.
 */
export function structuredTextToHtml(content: string): string {
  const blocks = parseStructuredText(content);
  if (blocks.length === 0) return '<p><br /></p>';

  const parts: string[] = [];
  let inList = false;

  for (const block of blocks) {
    if (block.kind === 'bullet') {
      if (!inList) {
        parts.push('<ul>');
        inList = true;
      }
      parts.push(`<li>${escapeHtmlText(block.text)}</li>`);
      continue;
    }

    if (inList) {
      parts.push('</ul>');
      inList = false;
    }

    if (block.kind === 'h1') {
      parts.push(`<h1>${escapeHtmlText(block.text)}</h1>`);
    } else if (block.kind === 'h2') {
      parts.push(`<h2>${escapeHtmlText(block.text)}</h2>`);
    } else {
      parts.push(`<p>${escapeHtmlText(block.text)}</p>`);
    }
  }

  if (inList) parts.push('</ul>');
  return parts.join('');
}

/**
 * Extracts readable plain text from rich HTML (for live word/char count and search fallback).
 */
export function htmlToPlainText(html: string): string {
  const withBreaks = html
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*\/\s*(p|div|h1|h2|h3|li|tr|blockquote)\s*>/gi, '\n')
    .replace(/<\s*\/\s*(td|th)\s*>/gi, '  ')
    .replace(/<[^>]+>/g, '');
  return decodeHtmlEntities(withBreaks)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// --- Pure lightweight HTML DOM parser (runs in both Node.js & browser) ---

interface MiniTextNode {
  type: 'text';
  text: string;
}

interface MiniElementNode {
  type: 'element';
  tag: string;
  attrs: Record<string, string>;
  children: MiniNode[];
}

type MiniNode = MiniTextNode | MiniElementNode;

function parseMiniDom(sanitizedHtml: string): MiniElementNode {
  const root: MiniElementNode = {
    type: 'element',
    tag: 'root',
    attrs: {},
    children: [],
  };
  const stack: MiniElementNode[] = [root];
  const tokenRegex = /(<\/?[a-z0-9]+(?:\s+[^>]*)?\/?>)|([^<]+)/gi;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(sanitizedHtml)) !== null) {
    if (match[2] !== undefined) {
      const text = decodeHtmlEntities(match[2]);
      if (text) {
        stack[stack.length - 1].children.push({ type: 'text', text });
      }
      continue;
    }

    const token = match[1];
    const closeMatch = token.match(/^<\/\s*([a-z0-9]+)\s*>$/i);
    if (closeMatch) {
      const closeTag = closeMatch[1].toLowerCase();
      for (let i = stack.length - 1; i >= 1; i -= 1) {
        if (stack[i].tag === closeTag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    const openMatch = token.match(/^<\s*([a-z0-9]+)([\s\S]*?)(\/?)>$/i);
    if (!openMatch) continue;

    const tag = openMatch[1].toLowerCase();
    const rawAttrs = openMatch[2] ?? '';
    const selfClosing = openMatch[3] === '/' || VOID_TAGS.has(tag);

    const attrs: Record<string, string> = {};
    const attrRegex =
      /([a-z0-9-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gi;
    let am: RegExpExecArray | null;
    while ((am = attrRegex.exec(rawAttrs)) !== null) {
      attrs[am[1].toLowerCase()] = decodeHtmlEntities(am[2] ?? am[3] ?? am[4] ?? '');
    }

    const el: MiniElementNode = { type: 'element', tag, attrs, children: [] };
    stack[stack.length - 1].children.push(el);
    if (!selfClosing) {
      stack.push(el);
    }
  }

  return root;
}

function parseStyleMap(styleStr: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!styleStr) return out;
  for (const part of styleStr.split(';')) {
    const idx = part.indexOf(':');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim();
    if (key && val) out[key] = val;
  }
  return out;
}

function detectFontFamily(raw: string | undefined): RichFontFamily | undefined {
  if (!raw) return undefined;
  const lower = raw.toLowerCase();
  if (/courier|mono|consolas|menlo|jetbrains/i.test(lower)) return 'mono';
  if (/times|georgia|serif|garamond|cambria/i.test(lower) && !/sans-serif/i.test(lower)) {
    return 'serif';
  }
  if (/sans|arial|helvetica|inter|jakarta|calibri|verdana/i.test(lower)) return 'sans';
  return undefined;
}

function parseFontSizePt(styleSize: string | undefined, fontTagSize?: string): number | undefined {
  if (styleSize) {
    const pt = styleSize.match(/([\d.]+)\s*pt/i);
    if (pt) return Math.max(8, Math.min(36, Number(pt[1])));
    const px = styleSize.match(/([\d.]+)\s*px/i);
    if (px) return Math.max(8, Math.min(36, Math.round(Number(px[1]) * 0.75)));
  }
  if (fontTagSize) {
    const map: Record<string, number> = {
      '1': 8,
      '2': 10,
      '3': 12,
      '4': 14,
      '5': 18,
      '6': 24,
      '7': 30,
    };
    return map[fontTagSize.trim()];
  }
  return undefined;
}

function parseAlign(el: MiniElementNode, inherited: RichAlign): RichAlign {
  const style = parseStyleMap(el.attrs.style);
  const raw = (style['text-align'] ?? el.attrs.align ?? '').toLowerCase();
  if (raw === 'left' || raw === 'center' || raw === 'right' || raw === 'justify') {
    return raw;
  }
  return inherited;
}

interface InlineRunStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: string;
  highlight?: string;
  fontFamily?: RichFontFamily;
  fontSizePt?: number;
}

function deriveChildInlineStyle(el: MiniElementNode, parent: InlineRunStyle): InlineRunStyle {
  const next: InlineRunStyle = { ...parent };
  const style = parseStyleMap(el.attrs.style);

  if (el.tag === 'b' || el.tag === 'strong') next.bold = true;
  if (el.tag === 'i' || el.tag === 'em') next.italic = true;
  if (el.tag === 'u') next.underline = true;
  if (el.tag === 's' || el.tag === 'strike' || el.tag === 'del') next.strike = true;

  if (style['font-weight']) {
    const fw = style['font-weight'].toLowerCase();
    if (fw === 'bold' || fw === 'bolder' || Number(fw) >= 600) next.bold = true;
    else if (fw === 'normal' || Number(fw) <= 400) next.bold = false;
  }
  if (style['font-style']?.toLowerCase() === 'italic') next.italic = true;
  if (style['text-decoration']) {
    const td = style['text-decoration'].toLowerCase();
    if (td.includes('underline')) next.underline = true;
    if (td.includes('line-through')) next.strike = true;
  }

  const colorHex = normalizeColorToHex(style.color ?? el.attrs.color);
  if (colorHex) next.color = colorHex;

  const bgHex = normalizeColorToHex(style['background-color']);
  if (bgHex && bgHex !== '#FFFFFF') next.highlight = bgHex;

  const ff = detectFontFamily(style['font-family'] ?? el.attrs.face);
  if (ff) next.fontFamily = ff;

  const fs = parseFontSizePt(style['font-size'], el.attrs.size);
  if (fs) next.fontSizePt = fs;

  return next;
}

function collectInlineRuns(nodes: MiniNode[], style: InlineRunStyle): RichTextRun[] {
  const runs: RichTextRun[] = [];

  for (const node of nodes) {
    if (node.type === 'text') {
      const normalized = node.text.replace(/\r?\n/g, ' ');
      if (normalized) {
        runs.push({ text: normalized, ...style });
      }
      continue;
    }

    if (node.tag === 'br') {
      runs.push({ text: '\n', ...style });
      continue;
    }

    if (node.tag === 'img' || node.tag === 'table' || node.tag === 'hr') {
      continue;
    }

    const childStyle = deriveChildInlineStyle(node, style);
    runs.push(...collectInlineRuns(node.children, childStyle));
  }

  // Merge adjacent runs with identical formatting
  const merged: RichTextRun[] = [];
  for (const run of runs) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.text !== '\n' &&
      run.text !== '\n' &&
      prev.bold === run.bold &&
      prev.italic === run.italic &&
      prev.underline === run.underline &&
      prev.strike === run.strike &&
      prev.color === run.color &&
      prev.highlight === run.highlight &&
      prev.fontFamily === run.fontFamily &&
      prev.fontSizePt === run.fontSizePt
    ) {
      prev.text += run.text;
    } else {
      merged.push(run);
    }
  }
  return merged;
}

function findImagesInSubtree(node: MiniElementNode): { dataUrl: string; widthPx?: number }[] {
  const found: { dataUrl: string; widthPx?: number }[] = [];
  if (node.tag === 'img' && node.attrs.src && isSafeDataImageUrl(node.attrs.src)) {
    const style = parseStyleMap(node.attrs.style);
    const wMatch = style.width?.match(/([\d.]+)px/i);
    found.push({
      dataUrl: node.attrs.src,
      widthPx: wMatch ? Number(wMatch[1]) : undefined,
    });
  }
  for (const child of node.children) {
    if (child.type === 'element') {
      found.push(...findImagesInSubtree(child));
    }
  }
  return found;
}

function extractTableBlock(tableNode: MiniElementNode): RichDocBlock | null {
  const rows: RichTableRow[] = [];

  const visitRows = (el: MiniElementNode, inHead: boolean) => {
    for (const child of el.children) {
      if (child.type !== 'element') continue;
      if (child.tag === 'thead') {
        visitRows(child, true);
      } else if (child.tag === 'tbody') {
        visitRows(child, false);
      } else if (child.tag === 'tr') {
        const cells: RichTextRun[][] = [];
        let hasTh = inHead;
        for (const cell of child.children) {
          if (cell.type !== 'element') continue;
          if (cell.tag === 'th' || cell.tag === 'td') {
            if (cell.tag === 'th') hasTh = true;
            const cellRuns = collectInlineRuns(
              cell.children,
              cell.tag === 'th' ? { bold: true } : {}
            );
            cells.push(cellRuns.length > 0 ? cellRuns : [{ text: '' }]);
          }
        }
        if (cells.length > 0) {
          rows.push({ isHeader: hasTh, cells });
        }
      }
    }
  };

  visitRows(tableNode, false);
  return rows.length > 0 ? { kind: 'table', rows } : null;
}

const BLOCK_CONTAINER_TAGS = new Set([
  'p',
  'div',
  'h1',
  'h2',
  'h3',
  'ul',
  'ol',
  'table',
  'hr',
  'blockquote',
]);

/**
 * Parses sanitized WYSIWYG HTML into rich semantic document blocks (headings, styled runs,
 * ordered/unordered lists, tables, embedded images, horizontal dividers, and page breaks).
 */
export function parseRichHtmlToBlocks(rawHtml: string): RichDocBlock[] {
  const sanitized = sanitizeRichDocHtml(rawHtml);
  const root = parseMiniDom(sanitized);
  const blocks: RichDocBlock[] = [];

  const flushInlineBuffer = (buf: MiniNode[], align: RichAlign, style: InlineRunStyle) => {
    if (buf.length === 0) return;
    const runs = collectInlineRuns(buf, style);
    const hasText = runs.some((r) => r.text.trim().length > 0);
    if (hasText) {
      blocks.push({ kind: 'paragraph', align, runs });
    }
    buf.length = 0;
  };

  const walkChildren = (
    nodes: MiniNode[],
    inheritedAlign: RichAlign,
    inheritedStyle: InlineRunStyle
  ) => {
    const inlineBuf: MiniNode[] = [];

    for (const node of nodes) {
      if (node.type === 'text') {
        if (node.text.trim()) inlineBuf.push(node);
        continue;
      }

      if (node.tag === 'img' && node.attrs.src && isSafeDataImageUrl(node.attrs.src)) {
        flushInlineBuffer(inlineBuf, inheritedAlign, inheritedStyle);
        const style = parseStyleMap(node.attrs.style);
        const wMatch = style.width?.match(/([\d.]+)px/i);
        blocks.push({
          kind: 'image',
          dataUrl: node.attrs.src,
          widthPx: wMatch ? Number(wMatch[1]) : undefined,
        });
        continue;
      }

      if (node.tag === 'hr') {
        flushInlineBuffer(inlineBuf, inheritedAlign, inheritedStyle);
        blocks.push({ kind: 'hr' });
        continue;
      }

      if (node.attrs['data-page-break'] === 'true') {
        flushInlineBuffer(inlineBuf, inheritedAlign, inheritedStyle);
        blocks.push({ kind: 'page-break' });
        continue;
      }

      if (!BLOCK_CONTAINER_TAGS.has(node.tag)) {
        inlineBuf.push(node);
        continue;
      }

      flushInlineBuffer(inlineBuf, inheritedAlign, inheritedStyle);
      const nextAlign = parseAlign(node, inheritedAlign);
      const nextStyle = deriveChildInlineStyle(node, inheritedStyle);

      if (node.tag === 'h1' || node.tag === 'h2' || node.tag === 'h3') {
        const level = Number(node.tag.slice(1)) as 1 | 2 | 3;
        const runs = collectInlineRuns(node.children, { ...nextStyle, bold: true });
        if (runs.some((r) => r.text.trim())) {
          blocks.push({ kind: 'heading', level, align: nextAlign, runs });
        }
      } else if (node.tag === 'ul' || node.tag === 'ol') {
        const ordered = node.tag === 'ol';
        let itemIndex = 1;
        for (const child of node.children) {
          if (child.type === 'element' && child.tag === 'li') {
            const liAlign = parseAlign(child, nextAlign);
            const liStyle = deriveChildInlineStyle(child, nextStyle);
            const runs = collectInlineRuns(child.children, liStyle);
            if (runs.some((r) => r.text.trim())) {
              blocks.push({
                kind: 'list-item',
                ordered,
                index: itemIndex,
                align: liAlign,
                runs,
              });
              itemIndex += 1;
            }
          }
        }
      } else if (node.tag === 'table') {
        const tbl = extractTableBlock(node);
        if (tbl) blocks.push(tbl);
      } else {
        // <p>, <div>, <blockquote>
        const hasNestedBlocks = node.children.some(
          (c) =>
            c.type === 'element' &&
            (BLOCK_CONTAINER_TAGS.has(c.tag) || c.attrs['data-page-break'] === 'true')
        );
        if (hasNestedBlocks) {
          walkChildren(node.children, nextAlign, nextStyle);
        } else {
          const images = findImagesInSubtree(node);
          const runs = collectInlineRuns(node.children, nextStyle);
          if (runs.some((r) => r.text.trim())) {
            blocks.push({ kind: 'paragraph', align: nextAlign, runs });
          }
          for (const img of images) {
            blocks.push({ kind: 'image', dataUrl: img.dataUrl, widthPx: img.widthPx });
          }
        }
      }
    }

    flushInlineBuffer(inlineBuf, inheritedAlign, inheritedStyle);
  };

  walkChildren(root.children, 'left', {});
  return blocks;
}

// --- Image decoding helper for DOCX & PDF ---

function decodeDataImageUrl(
  dataUrl: string
): { mime: 'image/png' | 'image/jpeg'; bytes: Uint8Array } | null {
  const match = dataUrl
    .trim()
    .match(/^data:(image\/(?:png|jpe?g));base64,([a-z0-9+/=\s]+)$/i);
  if (!match) return null;
  const mime =
    match[1].toLowerCase() === 'image/png' ? 'image/png' : 'image/jpeg';
  const b64 = match[2].replace(/\s+/g, '');

  if (typeof Buffer !== 'undefined') {
    return { mime, bytes: new Uint8Array(Buffer.from(b64, 'base64')) };
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { mime, bytes };
}

function mapDocxAlignment(align: RichAlign) {
  switch (align) {
    case 'center':
      return AlignmentType.CENTER;
    case 'right':
      return AlignmentType.RIGHT;
    case 'justify':
      return AlignmentType.JUSTIFIED;
    default:
      return AlignmentType.LEFT;
  }
}

function mapDocxFontName(family?: RichFontFamily): string | undefined {
  if (family === 'serif') return 'Georgia';
  if (family === 'mono') return 'Courier New';
  if (family === 'sans') return 'Calibri';
  return undefined;
}

function mapDocxHighlight(hex?: string): 'yellow' | 'green' | 'cyan' | 'magenta' | undefined {
  if (!hex) return undefined;
  const up = hex.toUpperCase();
  if (up === '#FEF08A' || up === '#FDE047' || up === '#FDE68A') return 'yellow';
  if (up === '#BBF7D0' || up === '#86EFAC') return 'green';
  if (up === '#BAE6FD' || up === '#93C5FD') return 'cyan';
  if (up === '#FECDD3' || up === '#FDA4AF') return 'magenta';
  return 'yellow';
}

function buildDocxRuns(
  runs: RichTextRun[],
  defaults?: { sizeHalfPt?: number; bold?: boolean; colorHex?: string }
): TextRun[] {
  const out: TextRun[] = [];
  for (const run of runs) {
    if (run.text === '\n') {
      out.push(new TextRun({ break: 1 }));
      continue;
    }
    const cleanHex = (run.color ?? defaults?.colorHex)?.replace('#', '');
    out.push(
      new TextRun({
        text: run.text,
        bold: run.bold ?? defaults?.bold,
        italics: run.italic,
        underline: run.underline ? { type: UnderlineType.SINGLE } : undefined,
        strike: run.strike,
        color: cleanHex,
        highlight: mapDocxHighlight(run.highlight),
        font: mapDocxFontName(run.fontFamily),
        size: run.fontSizePt ? Math.round(run.fontSizePt * 2) : defaults?.sizeHalfPt ?? 22,
      })
    );
  }
  return out.length > 0 ? out : [new TextRun({ text: '' })];
}

function resolveMarginTwips(preset: DocPageMarginPreset | undefined): number {
  if (preset === 'narrow') return 720; // 0.5 in
  if (preset === 'wide') return 1800; // 1.25 in
  return 1152; // 0.8 in (normal)
}

function resolveDocBlocks(docData: EditableRichDoc): RichDocBlock[] {
  if (docData.html && docData.html.trim()) {
    const parsed = parseRichHtmlToBlocks(docData.html);
    if (parsed.length > 0) return parsed;
  }
  return parseRichHtmlToBlocks(structuredTextToHtml(docData.content));
}

/**
 * Generates a real valid Microsoft Word (.docx) binary Uint8Array from an EditableRichDoc,
 * preserving rich inline formatting, alignment, lists, tables, images, and page breaks.
 */
export async function generateDocxBytes(docData: EditableRichDoc): Promise<Uint8Array> {
  const blocks = resolveDocBlocks(docData);
  const children: (Paragraph | Table)[] = [];

  if (docData.title.trim()) {
    children.push(
      new Paragraph({
        text: docData.title.trim(),
        heading: HeadingLevel.TITLE,
        spacing: { after: 180 },
      })
    );
  }

  if (docData.author.trim()) {
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: docData.author.trim(),
            color: '64748B',
            size: 20,
          }),
        ],
        spacing: { after: 260 },
      })
    );
  }

  for (const block of blocks) {
    if (block.kind === 'heading') {
      const heading =
        block.level === 1
          ? HeadingLevel.HEADING_1
          : block.level === 2
          ? HeadingLevel.HEADING_2
          : HeadingLevel.HEADING_3;
      const sizeHalfPt = block.level === 1 ? 32 : block.level === 2 ? 26 : 23;
      children.push(
        new Paragraph({
          heading,
          alignment: mapDocxAlignment(block.align),
          children: buildDocxRuns(block.runs, { sizeHalfPt, bold: true }),
          spacing: { before: 220, after: 110 },
        })
      );
    } else if (block.kind === 'list-item') {
      if (block.ordered) {
        children.push(
          new Paragraph({
            alignment: mapDocxAlignment(block.align),
            children: [
              new TextRun({ text: `${block.index}. `, bold: true, size: 22 }),
              ...buildDocxRuns(block.runs, { sizeHalfPt: 22 }),
            ],
            indent: { left: 360 },
            spacing: { after: 80 },
          })
        );
      } else {
        children.push(
          new Paragraph({
            alignment: mapDocxAlignment(block.align),
            bullet: { level: 0 },
            children: buildDocxRuns(block.runs, { sizeHalfPt: 22 }),
            spacing: { after: 80 },
          })
        );
      }
    } else if (block.kind === 'table') {
      const colCount = Math.max(1, ...block.rows.map((r) => r.cells.length));
      const colPct = Math.floor(100 / colCount);
      const tableRows = block.rows.map(
        (row) =>
          new TableRow({
            tableHeader: row.isHeader,
            children: Array.from({ length: colCount }, (_, cIdx) => {
              const cellRuns = row.cells[cIdx] ?? [{ text: '' }];
              return new TableCell({
                width: { size: colPct, type: WidthType.PERCENTAGE },
                shading: row.isHeader
                  ? { type: ShadingType.CLEAR, fill: 'F1F5F9' }
                  : undefined,
                margins: { top: 80, bottom: 80, left: 110, right: 110 },
                children: [
                  new Paragraph({
                    children: buildDocxRuns(cellRuns, {
                      sizeHalfPt: 20,
                      bold: row.isHeader,
                    }),
                  }),
                ],
              });
            }),
          })
      );
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          borders: {
            top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
            bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
            left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
            right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
            insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
            insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
          },
          rows: tableRows,
        })
      );
      children.push(new Paragraph({ text: '', spacing: { after: 120 } }));
    } else if (block.kind === 'image') {
      const decoded = decodeDataImageUrl(block.dataUrl);
      if (decoded) {
        const width = Math.min(480, Math.max(120, block.widthPx ?? 360));
        const height = Math.round(width * 0.62);
        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new ImageRun({
                data: decoded.bytes,
                transformation: { width, height },
                type: decoded.mime === 'image/png' ? 'png' : 'jpg',
              }),
            ],
            spacing: { before: 120, after: 160 },
          })
        );
      }
    } else if (block.kind === 'page-break') {
      children.push(new Paragraph({ children: [new PageBreak()] }));
    } else if (block.kind === 'hr') {
      children.push(new Paragraph({ thematicBreak: true, spacing: { before: 120, after: 120 } }));
    } else {
      children.push(
        new Paragraph({
          alignment: mapDocxAlignment(block.align),
          children: buildDocxRuns(block.runs, { sizeHalfPt: 22 }),
          spacing: { after: 140 },
        })
      );
    }
  }

  const marginTwips = resolveMarginTwips(docData.pageMargins);
  const wordDoc = new Document({
    creator: docData.author.trim() || 'PDFCraft Studio',
    title: docData.title.trim() || 'Untitled Document',
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: marginTwips,
              bottom: marginTwips,
              left: marginTwips,
              right: marginTwips,
            },
          },
        },
        children: children.length > 0 ? children : [new Paragraph({ text: '' })],
      },
    ],
  });

  const buffer = await Packer.toArrayBuffer(wordDoc);
  return new Uint8Array(buffer);
}

/**
 * Parses an imported .docx binary file into an EditableRichDoc using mammoth.
 * Preserves rich HTML (headings, formatting, lists, tables, images) + sanitized plain text.
 */
export async function parseDocxBytes(
  bytes: Uint8Array,
  filename?: string
): Promise<EditableRichDoc> {
  const input =
    typeof Buffer !== 'undefined' && typeof window === 'undefined'
      ? { buffer: Buffer.from(bytes) }
      : {
          arrayBuffer: bytes.buffer.slice(
            bytes.byteOffset,
            bytes.byteOffset + bytes.byteLength
          ) as ArrayBuffer,
        };

  const [htmlRes, rawRes] = await Promise.all([
    mammoth.convertToHtml(input),
    mammoth.extractRawText(input),
  ]);

  const rawLines = rawRes.value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const fallbackTitle = (filename ?? 'Imported_Document')
    .replace(/\.(docx?|rtf|txt)$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();

  const title = rawLines[0] && rawLines[0].length <= 90 ? rawLines[0] : fallbackTitle;
  const content =
    rawLines.length > 1 && title === rawLines[0]
      ? rawLines.slice(1).join('\n\n')
      : rawLines.join('\n\n');

  const safeHtml = sanitizeRichDocHtml(htmlRes.value) || structuredTextToHtml(content);

  return {
    title: title || fallbackTitle,
    author: '',
    content,
    html: safeHtml,
    pageMargins: 'normal',
    sourceName: filename,
  };
}

// --- Multi-page A4 Rich PDF Exporter (pdf-lib) ---

function hexToPdfRgbSafe(hex: string | undefined, fallback = rgb(0.08, 0.11, 0.17)) {
  const norm = normalizeColorToHex(hex);
  if (!norm) return fallback;
  const r = parseInt(norm.slice(1, 3), 16) / 255;
  const g = parseInt(norm.slice(3, 5), 16) / 255;
  const b = parseInt(norm.slice(5, 7), 16) / 255;
  return rgb(r, g, b);
}

interface FontPalette {
  sans: { regular: PDFFont; bold: PDFFont; italic: PDFFont; boldItalic: PDFFont };
  serif: { regular: PDFFont; bold: PDFFont; italic: PDFFont; boldItalic: PDFFont };
  mono: { regular: PDFFont; bold: PDFFont; italic: PDFFont; boldItalic: PDFFont };
}

function pickPdfFont(
  palette: FontPalette,
  family: RichFontFamily | undefined,
  bold: boolean | undefined,
  italic: boolean | undefined
): PDFFont {
  const group =
    family === 'serif' ? palette.serif : family === 'mono' ? palette.mono : palette.sans;
  if (bold && italic) return group.boldItalic;
  if (bold) return group.bold;
  if (italic) return group.italic;
  return group.regular;
}

interface StyledWordToken {
  text: string;
  font: PDFFont;
  size: number;
  width: number;
  colorHex?: string;
  highlightHex?: string;
  underline?: boolean;
  strike?: boolean;
  isLineBreak?: boolean;
}

function layoutRunsIntoLines(
  runs: RichTextRun[],
  palette: FontPalette,
  maxWidth: number,
  defaultSize: number,
  defaultBold?: boolean,
  defaultColor?: string
): StyledWordToken[][] {
  const tokens: StyledWordToken[] = [];

  for (const run of runs) {
    if (run.text === '\n') {
      const f = pickPdfFont(palette, run.fontFamily, run.bold ?? defaultBold, run.italic);
      tokens.push({ text: '', font: f, size: run.fontSizePt ?? defaultSize, width: 0, isLineBreak: true });
      continue;
    }

    const font = pickPdfFont(palette, run.fontFamily, run.bold ?? defaultBold, run.italic);
    const size = run.fontSizePt ?? defaultSize;
    const clean = sanitizeWinAnsi(run.text);
    const chunks = clean.split(/(\s+)/).filter((c) => c.length > 0);
    for (const chunk of chunks) {
      const w = font.widthOfTextAtSize(chunk, size);
      tokens.push({
        text: chunk,
        font,
        size,
        width: w,
        colorHex: run.color ?? defaultColor,
        highlightHex: run.highlight,
        underline: run.underline,
        strike: run.strike,
      });
    }
  }

  const lines: StyledWordToken[][] = [];
  let current: StyledWordToken[] = [];
  let currentWidth = 0;

  for (const tok of tokens) {
    if (tok.isLineBreak) {
      lines.push(current);
      current = [];
      currentWidth = 0;
      continue;
    }
    const isSpace = /^\s+$/.test(tok.text);
    if (current.length === 0 && isSpace) continue;

    if (current.length > 0 && currentWidth + tok.width > maxWidth && !isSpace) {
      // Trim trailing whitespace on wrapped line
      while (current.length > 0 && /^\s+$/.test(current[current.length - 1].text)) {
        current.pop();
      }
      lines.push(current);
      current = [tok];
      currentWidth = tok.width;
    } else {
      current.push(tok);
      currentWidth += tok.width;
    }
  }

  if (current.length > 0) {
    while (current.length > 0 && /^\s+$/.test(current[current.length - 1].text)) {
      current.pop();
    }
    if (current.length > 0) lines.push(current);
  }

  return lines;
}

/**
 * Exports an EditableRichDoc (from WYSIWYG editor, imported DOCX, or OCR)
 * into a crisp multi-page A4 PDF binary preserving formatting, alignment, lists, tables,
 * embedded images, margins, and page breaks.
 */
export async function buildPdfFromRichDoc(
  docData: EditableRichDoc
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(docData.title.trim() || 'Document');
  if (docData.author.trim()) {
    pdf.setAuthor(docData.author.trim());
  }
  pdf.setCreator('PDFCraft Studio');

  const palette: FontPalette = {
    sans: {
      regular: await pdf.embedFont(StandardFonts.Helvetica),
      bold: await pdf.embedFont(StandardFonts.HelveticaBold),
      italic: await pdf.embedFont(StandardFonts.HelveticaOblique),
      boldItalic: await pdf.embedFont(StandardFonts.HelveticaBoldOblique),
    },
    serif: {
      regular: await pdf.embedFont(StandardFonts.TimesRoman),
      bold: await pdf.embedFont(StandardFonts.TimesRomanBold),
      italic: await pdf.embedFont(StandardFonts.TimesRomanItalic),
      boldItalic: await pdf.embedFont(StandardFonts.TimesRomanBoldItalic),
    },
    mono: {
      regular: await pdf.embedFont(StandardFonts.Courier),
      bold: await pdf.embedFont(StandardFonts.CourierBold),
      italic: await pdf.embedFont(StandardFonts.CourierOblique),
      boldItalic: await pdf.embedFont(StandardFonts.CourierBoldOblique),
    },
  };

  const PAGE_W = 595.28;
  const PAGE_H = 841.89;
  const MARGIN_X =
    docData.pageMargins === 'narrow' ? 36 : docData.pageMargins === 'wide' ? 84 : 54;
  const MARGIN_TOP = docData.pageMargins === 'narrow' ? 46 : 58;
  const MARGIN_BOTTOM = docData.pageMargins === 'narrow' ? 42 : 54;
  const CONTENT_W = PAGE_W - MARGIN_X * 2;

  const inkDark = rgb(0.08, 0.11, 0.17);
  const inkMuted = rgb(0.38, 0.44, 0.52);
  const accent = rgb(0.78, 0.2, 0.16);
  const borderLight = rgb(0.82, 0.85, 0.89);
  const headerFill = rgb(0.95, 0.96, 0.98);

  let page = pdf.addPage([PAGE_W, PAGE_H]);
  let cursorY = PAGE_H - MARGIN_TOP;

  const addNewPage = () => {
    page = pdf.addPage([PAGE_W, PAGE_H]);
    cursorY = PAGE_H - MARGIN_TOP;
  };

  const ensureSpace = (needed: number) => {
    if (cursorY - needed < MARGIN_BOTTOM) {
      addNewPage();
    }
  };

  const drawStyledLine = (
    tokens: StyledWordToken[],
    startX: number,
    maxW: number,
    align: RichAlign,
    y: number
  ) => {
    const lineW = tokens.reduce((sum, tok) => sum + tok.width, 0);
    let x = startX;
    if (align === 'center') x = startX + Math.max(0, (maxW - lineW) / 2);
    else if (align === 'right') x = startX + Math.max(0, maxW - lineW);

    for (const tok of tokens) {
      if (tok.highlightHex) {
        page.drawRectangle({
          x,
          y: y - 2.5,
          width: tok.width,
          height: tok.size + 4,
          color: hexToPdfRgbSafe(tok.highlightHex, rgb(1, 0.94, 0.54)),
        });
      }
      const color = hexToPdfRgbSafe(tok.colorHex, inkDark);
      page.drawText(tok.text, {
        x,
        y,
        size: tok.size,
        font: tok.font,
        color,
      });
      if (tok.underline && tok.text.trim()) {
        page.drawLine({
          start: { x, y: y - 1.5 },
          end: { x: x + tok.width, y: y - 1.5 },
          thickness: 0.75,
          color,
        });
      }
      if (tok.strike && tok.text.trim()) {
        page.drawLine({
          start: { x, y: y + tok.size * 0.34 },
          end: { x: x + tok.width, y: y + tok.size * 0.34 },
          thickness: 0.75,
          color,
        });
      }
      x += tok.width;
    }
  };

  // Document header banner
  page.drawRectangle({
    x: 0,
    y: PAGE_H - 6,
    width: PAGE_W,
    height: 6,
    color: accent,
  });

  if (docData.title.trim()) {
    const titleLines = layoutRunsIntoLines(
      [{ text: docData.title.trim(), bold: true, fontSizePt: 19 }],
      palette,
      CONTENT_W,
      19,
      true
    );
    for (const line of titleLines) {
      ensureSpace(26);
      drawStyledLine(line, MARGIN_X, CONTENT_W, 'left', cursorY);
      cursorY -= 25;
    }
  }

  if (docData.author.trim()) {
    ensureSpace(16);
    page.drawText(sanitizeWinAnsi(docData.author.trim()), {
      x: MARGIN_X,
      y: cursorY,
      size: 10,
      font: palette.sans.regular,
      color: inkMuted,
    });
    cursorY -= 16;
  }

  if (docData.title.trim() || docData.author.trim()) {
    page.drawLine({
      start: { x: MARGIN_X, y: cursorY },
      end: { x: PAGE_W - MARGIN_X, y: cursorY },
      thickness: 0.8,
      color: borderLight,
    });
    cursorY -= 20;
  }

  const blocks = resolveDocBlocks(docData);

  for (const block of blocks) {
    if (block.kind === 'page-break') {
      addNewPage();
      continue;
    }

    if (block.kind === 'hr') {
      ensureSpace(16);
      cursorY -= 6;
      page.drawLine({
        start: { x: MARGIN_X, y: cursorY },
        end: { x: PAGE_W - MARGIN_X, y: cursorY },
        thickness: 0.9,
        color: borderLight,
      });
      cursorY -= 14;
      continue;
    }

    if (block.kind === 'heading') {
      const size = block.level === 1 ? 16 : block.level === 2 ? 13 : 11.5;
      const color = block.level === 2 ? '#C83228' : '#0F172A';
      cursorY -= 6;
      const lines = layoutRunsIntoLines(block.runs, palette, CONTENT_W, size, true, color);
      const step = Math.round(size * 1.42);
      for (const line of lines) {
        ensureSpace(step);
        drawStyledLine(line, MARGIN_X, CONTENT_W, block.align, cursorY);
        cursorY -= step;
      }
      cursorY -= 4;
      continue;
    }

    if (block.kind === 'list-item') {
      const indent = 18;
      const lines = layoutRunsIntoLines(block.runs, palette, CONTENT_W - indent, 11);
      const marker = block.ordered ? `${block.index}.` : '•';
      lines.forEach((line, idx) => {
        const maxSize = Math.max(11, ...line.map((t) => t.size));
        const step = Math.round(maxSize * 1.45);
        ensureSpace(step);
        if (idx === 0) {
          page.drawText(marker, {
            x: MARGIN_X + 4,
            y: cursorY,
            size: 11,
            font: palette.sans.bold,
            color: accent,
          });
        }
        drawStyledLine(line, MARGIN_X + indent, CONTENT_W - indent, block.align, cursorY);
        cursorY -= step;
      });
      cursorY -= 3;
      continue;
    }

    if (block.kind === 'table') {
      const colCount = Math.max(1, ...block.rows.map((r) => r.cells.length));
      const colW = CONTENT_W / colCount;
      const padX = 6;
      const padY = 5;

      for (const row of block.rows) {
        const cellLayouts = Array.from({ length: colCount }, (_, cIdx) => {
          const runs = row.cells[cIdx] ?? [{ text: '' }];
          return layoutRunsIntoLines(runs, palette, Math.max(24, colW - padX * 2), 9.5, row.isHeader);
        });
        const maxLineCount = Math.max(1, ...cellLayouts.map((cl) => cl.length));
        const rowH = maxLineCount * 13.5 + padY * 2;
        ensureSpace(rowH + 4);

        const rowBottom = cursorY - rowH;
        for (let c = 0; c < colCount; c += 1) {
          const cellX = MARGIN_X + c * colW;
          page.drawRectangle({
            x: cellX,
            y: rowBottom,
            width: colW,
            height: rowH,
            color: row.isHeader ? headerFill : rgb(1, 1, 1),
            borderColor: borderLight,
            borderWidth: 0.7,
          });

          let textY = cursorY - padY - 9.5;
          for (const line of cellLayouts[c]) {
            drawStyledLine(line, cellX + padX, colW - padX * 2, 'left', textY);
            textY -= 13.5;
          }
        }
        cursorY = rowBottom;
      }
      cursorY -= 12;
      continue;
    }

    if (block.kind === 'image') {
      const decoded = decodeDataImageUrl(block.dataUrl);
      if (decoded) {
        const embedded =
          decoded.mime === 'image/png'
            ? await pdf.embedPng(decoded.bytes)
            : await pdf.embedJpg(decoded.bytes);
        const maxImgW = Math.min(CONTENT_W, block.widthPx ? block.widthPx * 0.75 : CONTENT_W * 0.85);
        const scale = Math.min(1, maxImgW / Math.max(1, embedded.width));
        let drawW = embedded.width * scale;
        let drawH = embedded.height * scale;
        const maxImgH = PAGE_H - MARGIN_TOP - MARGIN_BOTTOM - 20;
        if (drawH > maxImgH) {
          const hScale = maxImgH / drawH;
          drawW *= hScale;
          drawH *= hScale;
        }
        ensureSpace(drawH + 14);
        const imgX = MARGIN_X + Math.max(0, (CONTENT_W - drawW) / 2);
        page.drawImage(embedded, {
          x: imgX,
          y: cursorY - drawH,
          width: drawW,
          height: drawH,
        });
        cursorY -= drawH + 14;
      }
      continue;
    }

    // Standard rich paragraph
    const lines = layoutRunsIntoLines(block.runs, palette, CONTENT_W, 11);
    for (const line of lines) {
      const maxSize = Math.max(11, ...line.map((t) => t.size));
      const step = Math.round(maxSize * 1.45);
      ensureSpace(step);
      drawStyledLine(line, MARGIN_X, CONTENT_W, block.align, cursorY);
      cursorY -= step;
    }
    cursorY -= 7;
  }

  const saved = await pdf.save();
  return {
    bytes: new Uint8Array(saved),
    pageCount: pdf.getPageCount(),
  };
}

export function downloadBlobFile(bytes: Uint8Array, filename: string, mimeType: string): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
