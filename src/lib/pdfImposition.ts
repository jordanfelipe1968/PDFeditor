import { PDFDocument, rgb } from 'pdf-lib';

export type BookletSheetPair = [number | null, number | null];
export type NUpGridOption = 2 | 4 | 6 | 9;

export interface CropMarginsMm {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/**
 * Computes duplex saddle-stitch booklet imposition sheet pairs (1-based page numbers,
 * or null for padded blank sides when totalPages is not a multiple of 4).
 * Example (4 pages): [[4, 1], [2, 3]]
 * Example (8 pages): [[8, 1], [2, 7], [6, 3], [4, 5]]
 */
export function computeBookletSheets(totalPages: number): BookletSheetPair[] {
  if (totalPages <= 0) return [];
  const padded = Math.ceil(totalPages / 4) * 4;
  const sheetSides = padded / 2;
  const pairs: BookletSheetPair[] = [];

  for (let s = 0; s < sheetSides; s += 1) {
    const low = s + 1;
    const high = padded - s;
    const rawLeft = s % 2 === 0 ? high : low;
    const rawRight = s % 2 === 0 ? low : high;
    pairs.push([
      rawLeft <= totalPages ? rawLeft : null,
      rawRight <= totalPages ? rawRight : null,
    ]);
  }

  return pairs;
}

/**
 * Imposes a PDF into a saddle-stitch duplex printable Booklet on landscape A4 sheets
 * (Folio-style booklet printing engine).
 */
export async function buildBookletPdf(
  sourceBytes: Uint8Array,
  options?: { drawFoldGuide?: boolean }
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const srcDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  const totalPages = srcDoc.getPageCount();
  const sheetPairs = computeBookletSheets(totalPages);

  const outDoc = await PDFDocument.create();
  outDoc.setCreator('PDFCraft Studio');

  // Landscape A4 sheet (points)
  const SHEET_W = 841.89;
  const SHEET_H = 595.28;
  const HALF_W = SHEET_W / 2;
  const PADDING = 12;

  const embeddedPages = await outDoc.embedPages(srcDoc.getPages());

  for (const [leftNum, rightNum] of sheetPairs) {
    const sheet = outDoc.addPage([SHEET_W, SHEET_H]);

    const placeHalf = (pageNum1Based: number | null, slotIndex: 0 | 1) => {
      if (!pageNum1Based) return;
      const embedded = embeddedPages[pageNum1Based - 1];
      if (!embedded) return;

      const availW = HALF_W - PADDING * 2;
      const availH = SHEET_H - PADDING * 2;
      const scale = Math.min(availW / embedded.width, availH / embedded.height);
      const drawW = embedded.width * scale;
      const drawH = embedded.height * scale;
      const slotX = slotIndex === 0 ? 0 : HALF_W;

      sheet.drawPage(embedded, {
        x: slotX + (HALF_W - drawW) / 2,
        y: (SHEET_H - drawH) / 2,
        width: drawW,
        height: drawH,
      });
    };

    placeHalf(leftNum, 0);
    placeHalf(rightNum, 1);

    if (options?.drawFoldGuide !== false) {
      sheet.drawLine({
        start: { x: HALF_W, y: 10 },
        end: { x: HALF_W, y: SHEET_H - 10 },
        thickness: 0.5,
        color: rgb(0.75, 0.78, 0.82),
        dashArray: [4, 4],
      });
    }
  }

  const saved = await outDoc.save();
  return {
    bytes: new Uint8Array(saved),
    pageCount: outDoc.getPageCount(),
  };
}

/**
 * Imposes multiple source pages onto a single sheet (2, 4, 6, or 9 pages per sheet).
 */
export async function buildNUpPdf(
  sourceBytes: Uint8Array,
  pagesPerSheet: NUpGridOption
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const srcDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  const totalPages = srcDoc.getPageCount();
  const outDoc = await PDFDocument.create();
  outDoc.setCreator('PDFCraft Studio');

  // Grid dimensions & sheet orientation
  const layout: Record<
    NUpGridOption,
    { cols: number; rows: number; sheetW: number; sheetH: number }
  > = {
    2: { cols: 2, rows: 1, sheetW: 841.89, sheetH: 595.28 },
    4: { cols: 2, rows: 2, sheetW: 595.28, sheetH: 841.89 },
    6: { cols: 3, rows: 2, sheetW: 841.89, sheetH: 595.28 },
    9: { cols: 3, rows: 3, sheetW: 595.28, sheetH: 841.89 },
  };

  const { cols, rows, sheetW, sheetH } = layout[pagesPerSheet];
  const MARGIN = 18;
  const GAP = 10;
  const cellW = (sheetW - MARGIN * 2 - GAP * (cols - 1)) / cols;
  const cellH = (sheetH - MARGIN * 2 - GAP * (rows - 1)) / rows;

  const embeddedPages = await outDoc.embedPages(srcDoc.getPages());

  for (let start = 0; start < totalPages; start += pagesPerSheet) {
    const sheet = outDoc.addPage([sheetW, sheetH]);
    for (let slot = 0; slot < pagesPerSheet; slot += 1) {
      const srcIdx = start + slot;
      if (srcIdx >= totalPages) break;

      const embedded = embeddedPages[srcIdx];
      const col = slot % cols;
      const row = Math.floor(slot / cols);

      const scale = Math.min(cellW / embedded.width, cellH / embedded.height);
      const drawW = embedded.width * scale;
      const drawH = embedded.height * scale;

      const cellLeft = MARGIN + col * (cellW + GAP);
      const cellTop = sheetH - MARGIN - row * (cellH + GAP);
      const cellBottom = cellTop - cellH;

      sheet.drawPage(embedded, {
        x: cellLeft + (cellW - drawW) / 2,
        y: cellBottom + (cellH - drawH) / 2,
        width: drawW,
        height: drawH,
      });

      // Subtle architectural frame border around each imposed tile
      sheet.drawRectangle({
        x: cellLeft + (cellW - drawW) / 2,
        y: cellBottom + (cellH - drawH) / 2,
        width: drawW,
        height: drawH,
        borderColor: rgb(0.84, 0.87, 0.9),
        borderWidth: 0.5,
      });
    }
  }

  const saved = await outDoc.save();
  return {
    bytes: new Uint8Array(saved),
    pageCount: outDoc.getPageCount(),
  };
}

/**
 * Crops margins (in millimeters) from all or selected pages using PDF CropBox & MediaBox.
 */
export async function cropPdfPages(
  sourceBytes: Uint8Array,
  marginsMm: CropMarginsMm,
  pageIndices0Based?: number[]
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const doc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  const pages = doc.getPages();
  const MM_TO_PT = 72 / 25.4;

  const topPt = Math.max(0, marginsMm.top) * MM_TO_PT;
  const rightPt = Math.max(0, marginsMm.right) * MM_TO_PT;
  const bottomPt = Math.max(0, marginsMm.bottom) * MM_TO_PT;
  const leftPt = Math.max(0, marginsMm.left) * MM_TO_PT;

  const targetIndices =
    pageIndices0Based && pageIndices0Based.length > 0
      ? pageIndices0Based
      : pages.map((_, idx) => idx);

  for (const idx of targetIndices) {
    const page = pages[idx];
    if (!page) continue;
    const box = page.getCropBox();
    const newW = box.width - leftPt - rightPt;
    const newH = box.height - topPt - bottomPt;
    if (newW < 72 || newH < 72) {
      throw new Error('Crop margins exceed safe minimum page size (25mm).');
    }
    const newX = box.x + leftPt;
    const newY = box.y + bottomPt;
    page.setCropBox(newX, newY, newW, newH);
    page.setMediaBox(newX, newY, newW, newH);
  }

  const saved = await doc.save();
  return {
    bytes: new Uint8Array(saved),
    pageCount: doc.getPageCount(),
  };
}

/**
 * Permanently flattens all interactive AcroForm fields into static page graphics
 * (KillerPDF form flattening).
 */
export async function flattenPdfForms(
  sourceBytes: Uint8Array
): Promise<{ bytes: Uint8Array; pageCount: number; flattenedCount: number }> {
  const doc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  const form = doc.getForm();
  const fieldCount = form.getFields().length;
  if (fieldCount > 0) {
    form.flatten();
  }
  const saved = await doc.save();
  return {
    bytes: new Uint8Array(saved),
    pageCount: doc.getPageCount(),
    flattenedCount: fieldCount,
  };
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Exports extracted page text arrays to clean Markdown (.md).
 */
export function exportTextToMarkdown(title: string, pages: ReadonlyArray<string>): string {
  const cleanTitle = title.replace(/\.pdf$/i, '').trim() || 'Document';
  const sections = pages.map((text, idx) => {
    const body = text.trim() || '_[Empty page]_';
    return `## Page ${idx + 1}\n\n${body}`;
  });
  return `# ${cleanTitle}\n\n${sections.join('\n\n---\n\n')}\n`;
}

/**
 * Exports extracted page text arrays to a clean, self-contained HTML5 document (.html)
 * with strict HTML entity escaping.
 */
export function exportTextToHtml(title: string, pages: ReadonlyArray<string>): string {
  const cleanTitle = title.replace(/\.pdf$/i, '').trim() || 'Document';
  const bodyHtml = pages
    .map((text, idx) => {
      const paragraphs = text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => `      <p>${escapeHtml(line)}</p>`)
        .join('\n');
      return `    <section class="page">\n      <h2>Page ${idx + 1}</h2>\n${
        paragraphs || '      <p><em>Empty page</em></p>'
      }\n    </section>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(cleanTitle)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; background: #f8f9fa; margin: 0; padding: 32px 20px; line-height: 1.65; }
    main { max-width: 780px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 40px; }
    h1 { font-size: 24px; margin: 0 0 24px; padding-bottom: 12px; border-bottom: 2px solid #c83228; }
    h2 { font-size: 14px; text-transform: uppercase; letter-spacing: 0.06em; color: #64748b; margin: 28px 0 12px; }
    p { margin: 0 0 10px; }
  </style>
</head>
<body>
  <main>
    <h1>${escapeHtml(cleanTitle)}</h1>
${bodyHtml}
  </main>
</body>
</html>
`;
}
