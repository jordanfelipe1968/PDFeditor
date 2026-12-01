import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectPdfBytes } from './pdfEngine';
import {
  buildPdfFromRichDoc,
  generateDocxBytes,
  htmlToPlainText,
  parseDocxBytes,
  parseRichHtmlToBlocks,
  parseStructuredText,
  sanitizeRichDocHtml,
  structuredTextToHtml,
} from './docxEngine';

// Valid 1x1 solid red PNG data URL for embedded image export tests
const SAMPLE_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC';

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

test('sanitizeRichDocHtml strips scripts, event handlers, and javascript URLs while preserving formatting', () => {
  const dirty = `
    <h1 onclick="alert(1)" style="text-align: center; color: #C83228;">Title</h1>
    <script>window.hacked = true;</script>
    <p><strong onmouseover="evil()">Bold</strong> and <a href="javascript:alert(1)">bad</a> and <a href="https://example.com">good</a></p>
    <img src="javascript:alert(1)" onerror="evil()" />
    <img src="${SAMPLE_PNG_DATA_URL}" alt="Pixel" />
    <iframe src="https://evil.example"></iframe>
  `;
  const clean = sanitizeRichDocHtml(dirty);
  assert.equal(/<script/i.test(clean), false);
  assert.equal(/<iframe/i.test(clean), false);
  assert.equal(/onclick|onmouseover|onerror/i.test(clean), false);
  assert.equal(/javascript:/i.test(clean), false);
  assert.match(clean, /<h1 style="text-align: center; color: #C83228">Title<\/h1>/);
  assert.match(clean, /<strong>Bold<\/strong>/);
  assert.match(clean, /href="https:\/\/example\.com"/);
  assert.match(clean, /data:image\/png;base64,/);
});

test('parseRichHtmlToBlocks parses headings, inline runs, lists, tables, images, and page breaks', () => {
  const html = `
    <h1 style="text-align: center;">Quarterly Plan</h1>
    <p>Normal <strong style="color: #C83228;">urgent</strong> <em>italic</em> <u>under</u></p>
    <ol><li>First step</li><li>Second step</li></ol>
    <table><thead><tr><th>Metric</th><th>Value</th></tr></thead><tbody><tr><td>Margin</td><td>78%</td></tr></tbody></table>
    <img src="${SAMPLE_PNG_DATA_URL}" />
    <div data-page-break="true"></div>
    <p>Page two body</p>
  `;
  const blocks = parseRichHtmlToBlocks(html);
  assert.equal(blocks[0].kind, 'heading');
  assert.equal(blocks[0].align, 'center');
  assert.equal(blocks[1].kind, 'paragraph');
  assert.equal(blocks[1].runs.some((r) => r.bold && r.color === '#C83228'), true);
  assert.equal(blocks[2].kind, 'list-item');
  assert.equal(blocks[2].ordered, true);
  assert.equal(blocks[3].kind, 'list-item');
  assert.equal(blocks[3].index, 2);
  assert.equal(blocks[4].kind, 'table');
  assert.equal(blocks[4].rows.length, 2);
  assert.equal(blocks[4].rows[0].isHeader, true);
  assert.equal(blocks[5].kind, 'image');
  assert.equal(blocks[6].kind, 'page-break');
  assert.equal(blocks[7].kind, 'paragraph');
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
  assert.ok(parsed.html && parsed.html.includes('First milestone'));

  const exportedPdf = await buildPdfFromRichDoc(parsed);
  assert.ok(exportedPdf.pageCount >= 1);
  const inspected = await inspectPdfBytes(exportedPdf.bytes);
  assert.equal(inspected.metadata.title, 'Annual Operations Plan');
});

test('Rich WYSIWYG HTML with table, image, and page break round-trips to DOCX and multi-page PDF', async () => {
  const richHtml = `
    <h1>Relatorio Completo</h1>
    <p style="text-align: justify;">Texto em <b>negrito</b>, <i>italico</i> e <span style="color: #1D4ED8; background-color: #FEF08A;">destaque</span>.</p>
    <table><tr><th>Item</th><th>Status</th></tr><tr><td>A4 Preview</td><td>OK</td></tr></table>
    <img src="${SAMPLE_PNG_DATA_URL}" />
    <div data-page-break="true"></div>
    <h2>Segunda Pagina</h2>
    <ul><li>Item A</li><li>Item B</li></ul>
  `;

  const docData = {
    title: 'Word Style Doc',
    author: 'Jordan Felipe',
    content: htmlToPlainText(richHtml),
    html: richHtml,
    pageMargins: 'narrow' as const,
  };

  const docxBytes = await generateDocxBytes(docData);
  assert.equal(docxBytes[0], 0x50);
  assert.equal(docxBytes[1], 0x4b);

  const reparsed = await parseDocxBytes(docxBytes, 'Word_Style_Doc.docx');
  assert.match(reparsed.html ?? '', /<table/i);
  assert.match(reparsed.content, /A4 Preview/);

  const pdfResult = await buildPdfFromRichDoc(docData);
  assert.equal(pdfResult.pageCount, 2);

  // Confirm structuredTextToHtml escapes unsafe characters
  const safeConverted = structuredTextToHtml('# Hello <script>x</script>\n- Bullet');
  assert.equal(safeConverted.includes('<script>'), false);
  assert.match(safeConverted, /&lt;script&gt;/);
});
