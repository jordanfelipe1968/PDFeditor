import {
  PDFArray,
  PDFDocument,
  PDFName,
  PDFString,
  StandardFonts,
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

  const orderedAnnotations = [
    ...annotations.filter((a) => a.type === 'whiteout'),
    ...annotations.filter((a) => a.type !== 'whiteout'),
  ];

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
        page.drawImage(embedded, {
          x: px,
          y: pyBottom,
          width: pw,
          height: ph,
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
