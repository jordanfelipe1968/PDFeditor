import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import mammoth from 'mammoth';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { EditableRichDoc } from '../types/pdf';
import { sanitizeWinAnsi } from './pdfEngine';

export interface ParsedDocxBlock {
  kind: 'h1' | 'h2' | 'bullet' | 'paragraph';
  text: string;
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
 * Generates a real valid Microsoft Word (.docx) binary Uint8Array from an EditableRichDoc.
 */
export async function generateDocxBytes(docData: EditableRichDoc): Promise<Uint8Array> {
  const blocks = parseStructuredText(docData.content);
  const children: Paragraph[] = [];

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
    if (block.kind === 'h1') {
      children.push(
        new Paragraph({
          text: block.text,
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 240, after: 120 },
        })
      );
    } else if (block.kind === 'h2') {
      children.push(
        new Paragraph({
          text: block.text,
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 180, after: 100 },
        })
      );
    } else if (block.kind === 'bullet') {
      children.push(
        new Paragraph({
          text: block.text,
          bullet: { level: 0 },
          spacing: { after: 80 },
        })
      );
    } else {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: block.text, size: 22 })],
          spacing: { after: 140 },
        })
      );
    }
  }

  const wordDoc = new Document({
    creator: docData.author.trim() || 'PDFCraft Studio',
    title: docData.title.trim() || 'Untitled Document',
    sections: [
      {
        children:
          children.length > 0
            ? children
            : [new Paragraph({ text: '' })],
      },
    ],
  });

  const buffer = await Packer.toArrayBuffer(wordDoc);
  return new Uint8Array(buffer);
}

/**
 * Parses an imported .docx binary file into an EditableRichDoc using mammoth.
 * Works both in browser (arrayBuffer) and Node.js (Buffer) environments.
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

  const result = await mammoth.extractRawText(input);
  const rawLines = result.value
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

  return {
    title: title || fallbackTitle,
    author: '',
    content,
    sourceName: filename,
  };
}

function wrapTextLines(
  text: string,
  maxChars: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const word = words[i];
    if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  lines.push(current);
  return lines;
}

/**
 * Exports an EditableRichDoc (imported from DOCX, converted from OCR, or written fresh)
 * into a clean, multi-page A4 PDF binary via pdf-lib.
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

  const fontRegular = await pdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const PAGE_W = 595.28;
  const PAGE_H = 841.89;
  const MARGIN_X = 54;
  const MARGIN_TOP = 60;
  const MARGIN_BOTTOM = 56;
  const inkDark = rgb(0.08, 0.11, 0.17);
  const inkMuted = rgb(0.38, 0.44, 0.52);
  const accent = rgb(0.78, 0.2, 0.16);
  const lineColor = rgb(0.88, 0.9, 0.93);

  let page = pdf.addPage([PAGE_W, PAGE_H]);
  let cursorY = PAGE_H - MARGIN_TOP;

  const ensureSpace = (needed: number) => {
    if (cursorY - needed < MARGIN_BOTTOM) {
      page = pdf.addPage([PAGE_W, PAGE_H]);
      cursorY = PAGE_H - MARGIN_TOP;
    }
  };

  // Document header banner
  page.drawRectangle({
    x: 0,
    y: PAGE_H - 8,
    width: PAGE_W,
    height: 8,
    color: accent,
  });

  const cleanTitle = sanitizeWinAnsi(docData.title.trim() || 'Untitled Document');
  const titleLines = wrapTextLines(cleanTitle, 44);
  for (const line of titleLines) {
    ensureSpace(30);
    page.drawText(line, {
      x: MARGIN_X,
      y: cursorY,
      size: 20,
      font: fontBold,
      color: inkDark,
    });
    cursorY -= 26;
  }

  if (docData.author.trim()) {
    ensureSpace(18);
    page.drawText(sanitizeWinAnsi(docData.author.trim()), {
      x: MARGIN_X,
      y: cursorY,
      size: 10.5,
      font: fontRegular,
      color: inkMuted,
    });
    cursorY -= 18;
  }

  page.drawLine({
    start: { x: MARGIN_X, y: cursorY },
    end: { x: PAGE_W - MARGIN_X, y: cursorY },
    thickness: 1,
    color: lineColor,
  });
  cursorY -= 24;

  const blocks = parseStructuredText(docData.content);
  for (const block of blocks) {
    const cleanText = sanitizeWinAnsi(block.text);
    if (block.kind === 'h1') {
      cursorY -= 8;
      const lines = wrapTextLines(cleanText, 56);
      for (const line of lines) {
        ensureSpace(22);
        page.drawText(line, {
          x: MARGIN_X,
          y: cursorY,
          size: 15,
          font: fontBold,
          color: inkDark,
        });
        cursorY -= 21;
      }
      cursorY -= 4;
    } else if (block.kind === 'h2') {
      cursorY -= 6;
      const lines = wrapTextLines(cleanText, 64);
      for (const line of lines) {
        ensureSpace(19);
        page.drawText(line, {
          x: MARGIN_X,
          y: cursorY,
          size: 12.5,
          font: fontBold,
          color: accent,
        });
        cursorY -= 18;
      }
      cursorY -= 2;
    } else if (block.kind === 'bullet') {
      const lines = wrapTextLines(cleanText, 72);
      lines.forEach((line, idx) => {
        ensureSpace(16);
        if (idx === 0) {
          page.drawText('•', {
            x: MARGIN_X + 6,
            y: cursorY,
            size: 11,
            font: fontBold,
            color: accent,
          });
        }
        page.drawText(line, {
          x: MARGIN_X + 20,
          y: cursorY,
          size: 11,
          font: fontRegular,
          color: inkDark,
        });
        cursorY -= 16;
      });
      cursorY -= 4;
    } else {
      const lines = wrapTextLines(cleanText, 76);
      for (const line of lines) {
        ensureSpace(16);
        page.drawText(line, {
          x: MARGIN_X,
          y: cursorY,
          size: 11,
          font: fontRegular,
          color: inkDark,
        });
        cursorY -= 16;
      }
      cursorY -= 8;
    }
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
