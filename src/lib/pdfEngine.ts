import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import type {
  PageNumberConfig,
  PagePlanItem,
  PdfMetadataInfo,
  WatermarkColor,
  WatermarkConfig,
} from '../types/pdf';

export interface PageRangeResult {
  valid: boolean;
  indices: number[]; // 0-based page indices
}

/**
 * Parses a human-readable 1-based page range expression such as "1-3, 5, 2"
 * into 0-based page indices validated against maxPages.
 * Blank input selects all pages [0..maxPages-1].
 */
export function parsePageRange(input: string, maxPages: number): PageRangeResult {
  if (maxPages <= 0) {
    return { valid: false, indices: [] };
  }

  const trimmed = input.trim();
  if (!trimmed) {
    return {
      valid: true,
      indices: Array.from({ length: maxPages }, (_, idx) => idx),
    };
  }

  const tokens = trimmed.split(',').map((part) => part.trim()).filter(Boolean);
  if (tokens.length === 0) {
    return { valid: false, indices: [] };
  }

  const indices: number[] = [];
  for (const token of tokens) {
    if (/^\d+$/.test(token)) {
      const pageNum = Number.parseInt(token, 10);
      if (pageNum < 1 || pageNum > maxPages) {
        return { valid: false, indices: [] };
      }
      indices.push(pageNum - 1);
      continue;
    }

    const rangeMatch = /^(\d+)\s*-\s*(\d+)$/.exec(token);
    if (!rangeMatch) {
      return { valid: false, indices: [] };
    }
    const start = Number.parseInt(rangeMatch[1], 10);
    const end = Number.parseInt(rangeMatch[2], 10);
    if (start < 1 || end < 1 || start > maxPages || end > maxPages) {
      return { valid: false, indices: [] };
    }

    if (start <= end) {
      for (let p = start; p <= end; p += 1) {
        indices.push(p - 1);
      }
    } else {
      for (let p = start; p >= end; p -= 1) {
        indices.push(p - 1);
      }
    }
  }

  return { valid: indices.length > 0, indices };
}

export function ensurePdfExtension(name: string): string {
  const clean = name.trim().replace(/[/\\:*?"<>|]/g, '_');
  if (!clean) return 'document.pdf';
  return clean.toLowerCase().endsWith('.pdf') ? clean : `${clean}.pdf`;
}

export interface PdfInspection {
  pageCount: number;
  metadata: PdfMetadataInfo;
}

export async function inspectPdfBytes(bytes: Uint8Array): Promise<PdfInspection> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  return {
    pageCount: doc.getPageCount(),
    metadata: {
      title: doc.getTitle() ?? '',
      author: doc.getAuthor() ?? '',
      subject: doc.getSubject() ?? '',
      keywords: doc.getKeywords() ?? '',
    },
  };
}

export interface MergeInputDocument {
  bytes: Uint8Array;
  pageRange?: string;
}

/**
 * Merges multiple PDF documents in sequence, honoring optional per-document page ranges.
 */
export async function mergePdfDocuments(
  sources: ReadonlyArray<MergeInputDocument>,
  title?: string
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  if (sources.length < 2) {
    throw new Error('At least two PDF documents are required to merge.');
  }

  const merged = await PDFDocument.create();
  merged.setCreator('PDFCraft Studio');
  merged.setProducer('PDFCraft Local Engine');
  if (title) {
    merged.setTitle(title);
  }

  for (const source of sources) {
    const srcDoc = await PDFDocument.load(source.bytes, { ignoreEncryption: true });
    const parsed = parsePageRange(source.pageRange ?? '', srcDoc.getPageCount());
    if (!parsed.valid) {
      throw new Error(`Invalid page range: ${source.pageRange}`);
    }
    const copiedPages = await merged.copyPages(srcDoc, parsed.indices);
    for (const page of copiedPages) {
      merged.addPage(page);
    }
  }

  const bytes = await merged.save();
  return {
    bytes: new Uint8Array(bytes),
    pageCount: merged.getPageCount(),
  };
}

/**
 * Extracts a specific sequence of 0-based page indices into a new standalone PDF.
 */
export async function splitPdfDocument(
  bytes: Uint8Array,
  pageIndices: ReadonlyArray<number>,
  title?: string
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  if (pageIndices.length === 0) {
    throw new Error('At least one page must be selected to split.');
  }

  const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const maxPages = srcDoc.getPageCount();
  for (const idx of pageIndices) {
    if (idx < 0 || idx >= maxPages) {
      throw new Error(`Page index out of bounds: ${idx + 1}`);
    }
  }

  const outDoc = await PDFDocument.create();
  outDoc.setCreator('PDFCraft Studio');
  outDoc.setProducer('PDFCraft Local Engine');
  if (title) {
    outDoc.setTitle(title);
  }
  const copied = await outDoc.copyPages(srcDoc, [...pageIndices]);
  for (const page of copied) {
    outDoc.addPage(page);
  }

  const saved = await outDoc.save();
  return {
    bytes: new Uint8Array(saved),
    pageCount: outDoc.getPageCount(),
  };
}

/**
 * Rebuilds a PDF according to a visual page plan (reorder, duplicate, delete, rotate).
 */
export async function transformPdfPages(
  bytes: Uint8Array,
  plan: ReadonlyArray<PagePlanItem>
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  if (plan.length === 0) {
    throw new Error('Page plan cannot be empty.');
  }

  const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const outDoc = await PDFDocument.create();

  const origTitle = srcDoc.getTitle();
  const origAuthor = srcDoc.getAuthor();
  const origSubject = srcDoc.getSubject();
  const origKeywords = srcDoc.getKeywords();
  if (origTitle) outDoc.setTitle(origTitle);
  if (origAuthor) outDoc.setAuthor(origAuthor);
  if (origSubject) outDoc.setSubject(origSubject);
  if (origKeywords) outDoc.setKeywords(origKeywords.split(',').map((k) => k.trim()).filter(Boolean));
  outDoc.setCreator('PDFCraft Studio');

  const indices = plan.map((item) => item.sourceIndex);
  const copiedPages = await outDoc.copyPages(srcDoc, indices);

  copiedPages.forEach((page, idx) => {
    const delta = plan[idx].rotationDelta % 360;
    if (delta !== 0) {
      const currentAngle = page.getRotation().angle;
      const nextAngle = (((currentAngle + delta) % 360) + 360) % 360;
      page.setRotation(degrees(nextAngle));
    }
    outDoc.addPage(page);
  });

  const saved = await outDoc.save();
  return {
    bytes: new Uint8Array(saved),
    pageCount: outDoc.getPageCount(),
  };
}

function resolveInkRgb(color: WatermarkColor) {
  switch (color) {
    case 'crimson':
      return rgb(0.78, 0.2, 0.16);
    case 'navy':
      return rgb(0.11, 0.24, 0.45);
    case 'slate':
    default:
      return rgb(0.28, 0.33, 0.41);
  }
}

/**
 * Sanitizes text to WinAnsi-compatible characters for StandardFonts in pdf-lib
 * so non-Latin characters never throw encoding exceptions.
 */
export function sanitizeWinAnsi(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
}

/**
 * Applies optional watermark, page numbering, and metadata updates to a PDF.
 */
export async function applyStampAndMetadata(
  bytes: Uint8Array,
  watermark: WatermarkConfig,
  pageNumbers: PageNumberConfig,
  metadata: PdfMetadataInfo
): Promise<{ bytes: Uint8Array; pageCount: number; metadata: PdfMetadataInfo }> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);

  doc.setTitle(metadata.title.trim());
  doc.setAuthor(metadata.author.trim());
  doc.setSubject(metadata.subject.trim());
  const kwList = metadata.keywords
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
  doc.setKeywords(kwList);
  doc.setCreator('PDFCraft Studio');

  const pages = doc.getPages();
  const total = pages.length;

  pages.forEach((page, index) => {
    const { width, height } = page.getSize();

    if (watermark.enabled && watermark.text.trim().length > 0) {
      const safeText = sanitizeWinAnsi(watermark.text.trim());
      const ink = resolveInkRgb(watermark.color);
      const size = Math.min(72, Math.max(12, watermark.fontSize));
      const opacity = Math.min(0.85, Math.max(0.05, watermark.opacity));
      const textWidth = fontBold.widthOfTextAtSize(safeText, size);

      if (watermark.position === 'diagonal') {
        const angleRad = Math.PI / 4;
        const x = width / 2 - (textWidth / 2) * Math.cos(angleRad);
        const y = height / 2 - (textWidth / 2) * Math.sin(angleRad);
        page.drawText(safeText, {
          x,
          y,
          size,
          font: fontBold,
          color: ink,
          opacity,
          rotate: degrees(45),
        });
      } else if (watermark.position === 'header') {
        page.drawText(safeText, {
          x: Math.max(24, (width - textWidth) / 2),
          y: height - 34,
          size: Math.min(size, 22),
          font: fontBold,
          color: ink,
          opacity,
        });
      } else {
        page.drawText(safeText, {
          x: Math.max(24, (width - textWidth) / 2),
          y: 22,
          size: Math.min(size, 22),
          font: fontBold,
          color: ink,
          opacity,
        });
      }
    }

    if (pageNumbers.enabled) {
      const num = pageNumbers.startAt + index;
      const prefix = sanitizeWinAnsi(pageNumbers.prefix);
      const label = `${prefix}${num} / ${pageNumbers.startAt + total - 1}`;
      const size = 10;
      const textWidth = fontRegular.widthOfTextAtSize(label, size);
      let x = width / 2 - textWidth / 2;
      let y = 20;

      if (pageNumbers.position === 'bottom-right') {
        x = width - textWidth - 36;
        y = 20;
      } else if (pageNumbers.position === 'top-right') {
        x = width - textWidth - 36;
        y = height - 28;
      }

      page.drawText(label, {
        x,
        y,
        size,
        font: fontRegular,
        color: rgb(0.32, 0.37, 0.45),
      });
    }
  });

  const saved = await doc.save();
  return {
    bytes: new Uint8Array(saved),
    pageCount: doc.getPageCount(),
    metadata: {
      title: metadata.title.trim(),
      author: metadata.author.trim(),
      subject: metadata.subject.trim(),
      keywords: kwList.join(', '),
    },
  };
}

export interface SeedDocumentSpec {
  title: string;
  subtitle: string;
  author: string;
  subject: string;
  keywords: string;
  accentHex: [number, number, number];
  pages: Array<{
    heading: string;
    summary: string;
    bullets: string[];
    metricLabel: string;
    metricValue: string;
  }>;
}

/**
 * Generates clean, realistic multi-page PDF documents using pdf-lib for initial workspace seeding.
 */
export async function createSeedPdf(spec: SeedDocumentSpec): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(spec.title);
  doc.setAuthor(spec.author);
  doc.setSubject(spec.subject);
  doc.setKeywords(spec.keywords.split(',').map((k) => k.trim()).filter(Boolean));
  doc.setCreator('PDFCraft Studio');

  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontMono = await doc.embedFont(StandardFonts.Courier);

  const [r, g, b] = spec.accentHex;
  const accentColor = rgb(r, g, b);
  const inkDark = rgb(0.08, 0.11, 0.17);
  const inkMuted = rgb(0.38, 0.44, 0.52);
  const lineColor = rgb(0.87, 0.89, 0.92);
  const tintBg = rgb(0.96, 0.97, 0.98);

  spec.pages.forEach((pageSpec, idx) => {
    const page = doc.addPage([595.28, 841.89]); // A4 portrait
    const { width, height } = page.getSize();

    // Top archival accent band
    page.drawRectangle({
      x: 0,
      y: height - 10,
      width,
      height: 10,
      color: accentColor,
    });

    // Header metadata strip
    page.drawText(sanitizeWinAnsi(spec.title.toUpperCase()), {
      x: 52,
      y: height - 48,
      size: 9,
      font: fontMono,
      color: accentColor,
    });
    page.drawText(`PAGE ${idx + 1} / ${spec.pages.length}`, {
      x: width - 122,
      y: height - 48,
      size: 9,
      font: fontMono,
      color: inkMuted,
    });

    page.drawLine({
      start: { x: 52, y: height - 60 },
      end: { x: width - 52, y: height - 60 },
      thickness: 1,
      color: lineColor,
    });

    // Page title & subtitle
    page.drawText(sanitizeWinAnsi(pageSpec.heading), {
      x: 52,
      y: height - 110,
      size: 24,
      font: fontBold,
      color: inkDark,
    });

    page.drawText(sanitizeWinAnsi(spec.subtitle), {
      x: 52,
      y: height - 136,
      size: 11,
      font: fontRegular,
      color: inkMuted,
    });

    // Summary block
    page.drawRectangle({
      x: 52,
      y: height - 246,
      width: width - 104,
      height: 82,
      color: tintBg,
      borderColor: lineColor,
      borderWidth: 1,
    });

    page.drawText(sanitizeWinAnsi(pageSpec.metricLabel.toUpperCase()), {
      x: 70,
      y: height - 190,
      size: 9,
      font: fontMono,
      color: inkMuted,
    });
    page.drawText(sanitizeWinAnsi(pageSpec.metricValue), {
      x: 70,
      y: height - 224,
      size: 22,
      font: fontBold,
      color: accentColor,
    });

    // Narrative text
    page.drawText(sanitizeWinAnsi(pageSpec.summary), {
      x: 52,
      y: height - 284,
      size: 12,
      font: fontRegular,
      color: inkDark,
      maxWidth: width - 104,
      lineHeight: 18,
    });

    // Structured bullet section
    let cursorY = height - 356;
    page.drawText('KEY SPECIFICATIONS', {
      x: 52,
      y: cursorY,
      size: 10,
      font: fontBold,
      color: inkMuted,
    });
    cursorY -= 26;

    pageSpec.bullets.forEach((bullet, bIdx) => {
      page.drawRectangle({
        x: 52,
        y: cursorY - 2,
        width: 18,
        height: 18,
        color: tintBg,
        borderColor: lineColor,
        borderWidth: 1,
      });
      page.drawText(`0${bIdx + 1}`, {
        x: 55,
        y: cursorY + 3,
        size: 8,
        font: fontMono,
        color: accentColor,
      });
      page.drawText(sanitizeWinAnsi(bullet), {
        x: 82,
        y: cursorY + 2,
        size: 11.5,
        font: fontRegular,
        color: inkDark,
        maxWidth: width - 136,
        lineHeight: 16,
      });
      cursorY -= 38;
    });

    // Footer divider & author note
    page.drawLine({
      start: { x: 52, y: 58 },
      end: { x: width - 52, y: 58 },
      thickness: 1,
      color: lineColor,
    });
    page.drawText(sanitizeWinAnsi(`Author: ${spec.author}  |  PDFCraft Local Workspace`), {
      x: 52,
      y: 38,
      size: 9,
      font: fontRegular,
      color: inkMuted,
    });
  });

  const saved = await doc.save();
  return new Uint8Array(saved);
}

export async function createBlankPdf(title: string): Promise<Uint8Array> {
  return createSeedPdf({
    title,
    subtitle: 'Created directly in PDFCraft Studio',
    author: 'PDFCraft User',
    subject: 'Draft Document',
    keywords: 'draft, pdfcraft',
    accentHex: [0.78, 0.2, 0.16],
    pages: [
      {
        heading: title,
        summary: 'This blank workspace document is ready to be merged, stamped, reordered, or exported.',
        bullets: [
          'Combine with other documents inside Merge Studio',
          'Reorder, duplicate, or rotate pages inside Organize & Split',
          'Add watermarks, page numbers, and metadata locally',
        ],
        metricLabel: 'Document Status',
        metricValue: 'Ready for Editing',
      },
    ],
  });
}
