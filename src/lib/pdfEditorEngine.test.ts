import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName } from 'pdf-lib';
import { createBlankPdf } from './pdfEngine';
import { commitEditorAnnotations, hexToPdfRgb } from './pdfEditorEngine';
import type { PdfEditorAnnotation } from '../types/pdf';

test('hexToPdfRgb parses valid hex codes and falls back safely', () => {
  const crimson = hexToPdfRgb('#C83228');
  assert.ok(crimson.red > 0.7 && crimson.green < 0.25);
  const fallback = hexToPdfRgb('invalid');
  assert.ok(fallback.red < 0.1);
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
