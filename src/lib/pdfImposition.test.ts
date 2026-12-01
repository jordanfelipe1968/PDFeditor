import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { createBlankPdf, inspectPdfBytes, mergePdfDocuments } from './pdfEngine';
import { commitEditorAnnotations } from './pdfEditorEngine';
import {
  buildBookletPdf,
  buildNUpPdf,
  computeBookletSheets,
  cropPdfPages,
  exportTextToHtml,
  exportTextToMarkdown,
  flattenPdfForms,
} from './pdfImposition';

test('computeBookletSheets pairs pages in exact duplex saddle-stitch signature order', () => {
  assert.deepEqual(computeBookletSheets(4), [
    [4, 1],
    [2, 3],
  ]);
  assert.deepEqual(computeBookletSheets(8), [
    [8, 1],
    [2, 7],
    [6, 3],
    [4, 5],
  ]);
  assert.deepEqual(computeBookletSheets(5), [
    [null, 1],
    [2, null],
    [null, 3],
    [4, 5],
  ]);
});

test('buildBookletPdf and buildNUpPdf generate valid imposed PDFs with expected sheet counts', async () => {
  const p1 = await createBlankPdf('Page 1');
  const p2 = await createBlankPdf('Page 2');
  const p3 = await createBlankPdf('Page 3');
  const p4 = await createBlankPdf('Page 4');
  const p5 = await createBlankPdf('Page 5');
  const fivePage = await mergePdfDocuments([
    { bytes: p1 },
    { bytes: p2 },
    { bytes: p3 },
    { bytes: p4 },
    { bytes: p5 },
  ]);

  const booklet = await buildBookletPdf(fivePage.bytes);
  assert.equal(booklet.pageCount, 4); // 5 pages padded to 8 -> 4 duplex sides
  const inspectedBooklet = await inspectPdfBytes(booklet.bytes);
  assert.equal(inspectedBooklet.pageCount, 4);

  const nup2 = await buildNUpPdf(fivePage.bytes, 2);
  assert.equal(nup2.pageCount, 3); // ceil(5 / 2) = 3

  const nup4 = await buildNUpPdf(fivePage.bytes, 4);
  assert.equal(nup4.pageCount, 2); // ceil(5 / 4) = 2

  const nup9 = await buildNUpPdf(fivePage.bytes, 9);
  assert.equal(nup9.pageCount, 1); // ceil(5 / 9) = 1
});

test('cropPdfPages reduces page box dimensions accurately and rejects excessive margins', async () => {
  const base = await createBlankPdf('Crop Test');
  const origDoc = await PDFDocument.load(base);
  const origSize = origDoc.getPages()[0].getSize();

  const cropped = await cropPdfPages(base, { top: 20, right: 15, bottom: 20, left: 15 });
  const croppedDoc = await PDFDocument.load(cropped.bytes);
  const newSize = croppedDoc.getPages()[0].getSize();

  assert.ok(newSize.width < origSize.width - 70);
  assert.ok(newSize.height < origSize.height - 100);

  await assert.rejects(() =>
    cropPdfPages(base, { top: 200, right: 200, bottom: 200, left: 200 })
  );
});

test('flattenPdfForms converts AcroForm fields into static graphics with zero remaining fields', async () => {
  const base = await createBlankPdf('Form Test');
  const withForm = await commitEditorAnnotations(base, [
    {
      id: 'f1',
      pageNumber: 1,
      type: 'form-text',
      x: 0.1,
      y: 0.2,
      width: 0.3,
      height: 0.04,
      fieldName: 'client_name',
      text: 'Jordan Felipe',
    },
  ]);

  const beforeFlatten = await PDFDocument.load(withForm.bytes);
  assert.equal(beforeFlatten.getForm().getFields().length, 1);

  const flattened = await flattenPdfForms(withForm.bytes);
  assert.equal(flattened.flattenedCount, 1);

  const afterFlatten = await PDFDocument.load(flattened.bytes);
  assert.equal(afterFlatten.getForm().getFields().length, 0);
});

test('exportTextToMarkdown and exportTextToHtml format cleanly and escape unsafe HTML', () => {
  const md = exportTextToMarkdown('Report.pdf', ['Line 1\nLine 2']);
  assert.ok(md.includes('# Report'));
  assert.ok(md.includes('## Page 1'));

  const html = exportTextToHtml('<script>alert(1)</script>.pdf', ['Hello <b>World</b> & Co']);
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('Hello &lt;b&gt;World&lt;/b&gt; &amp; Co'));
});
