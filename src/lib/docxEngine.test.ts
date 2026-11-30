import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectPdfBytes } from './pdfEngine';
import {
  buildPdfFromRichDoc,
  generateDocxBytes,
  parseDocxBytes,
  parseStructuredText,
} from './docxEngine';

test('parseStructuredText classifies headings, bullets, and paragraphs', () => {
  const blocks = parseStructuredText(
    '# Executive Summary\n## Q4 Highlights\n- Margin grew 340 bps\nRegular paragraph text.'
  );
  assert.deepEqual(blocks, [
    { kind: 'h1', text: 'Executive Summary' },
    { kind: 'h2', text: 'Q4 Highlights' },
    { kind: 'bullet', text: 'Margin grew 340 bps' },
    { kind: 'paragraph', text: 'Regular paragraph text.' },
  ]);
});

test('DOCX round-trip: generateDocxBytes -> parseDocxBytes -> buildPdfFromRichDoc', async () => {
  const docxBytes = await generateDocxBytes({
    title: 'Annual Operations Plan',
    author: 'Camila Rocha',
    content: '# Overview\nThis document verifies real DOCX creation and parsing.\n- First milestone\n- Second milestone',
  });

  // DOCX files are ZIP archives starting with PK (0x50, 0x4B)
  assert.equal(docxBytes[0], 0x50);
  assert.equal(docxBytes[1], 0x4b);

  const parsed = await parseDocxBytes(docxBytes, 'Annual_Operations_Plan.docx');
  assert.equal(parsed.title, 'Annual Operations Plan');
  assert.match(parsed.content, /verifies real DOCX creation/);
  assert.match(parsed.content, /First milestone/);

  const exportedPdf = await buildPdfFromRichDoc(parsed);
  assert.ok(exportedPdf.pageCount >= 1);
  const inspected = await inspectPdfBytes(exportedPdf.bytes);
  assert.equal(inspected.metadata.title, 'Annual Operations Plan');
});
