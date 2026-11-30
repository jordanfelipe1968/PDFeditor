import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import {
  applyStampAndMetadata,
  createBlankPdf,
  createSeedPdf,
  ensurePdfExtension,
  inspectPdfBytes,
  mergePdfDocuments,
  parsePageRange,
  splitPdfDocument,
  transformPdfPages,
} from './pdfEngine';

async function makeSamplePdf(pageCount: number, title: string): Promise<Uint8Array> {
  return createSeedPdf({
    title,
    subtitle: 'Unit test fixture',
    author: 'Test Runner',
    subject: 'Verification',
    keywords: 'test, pdf',
    accentHex: [0.78, 0.2, 0.16],
    pages: Array.from({ length: pageCount }, (_, i) => ({
      heading: `${title} Page ${i + 1}`,
      summary: 'Deterministic page content for verification.',
      bullets: ['Item one', 'Item two'],
      metricLabel: 'Index',
      metricValue: `#${i + 1}`,
    })),
  });
}

test('parsePageRange handles blank, single pages, ranges, reverse ranges, and rejects invalid ranges', () => {
  assert.deepEqual(parsePageRange('', 4), { valid: true, indices: [0, 1, 2, 3] });
  assert.deepEqual(parsePageRange('1-3, 5', 5), { valid: true, indices: [0, 1, 2, 4] });
  assert.deepEqual(parsePageRange('3-1', 4), { valid: true, indices: [2, 1, 0] });
  assert.equal(parsePageRange('0-2', 4).valid, false);
  assert.equal(parsePageRange('1-6', 4).valid, false);
  assert.equal(parsePageRange('abc', 4).valid, false);
});

test('ensurePdfExtension normalizes file names safely', () => {
  assert.equal(ensurePdfExtension('report'), 'report.pdf');
  assert.equal(ensurePdfExtension('report.PDF'), 'report.PDF');
  assert.equal(ensurePdfExtension('  '), 'document.pdf');
});

test('mergePdfDocuments merges multiple PDFs and respects page ranges', async () => {
  const docA = await makeSamplePdf(3, 'Doc A');
  const docB = await makeSamplePdf(2, 'Doc B');

  const fullMerge = await mergePdfDocuments([{ bytes: docA }, { bytes: docB }], 'Combined');
  assert.equal(fullMerge.pageCount, 5);
  const inspected = await inspectPdfBytes(fullMerge.bytes);
  assert.equal(inspected.pageCount, 5);
  assert.equal(inspected.metadata.title, 'Combined');

  const partialMerge = await mergePdfDocuments([
    { bytes: docA, pageRange: '1-2' },
    { bytes: docB, pageRange: '2' },
  ]);
  assert.equal(partialMerge.pageCount, 3);
});

test('splitPdfDocument extracts exact pages into a valid new PDF', async () => {
  const docA = await makeSamplePdf(4, 'Source');
  const extracted = await splitPdfDocument(docA, [0, 3], 'Extract');
  assert.equal(extracted.pageCount, 2);
  const inspected = await inspectPdfBytes(extracted.bytes);
  assert.equal(inspected.pageCount, 2);
  assert.equal(inspected.metadata.title, 'Extract');
});

test('transformPdfPages reorders, duplicates, deletes, and rotates pages accurately', async () => {
  const docA = await makeSamplePdf(3, 'Organize');
  const transformed = await transformPdfPages(docA, [
    { planId: 'p1', sourceIndex: 2, rotationDelta: 90 },
    { planId: 'p2', sourceIndex: 0, rotationDelta: 180 },
    { planId: 'p3', sourceIndex: 0, rotationDelta: 0 },
  ]);
  assert.equal(transformed.pageCount, 3);
  const loaded = await PDFDocument.load(transformed.bytes);
  assert.equal(loaded.getPage(0).getRotation().angle, 90);
  assert.equal(loaded.getPage(1).getRotation().angle, 180);
  assert.equal(loaded.getPage(2).getRotation().angle, 0);
});

test('applyStampAndMetadata updates metadata and stamps watermarks/page numbers without errors', async () => {
  const blank = await createBlankPdf('Draft');
  const result = await applyStampAndMetadata(
    blank,
    {
      enabled: true,
      text: 'CONFIDENCIAL',
      opacity: 0.25,
      fontSize: 42,
      position: 'diagonal',
      color: 'crimson',
    },
    {
      enabled: true,
      position: 'bottom-right',
      startAt: 1,
      prefix: 'P. ',
    },
    {
      title: 'Stamped Report',
      author: 'Ana Silva',
      subject: 'Audit',
      keywords: 'q4, approved',
    }
  );
  assert.equal(result.pageCount, 1);
  const inspected = await inspectPdfBytes(result.bytes);
  assert.equal(inspected.metadata.title, 'Stamped Report');
  assert.equal(inspected.metadata.author, 'Ana Silva');
  assert.equal(inspected.metadata.subject, 'Audit');
});
