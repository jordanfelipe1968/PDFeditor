import {
  PDFArray,
  PDFDocument,
  PDFName,
  PDFString,
  StandardFonts,
  degrees,
  rgb,
} from 'pdf-lib';
import type { PdfEditorAnnotation } from '../types/pdf';
import { sanitizeWinAnsi } from './pdfEngine';

export function hexToPdfRgb(hex: string | undefined) {
  const clean = (hex ?? '#0F172A').replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return rgb(0.06, 0.09, 0.16);
  }
  const r = Number.parseInt(clean.slice(0, 2), 16) / 255;
  const g = Number.parseInt(clean.slice(2, 4), 16) / 255;
  const b = Number.parseInt(clean.slice(4, 6), 16) / 255;
  return rgb(r, g, b);
}

function decodeDataUrlToBytes(dataUrl: string): {
  mime: 'image/png' | 'image/jpeg';
  bytes: Uint8Array;
} | null {
  const match = /^data:(image\/png|image\/jpe?g);base64,(.+)$/i.exec(dataUrl);
  if (!match) return null;
  const mime = match[1].toLowerCase().includes('png') ? 'image/png' : 'image/jpeg';
  const base64 = match[2];
  const binary =
    typeof atob === 'function'
      ? atob(base64)
      : Buffer.from(base64, 'base64').toString('binary');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { mime, bytes };
}

/**
 * Computes the centered, aspect-ratio-preserving ("object-contain") rectangle
 * inside a target PDF box so saved images match the editor preview with zero stretching.
 */
export function computeContainedImageRect(
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  imgW: number,
  imgH: number
): { x: number; y: number; width: number; height: number } {
  const safeBoxW = Math.max(1, boxW);
  const safeBoxH = Math.max(1, boxH);
  if (imgW <= 0 || imgH <= 0) {
    return { x: boxX, y: boxY, width: safeBoxW, height: safeBoxH };
  }
  const scale = Math.min(safeBoxW / imgW, safeBoxH / imgH);
  const width = imgW * scale;
  const height = imgH * scale;
  return {
    x: boxX + (safeBoxW - width) / 2,
    y: boxY + (safeBoxH - height) / 2,
    width,
    height,
  };
}

/**
 * Computes normalized (0..1) image box placement on a PDF page of size (pageW x pageH).
 * When a target whiteout rectangle is supplied, fits and centers the image cleanly inside
 * the whiteout bounds while preserving natural aspect ratio.
 */
export function computeNormalizedImagePlacement(params: {
  anchorX: number;
  anchorY: number;
  naturalWidth: number;
  naturalHeight: number;
  pageWidth: number;
  pageHeight: number;
  targetWhiteout?: { x: number; y: number; width: number; height: number } | null;
  defaultWidthFraction?: number;
}): { x: number; y: number; width: number; height: number } {
  const pageW = Math.max(1, params.pageWidth);
  const pageH = Math.max(1, params.pageHeight);
  const natW = Math.max(1, params.naturalWidth);
  const natH = Math.max(1, params.naturalHeight);
  const imgAspect = natW / natH;

  if (params.targetWhiteout) {
    const wo = params.targetWhiteout;
    // Slight inset (2% of box, capped at 0.004) so image sits cleanly inside whiteout borders
    const padX = Math.min(0.004, wo.width * 0.02);
    const padY = Math.min(0.004, wo.height * 0.02);
    const availWpx = Math.max(8, (wo.width - padX * 2) * pageW);
    const availHpx = Math.max(8, (wo.height - padY * 2) * pageH);
    const contained = computeContainedImageRect(
      (wo.x + padX) * pageW,
      (wo.y + padY) * pageH,
      availWpx,
      availHpx,
      natW,
      natH
    );
    return {
      x: Math.max(0, Math.min(1 - 0.02, contained.x / pageW)),
      y: Math.max(0, Math.min(1 - 0.02, contained.y / pageH)),
      width: Math.max(0.02, Math.min(1, contained.width / pageW)),
      height: Math.max(0.02, Math.min(1, contained.height / pageH)),
    };
  }

  // Standalone placement centered at anchorX/anchorY with exact aspect ratio
  const maxWidthFrac = params.defaultWidthFraction ?? 0.3;
  const maxHeightFrac = 0.32;
  let widthPx = maxWidthFrac * pageW;
  let heightPx = widthPx / imgAspect;
  if (heightPx > maxHeightFrac * pageH) {
    heightPx = maxHeightFrac * pageH;
    widthPx = heightPx * imgAspect;
  }

  const width = Math.max(0.04, Math.min(0.92, widthPx / pageW));
  const height = Math.max(0.03, Math.min(0.92, heightPx / pageH));
  const x = Math.max(0, Math.min(1 - width, params.anchorX - width / 2));
  const y = Math.max(0, Math.min(1 - height, params.anchorY - height / 2));
  return { x, y, width, height };
}

/**
 * Permanently commits interactive editor annotations (text, whiteout, image,
 * freehand paths, highlights, shapes, sticky notes, URI links, and AcroForm fields)
 * into the PDF binary via pdf-lib.
 */
export async function commitEditorAnnotations(
  sourceBytes: Uint8Array,
  annotations: ReadonlyArray<PdfEditorAnnotation>
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const doc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const form = doc.getForm();
  const pages = doc.getPages();

  // Keep unique form field names so multiple fields never collide
  const usedFieldNames = new Set(form.getFields().map((f) => f.getName()));
  const uniqueFieldName = (requested: string | undefined, fallbackPrefix: string) => {
    const base = sanitizeWinAnsi((requested ?? '').trim()) || fallbackPrefix;
    let candidate = base;
    let counter = 2;
    while (usedFieldNames.has(candidate)) {
      candidate = `${base}_${counter}`;
      counter += 1;
    }
    usedFieldNames.add(candidate);
    return candidate;
  };

  const layerPriority = (type: PdfEditorAnnotation['type']): number => {
    switch (type) {
      case 'whiteout':
        return 0;
      case 'highlight':
        return 1;
      case 'shape':
      case 'freehand':
        return 2;
      case 'image':
        return 3;
      default:
        return 4;
    }
  };

  const orderedAnnotations = [...annotations].sort(
    (a, b) => layerPriority(a.type) - layerPriority(b.type)
  );

  for (const ann of orderedAnnotations) {
    const pageIdx = ann.pageNumber - 1;
    if (pageIdx < 0 || pageIdx >= pages.length) continue;
    const page = pages[pageIdx];
    const { width: pageW, height: pageH } = page.getSize();

    const px = ann.x * pageW;
    const pw = Math.max(8, ann.width * pageW);
    const ph = Math.max(8, ann.height * pageH);
    // Convert top-down screen Y to PDF bottom-up Y
    const pyBottom = pageH - (ann.y + ann.height) * pageH;
    const pyTop = pageH - ann.y * pageH;

    switch (ann.type) {
      case 'whiteout': {
        page.drawRectangle({
          x: px,
          y: pyBottom,
          width: pw,
          height: ph,
          color: rgb(1, 1, 1),
        });
        break;
      }

      case 'highlight': {
        page.drawRectangle({
          x: px,
          y: pyBottom,
          width: pw,
          height: ph,
          color: hexToPdfRgb(ann.color ?? '#FDE047'),
          opacity: 0.38,
        });
        break;
      }

      case 'shape': {
        const strokeColor = hexToPdfRgb(ann.color ?? '#C83228');
        const borderWidth = Math.max(1, ann.strokeWidth ?? 2);
        if (ann.shapeKind === 'ellipse') {
          page.drawEllipse({
            x: px + pw / 2,
            y: pyBottom + ph / 2,
            xScale: pw / 2,
            yScale: ph / 2,
            borderColor: strokeColor,
            borderWidth,
          });
        } else {
          page.drawRectangle({
            x: px,
            y: pyBottom,
            width: pw,
            height: ph,
            borderColor: strokeColor,
            borderWidth,
          });
        }
        break;
      }

      case 'text': {
        const text = sanitizeWinAnsi(ann.text ?? '');
        if (!text.trim()) break;
        const size = Math.min(64, Math.max(8, ann.fontSize ?? 14));
        const font = ann.bold ? fontBold : fontRegular;
        const lines = text.split(/\r?\n/);
        const lineHeight = size * 1.28;
        lines.forEach((line, idx) => {
          page.drawText(line, {
            x: px,
            y: pyTop - size - idx * lineHeight,
            size,
            font,
            color: hexToPdfRgb(ann.color ?? '#0F172A'),
            maxWidth: Math.max(40, pw),
          });
        });
        break;
      }

      case 'note': {
        const text = sanitizeWinAnsi(ann.text ?? 'Note');
        // Draw compact architectural sticky note callout box
        page.drawRectangle({
          x: px,
          y: pyBottom,
          width: Math.max(120, pw),
          height: Math.max(44, ph),
          color: rgb(0.996, 0.965, 0.78),
          borderColor: rgb(0.85, 0.65, 0.13),
          borderWidth: 1,
        });
        page.drawText(text, {
          x: px + 8,
          y: pyBottom + Math.max(44, ph) - 18,
          size: 10,
          font: fontRegular,
          color: rgb(0.22, 0.16, 0.04),
          maxWidth: Math.max(104, pw - 16),
          lineHeight: 13,
        });
        break;
      }

      case 'strikeout': {
        const strokeColor = hexToPdfRgb(ann.color ?? '#C83228');
        const midY = pyBottom + ph / 2;
        page.drawLine({
          start: { x: px, y: midY },
          end: { x: px + pw, y: midY },
          thickness: Math.max(1.5, ann.strokeWidth ?? 2),
          color: strokeColor,
        });
        break;
      }

      case 'underline': {
        const strokeColor = hexToPdfRgb(ann.color ?? '#1D4ED8');
        const lineY = pyBottom + 1.5;
        page.drawLine({
          start: { x: px, y: lineY },
          end: { x: px + pw, y: lineY },
          thickness: Math.max(1.5, ann.strokeWidth ?? 2),
          color: strokeColor,
        });
        break;
      }

      case 'insert-caret': {
        const caretColor = hexToPdfRgb(ann.color ?? '#1D4ED8');
        const caretW = 10;
        const caretH = 9;
        // Classic proofreading insertion caret (^)
        page.drawLine({
          start: { x: px, y: pyBottom },
          end: { x: px + caretW / 2, y: pyBottom + caretH },
          thickness: 1.8,
          color: caretColor,
        });
        page.drawLine({
          start: { x: px + caretW / 2, y: pyBottom + caretH },
          end: { x: px + caretW, y: pyBottom },
          thickness: 1.8,
          color: caretColor,
        });
        const insertText = sanitizeWinAnsi(ann.text ?? '').trim();
        if (insertText) {
          page.drawText(insertText, {
            x: px + caretW + 5,
            y: pyBottom + 2,
            size: 10,
            font: fontBold,
            color: caretColor,
            maxWidth: Math.max(80, pw - caretW - 5),
          });
        }
        break;
      }

      case 'freehand': {
        const pts = ann.points ?? [];
        if (pts.length < 2) break;
        const strokeColor = hexToPdfRgb(ann.color ?? '#0F172A');
        const thickness = Math.max(1, ann.strokeWidth ?? 2.2);
        for (let i = 1; i < pts.length; i += 1) {
          const p0 = pts[i - 1];
          const p1 = pts[i];
          page.drawLine({
            start: { x: p0.x * pageW, y: pageH - p0.y * pageH },
            end: { x: p1.x * pageW, y: pageH - p1.y * pageH },
            thickness,
            color: strokeColor,
          });
        }
        break;
      }

      case 'image': {
        if (!ann.imageDataUrl) break;
        const decoded = decodeDataUrlToBytes(ann.imageDataUrl);
        if (!decoded) break;
        const embedded =
          decoded.mime === 'image/png'
            ? await doc.embedPng(decoded.bytes)
            : await doc.embedJpg(decoded.bytes);
        const fitted = computeContainedImageRect(
          px,
          pyBottom,
          pw,
          ph,
          embedded.width,
          embedded.height
        );
        page.drawImage(embedded, {
          x: fitted.x,
          y: fitted.y,
          width: fitted.width,
          height: fitted.height,
        });
        break;
      }

      case 'link': {
        const rawUrl = (ann.url ?? '').trim();
        const safeUrl = /^https?:\/\//i.test(rawUrl)
          ? rawUrl
          : rawUrl
          ? `https://${rawUrl}`
          : 'https://example.com';
        const label = sanitizeWinAnsi(ann.text?.trim() || safeUrl);
        // Visible underlined link text
        page.drawText(label, {
          x: px + 4,
          y: pyBottom + Math.max(4, (ph - 11) / 2),
          size: 11,
          font: fontRegular,
          color: rgb(0.09, 0.36, 0.72),
        });
        page.drawLine({
          start: { x: px + 4, y: pyBottom + Math.max(2, (ph - 11) / 2 - 2) },
          end: { x: px + pw - 4, y: pyBottom + Math.max(2, (ph - 11) / 2 - 2) },
          thickness: 0.75,
          color: rgb(0.09, 0.36, 0.72),
        });

        // Real clickable PDF URI annotation
        const linkAnnot = doc.context.obj({
          Type: 'Annot',
          Subtype: 'Link',
          Rect: [px, pyBottom, px + pw, pyBottom + ph],
          Border: [0, 0, 0],
          A: {
            Type: 'Action',
            S: 'URI',
            URI: PDFString.of(safeUrl),
          },
        });
        const linkRef = doc.context.register(linkAnnot);
        const existingAnnots = page.node.lookup(PDFName.of('Annots'));
        if (existingAnnots instanceof PDFArray) {
          existingAnnots.push(linkRef);
        } else {
          page.node.set(PDFName.of('Annots'), doc.context.obj([linkRef]));
        }
        break;
      }

      case 'form-text': {
        const name = uniqueFieldName(ann.fieldName, 'text_field');
        const textField = form.createTextField(name);
        if (ann.text) {
          textField.setText(sanitizeWinAnsi(ann.text));
        }
        textField.addToPage(page, {
          x: px,
          y: pyBottom,
          width: Math.max(80, pw),
          height: Math.max(22, ph),
          borderColor: rgb(0.55, 0.62, 0.7),
          backgroundColor: rgb(0.97, 0.98, 1),
          borderWidth: 1,
        });
        break;
      }

      case 'form-checkbox': {
        const name = uniqueFieldName(ann.fieldName, 'checkbox');
        const checkbox = form.createCheckBox(name);
        if (ann.checked) {
          checkbox.check();
        }
        const side = Math.max(16, Math.min(pw, ph));
        checkbox.addToPage(page, {
          x: px,
          y: pyBottom,
          width: side,
          height: side,
          borderColor: rgb(0.35, 0.42, 0.5),
          backgroundColor: rgb(1, 1, 1),
          borderWidth: 1,
        });
        break;
      }

      case 'form-dropdown': {
        const name = uniqueFieldName(ann.fieldName, 'dropdown');
        const dropdown = form.createDropdown(name);
        const opts =
          ann.options && ann.options.length > 0
            ? ann.options.map((o) => sanitizeWinAnsi(o)).filter(Boolean)
            : ['Option 1', 'Option 2', 'Option 3'];
        dropdown.addOptions(opts);
        if (opts[0]) dropdown.select(opts[0]);
        dropdown.addToPage(page, {
          x: px,
          y: pyBottom,
          width: Math.max(100, pw),
          height: Math.max(24, ph),
          borderColor: rgb(0.55, 0.62, 0.7),
          backgroundColor: rgb(0.97, 0.98, 1),
          borderWidth: 1,
        });
        break;
      }
    }
  }

  doc.setCreator('PDFCraft Studio');
  const saved = await doc.save();
  return {
    bytes: new Uint8Array(saved),
    pageCount: doc.getPageCount(),
  };
}

export type SinglePageMutation =
  | { kind: 'rotate-left' }
  | { kind: 'rotate-right' }
  | { kind: 'delete' }
  | { kind: 'move'; targetPageNumber: number };

/**
 * Performs an immediate single-page structural operation (Move, Delete, Rotate Left/Right)
 * directly from the Editor's Page tab.
 */
export async function mutateSinglePdfPage(
  sourceBytes: Uint8Array,
  pageNumber1Based: number,
  action: SinglePageMutation
): Promise<{ bytes: Uint8Array; pageCount: number; nextPageNumber: number }> {
  const srcDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  const total = srcDoc.getPageCount();
  const idx = Math.min(Math.max(0, pageNumber1Based - 1), total - 1);

  if (action.kind === 'rotate-left' || action.kind === 'rotate-right') {
    const page = srcDoc.getPage(idx);
    const delta = action.kind === 'rotate-left' ? -90 : 90;
    const nextAngle = (((page.getRotation().angle + delta) % 360) + 360) % 360;
    page.setRotation(degrees(nextAngle));
    const saved = await srcDoc.save();
    return {
      bytes: new Uint8Array(saved),
      pageCount: total,
      nextPageNumber: idx + 1,
    };
  }

  if (action.kind === 'delete') {
    if (total <= 1) {
      throw new Error('Cannot delete the last remaining page.');
    }
    srcDoc.removePage(idx);
    const saved = await srcDoc.save();
    const newTotal = srcDoc.getPageCount();
    return {
      bytes: new Uint8Array(saved),
      pageCount: newTotal,
      nextPageNumber: Math.min(idx + 1, newTotal),
    };
  }

  // Move current page to target 1-based position
  const targetIdx = Math.min(Math.max(0, action.targetPageNumber - 1), total - 1);
  if (targetIdx === idx) {
    return {
      bytes: new Uint8Array(sourceBytes),
      pageCount: total,
      nextPageNumber: idx + 1,
    };
  }

  const order = Array.from({ length: total }, (_, i) => i);
  const [moved] = order.splice(idx, 1);
  order.splice(targetIdx, 0, moved);

  const outDoc = await PDFDocument.create();
  outDoc.setCreator('PDFCraft Studio');
  const copied = await outDoc.copyPages(srcDoc, order);
  for (const page of copied) {
    outDoc.addPage(page);
  }
  const saved = await outDoc.save();
  return {
    bytes: new Uint8Array(saved),
    pageCount: outDoc.getPageCount(),
    nextPageNumber: targetIdx + 1,
  };
}

/**
 * Appends either a blank page matching the last page's dimensions OR all pages
 * from another PDF document onto the end of the current PDF.
 */
export async function appendBlankOrDocumentToPdf(
  sourceBytes: Uint8Array,
  appendBytes?: Uint8Array | null
): Promise<{ bytes: Uint8Array; pageCount: number; nextPageNumber: number }> {
  const doc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  const prevCount = doc.getPageCount();

  if (appendBytes && appendBytes.byteLength > 0) {
    const extraDoc = await PDFDocument.load(appendBytes, { ignoreEncryption: true });
    const indices = extraDoc.getPageIndices();
    const copied = await doc.copyPages(extraDoc, indices);
    for (const page of copied) {
      doc.addPage(page);
    }
  } else {
    const lastPage = doc.getPage(Math.max(0, prevCount - 1));
    const { width, height } = lastPage.getSize();
    doc.addPage([width, height]);
  }

  doc.setCreator('PDFCraft Studio');
  const saved = await doc.save();
  return {
    bytes: new Uint8Array(saved),
    pageCount: doc.getPageCount(),
    nextPageNumber: prevCount + 1,
  };
}

/**
 * Crops a single page using a top-down normalized rectangle (0..1) drawn on the canvas.
 */
export async function cropSinglePdfPageByRect(
  sourceBytes: Uint8Array,
  pageNumber1Based: number,
  rect: { x: number; y: number; width: number; height: number }
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  if (rect.width < 0.05 || rect.height < 0.05) {
    throw new Error('Crop selection is too small.');
  }

  const doc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  const idx = Math.min(Math.max(0, pageNumber1Based - 1), doc.getPageCount() - 1);
  const page = doc.getPage(idx);
  const { width: pageW, height: pageH } = page.getSize();

  const cropX = Math.max(0, Math.min(pageW - 36, rect.x * pageW));
  const cropW = Math.max(36, Math.min(pageW - cropX, rect.width * pageW));
  const cropH = Math.max(36, Math.min(pageH, rect.height * pageH));
  const cropY = Math.max(0, Math.min(pageH - cropH, pageH - (rect.y + rect.height) * pageH));

  page.setCropBox(cropX, cropY, cropW, cropH);
  page.setMediaBox(cropX, cropY, cropW, cropH);

  doc.setCreator('PDFCraft Studio');
  const saved = await doc.save();
  return {
    bytes: new Uint8Array(saved),
    pageCount: doc.getPageCount(),
  };
}
