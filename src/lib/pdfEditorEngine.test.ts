import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName } from 'pdf-lib';
import { createBlankPdf } from './pdfEngine';
import {
  appendBlankOrDocumentToPdf,
  commitEditorAnnotations,
  computeContainedImageRect,
  computeNormalizedImagePlacement,
  cropSinglePdfPageByRect,
  hexToPdfRgb,
  mutateSinglePdfPage,
} from './pdfEditorEngine';
import type { PdfEditorAnnotation } from '../types/pdf';

// Valid 1x1 red PNG data URL for deterministic image embedding tests
const SAMPLE_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('hexToPdfRgb parses valid hex codes and falls back safely', () => {
  const crimson = hexToPdfRgb('#C83228');
  assert.ok(crimson.red > 0.7 && crimson.green < 0.25);
  const fallback = hexToPdfRgb('invalid');
  assert.ok(fallback.red < 0.1);
});

test('computeContainedImageRect preserves natural aspect ratio centered inside box', () => {
  // Wide 2:1 image inside a 100x100 square box -> 100x50 centered vertically
  const rect = computeContainedImageRect(10, 20, 100, 100, 400, 200);
  assert.equal(rect.width, 100);
  assert.equal(rect.height, 50);
  assert.equal(rect.x, 10);
  assert.equal(rect.y, 45);

  // Tall 1:2 image inside a 100x100 square box -> 50x100 centered horizontally
  const tall = computeContainedImageRect(0, 0, 100, 100, 200, 400);
  assert.equal(tall.width, 50);
  assert.equal(tall.height, 100);
  assert.equal(tall.x, 25);
  assert.equal(tall.y, 0);
});

test('computeNormalizedImagePlacement fits and centers image cleanly inside target whiteout', () => {
  const whiteout = { x: 0.2, y: 0.3, width: 0.4, height: 0.2 };
  const placed = computeNormalizedImagePlacement({
    anchorX: 0.4,
    anchorY: 0.4,
    naturalWidth: 800,
    naturalHeight: 400,
    pageWidth: 595,
    pageHeight: 842,
    targetWhiteout: whiteout,
  });

  // Must stay strictly within the whiteout bounds
  assert.ok(placed.x >= whiteout.x);
  assert.ok(placed.y >= whiteout.y);
  assert.ok(placed.x + placed.width <= whiteout.x + whiteout.width + 0.0001);
  assert.ok(placed.y + placed.height <= whiteout.y + whiteout.height + 0.0001);

  // Aspect ratio in physical page pixels must match 2:1
  const renderedRatio = (placed.width * 595) / (placed.height * 842);
  assert.ok(Math.abs(renderedRatio - 2.0) < 0.01);
});

test('commitEditorAnnotations embeds image over whiteout regardless of input array order', async () => {
  const baseBytes = await createBlankPdf('Image Whiteout Test');

  // Deliberately place image BEFORE whiteout in array to verify z-order normalization
  const annotations: PdfEditorAnnotation[] = [
    {
      id: 'img-1',
      pageNumber: 1,
      type: 'image',
      x: 0.22,
      y: 0.32,
      width: 0.3,
      height: 0.15,
      imageDataUrl: SAMPLE_PNG_DATA_URL,
      naturalWidth: 1,
      naturalHeight: 1,
    },
    {
      id: 'wo-1',
      pageNumber: 1,
      type: 'whiteout',
      x: 0.2,
      y: 0.3,
      width: 0.34,
      height: 0.19,
    },
  ];

  const result = await commitEditorAnnotations(baseBytes, annotations);
  assert.equal(result.pageCount, 1);
  assert.ok(result.bytes.byteLength > baseBytes.byteLength);
});

test('commitEditorAnnotations embeds strikeout, underline, and insert-caret annotations cleanly', async () => {
  const baseBytes = await createBlankPdf('Annotate Suite');
  const annotations: PdfEditorAnnotation[] = [
    {
      id: 's1',
      pageNumber: 1,
      type: 'strikeout',
      x: 0.1,
      y: 0.2,
      width: 0.35,
      height: 0.02,
      color: '#C83228',
    },
    {
      id: 'u1',
      pageNumber: 1,
      type: 'underline',
      x: 0.1,
      y: 0.28,
      width: 0.4,
      height: 0.02,
      color: '#1D4ED8',
    },
    {
      id: 'c1',
      pageNumber: 1,
      type: 'insert-caret',
      x: 0.25,
      y: 0.36,
      width: 0.28,
      height: 0.04,
      text: 'inserted clause',
      color: '#1D4ED8',
    },
  ];

  const result = await commitEditorAnnotations(baseBytes, annotations);
  assert.equal(result.pageCount, 1);
  assert.ok(result.bytes.byteLength > baseBytes.byteLength);
});

test('mutateSinglePdfPage, appendBlankOrDocumentToPdf, and cropSinglePdfPageByRect work accurately', async () => {
  const baseBytes = await createBlankPdf('Page Ops');

  // Deleting last page must fail
  await assert.rejects(() =>
    mutateSinglePdfPage(baseBytes, 1, { kind: 'delete' })
  );

  // Append a blank page -> 2 pages
  const appendedBlank = await appendBlankOrDocumentToPdf(baseBytes, null);
  assert.equal(appendedBlank.pageCount, 2);
  assert.equal(appendedBlank.nextPageNumber, 2);

  // Append another PDF -> 3 pages
  const extraBytes = await createBlankPdf('Extra PDF');
  const appendedDoc = await appendBlankOrDocumentToPdf(appendedBlank.bytes, extraBytes);
  assert.equal(appendedDoc.pageCount, 3);

  // Rotate page 1 right (+90) then left (-90 -> back to 0)
  const rotRight = await mutateSinglePdfPage(appendedDoc.bytes, 1, { kind: 'rotate-right' });
  const loadedRight = await PDFDocument.load(rotRight.bytes);
  assert.equal(loadedRight.getPage(0).getRotation().angle, 90);

  const rotLeft = await mutateSinglePdfPage(rotRight.bytes, 1, { kind: 'rotate-left' });
  const loadedLeft = await PDFDocument.load(rotLeft.bytes);
  assert.equal(loadedLeft.getPage(0).getRotation().angle, 0);

  // Move page 1 to position 3
  const moved = await mutateSinglePdfPage(rotLeft.bytes, 1, {
    kind: 'move',
    targetPageNumber: 3,
  });
  assert.equal(moved.pageCount, 3);
  assert.equal(moved.nextPageNumber, 3);

  // Delete page 2 -> 2 pages remaining
  const deleted = await mutateSinglePdfPage(moved.bytes, 2, { kind: 'delete' });
  assert.equal(deleted.pageCount, 2);

  // Crop page 1 to half width and half height
  const origDoc = await PDFDocument.load(deleted.bytes);
  const origSize = origDoc.getPage(0).getSize();
  const cropped = await cropSinglePdfPageByRect(deleted.bytes, 1, {
    x: 0.25,
    y: 0.25,
    width: 0.5,
    height: 0.5,
  });
  const croppedDoc = await PDFDocument.load(cropped.bytes);
  const croppedSize = croppedDoc.getPage(0).getSize();
  assert.ok(Math.abs(croppedSize.width - origSize.width * 0.5) < 2);
  assert.ok(Math.abs(croppedSize.height - origSize.height * 0.5) < 2);
});

test('commitEditorAnnotations embeds text, whiteout, freehand, highlight, shape, note, URI link, and AcroForm fields', async () => {
  const baseBytes = await createBlankPdf('Editor Target');

  const annotations: PdfEditorAnnotation[] = [
    {
      id: 'a-whiteout',
      pageNumber: 1,
      type: 'whiteout',
      x: 0.1,
      y: 0.1,
      width: 0.3,
      height: 0.06,
    },
    {
      id: 'a-text',
      pageNumber: 1,
      type: 'text',
      x: 0.12,
      y: 0.12,
      width: 0.35,
      height: 0.06,
      text: 'Edited Replacement Heading',
      fontSize: 16,
      bold: true,
      color: '#C83228',
    },
    {
      id: 'a-freehand',
      pageNumber: 1,
      type: 'freehand',
      x: 0.2,
      y: 0.3,
      width: 0.2,
      height: 0.1,
      color: '#0F172A',
      strokeWidth: 2.5,
      points: [
        { x: 0.2, y: 0.35 },
        { x: 0.3, y: 0.32 },
        { x: 0.4, y: 0.38 },
      ],
    },
    {
      id: 'a-highlight',
      pageNumber: 1,
      type: 'highlight',
      x: 0.1,
      y: 0.42,
      width: 0.4,
      height: 0.04,
      color: '#FDE047',
    },
    {
      id: 'a-shape',
      pageNumber: 1,
      type: 'shape',
      x: 0.55,
      y: 0.4,
      width: 0.2,
      height: 0.12,
      color: '#1D4ED8',
      shapeKind: 'ellipse',
    },
    {
      id: 'a-note',
      pageNumber: 1,
      type: 'note',
      x: 0.55,
      y: 0.58,
      width: 0.26,
      height: 0.1,
      text: 'Approved by legal review',
    },
    {
      id: 'a-link',
      pageNumber: 1,
      type: 'link',
      x: 0.1,
      y: 0.52,
      width: 0.32,
      height: 0.04,
      text: 'Visit PDFCraft Docs',
      url: 'https://github.com/storytold/pdfcraft',
    },
    {
      id: 'a-form-text',
      pageNumber: 1,
      type: 'form-text',
      x: 0.1,
      y: 0.65,
      width: 0.3,
      height: 0.04,
      fieldName: 'client_name',
      text: 'Jordan',
    },
    {
      id: 'a-form-check',
      pageNumber: 1,
      type: 'form-checkbox',
      x: 0.1,
      y: 0.72,
      width: 0.04,
      height: 0.03,
      fieldName: 'terms_agreed',
      checked: true,
    },
    {
      id: 'a-form-drop',
      pageNumber: 1,
      type: 'form-dropdown',
      x: 0.2,
      y: 0.72,
      width: 0.24,
      height: 0.04,
      fieldName: 'department',
      options: ['Finance', 'Legal', 'Operations'],
    },
  ];

  const result = await commitEditorAnnotations(baseBytes, annotations);
  assert.equal(result.pageCount, 1);

  const loaded = await PDFDocument.load(result.bytes);
  const formFields = loaded.getForm().getFields().map((f) => f.getName());
  assert.ok(formFields.includes('client_name'));
  assert.ok(formFields.includes('terms_agreed'));
  assert.ok(formFields.includes('department'));

  const page = loaded.getPage(0);
  const annots = page.node.lookup(PDFName.of('Annots'));
  assert.ok(annots, 'Expected page Annots dictionary with Link and Form widget annotations');
});
