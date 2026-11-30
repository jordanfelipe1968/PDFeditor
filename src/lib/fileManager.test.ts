import test from 'node:test';
import assert from 'node:assert/strict';
import type { ManagedPdfFile } from '../types/pdf';
import {
  computeFolderCounts,
  computeWorkspaceStats,
  filterAndSortFiles,
} from './fileManager';

const sampleFiles: ManagedPdfFile[] = [
  {
    id: 'f1',
    name: 'Zebra_Contract.pdf',
    folderId: 'contracts',
    size: 4096,
    pageCount: 2,
    createdAt: 100,
    updatedAt: 300,
    starred: true,
    bytes: new Uint8Array([1, 2]),
    metadata: { title: 'Service Agreement', author: 'Camila Rocha', subject: '', keywords: '' },
  },
  {
    id: 'f2',
    name: 'Alpha_Report.pdf',
    folderId: 'reports',
    size: 12000,
    pageCount: 6,
    createdAt: 200,
    updatedAt: 500,
    starred: false,
    bytes: new Uint8Array([1, 2]),
    metadata: { title: 'Q4 Summary', author: 'Min-Jun Park', subject: 'Finance', keywords: '' },
  },
  {
    id: 'f3',
    name: 'Beta_Checklist.pdf',
    folderId: 'general',
    size: 2000,
    pageCount: 1,
    createdAt: 150,
    updatedAt: 150,
    starred: true,
    bytes: new Uint8Array([1, 2]),
    metadata: { title: 'Onboarding', author: 'Alex Rivera', subject: '', keywords: '' },
  },
];

test('filterAndSortFiles filters by folder, starred status, and metadata search', () => {
  const byFolder = filterAndSortFiles(sampleFiles, {
    folderFilter: 'contracts',
    search: '',
    sortField: 'name',
    sortDirection: 'asc',
  });
  assert.deepEqual(byFolder.map((f) => f.id), ['f1']);

  const starred = filterAndSortFiles(sampleFiles, {
    folderFilter: 'starred',
    search: '',
    sortField: 'updatedAt',
    sortDirection: 'desc',
  });
  assert.deepEqual(starred.map((f) => f.id), ['f1', 'f3']);

  const byAuthor = filterAndSortFiles(sampleFiles, {
    folderFilter: 'all',
    search: 'min-jun',
    sortField: 'name',
    sortDirection: 'asc',
  });
  assert.deepEqual(byAuthor.map((f) => f.id), ['f2']);
});

test('filterAndSortFiles sorts accurately by name, size, pageCount, and updatedAt', () => {
  const byName = filterAndSortFiles(sampleFiles, {
    folderFilter: 'all',
    search: '',
    sortField: 'name',
    sortDirection: 'asc',
  });
  assert.deepEqual(byName.map((f) => f.id), ['f2', 'f3', 'f1']);

  const byPagesDesc = filterAndSortFiles(sampleFiles, {
    folderFilter: 'all',
    search: '',
    sortField: 'pageCount',
    sortDirection: 'desc',
  });
  assert.deepEqual(byPagesDesc.map((f) => f.id), ['f2', 'f1', 'f3']);
});

test('computeWorkspaceStats and computeFolderCounts return exact aggregates', () => {
  const stats = computeWorkspaceStats(sampleFiles);
  assert.deepEqual(stats, {
    documentCount: 3,
    totalPages: 9,
    totalBytes: 18096,
    starredCount: 2,
  });

  const counts = computeFolderCounts(sampleFiles);
  assert.equal(counts.all, 3);
  assert.equal(counts.starred, 2);
  assert.equal(counts.contracts, 1);
  assert.equal(counts.reports, 1);
  assert.equal(counts.general, 1);
});
