import test from 'node:test';
import assert from 'node:assert/strict';
import { compareDocumentPages, diffTextLines } from './pdfCompare';

test('diffTextLines identifies unchanged, added, and removed lines accurately', () => {
  const diff = diffTextLines(
    ['Executive Summary', 'Revenue: $14.2M', 'Net Margin: 24%'],
    ['Executive Summary', 'Revenue: $16.8M', 'Net Margin: 24%', 'Outlook: Positive']
  );

  assert.equal(diff.filter((d) => d.kind === 'same').length, 2);
  assert.equal(diff.filter((d) => d.kind === 'removed').length, 1);
  assert.equal(diff.filter((d) => d.kind === 'added').length, 2);
  assert.equal(diff.find((d) => d.kind === 'removed')?.text, 'Revenue: $14.2M');
  assert.ok(diff.some((d) => d.kind === 'added' && d.text === 'Outlook: Positive'));
});

test('compareDocumentPages aggregates multi-page changes and handles mismatched page counts', () => {
  const summary = compareDocumentPages(
    ['Page One\nLine A', 'Page Two\nUnchanged'],
    ['Page One\nLine B', 'Page Two\nUnchanged', 'Page Three\nAppendix']
  );

  assert.equal(summary.totalPagesCompared, 3);
  assert.equal(summary.changedPages, 2);
  assert.equal(summary.pages[0].hasChanges, true);
  assert.equal(summary.pages[1].hasChanges, false);
  assert.equal(summary.pages[2].hasChanges, true);
  assert.equal(summary.totalRemoved, 1);
  assert.equal(summary.totalAdded, 3);
});
