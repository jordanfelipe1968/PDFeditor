import type { ManagedPdfFile, SortDirection, SortField } from '../types/pdf';

export interface FileQueryOptions {
  folderFilter: string; // 'all' | 'starred' | folderId
  search: string;
  sortField: SortField;
  sortDirection: SortDirection;
}

export interface WorkspaceStats {
  documentCount: number;
  totalPages: number;
  totalBytes: number;
  starredCount: number;
}

export function filterAndSortFiles(
  files: ReadonlyArray<ManagedPdfFile>,
  options: FileQueryOptions
): ManagedPdfFile[] {
  const query = options.search.trim().toLowerCase();

  const filtered = files.filter((file) => {
    if (options.folderFilter === 'starred') {
      if (!file.starred) return false;
    } else if (options.folderFilter !== 'all') {
      if (file.folderId !== options.folderFilter) return false;
    }

    if (!query) return true;
    const haystack = [
      file.name,
      file.metadata.title,
      file.metadata.author,
      file.metadata.subject,
      file.metadata.keywords,
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });

  const multiplier = options.sortDirection === 'asc' ? 1 : -1;
  return [...filtered].sort((a, b) => {
    switch (options.sortField) {
      case 'name':
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) * multiplier;
      case 'size':
        return (a.size - b.size) * multiplier;
      case 'pageCount':
        return (a.pageCount - b.pageCount) * multiplier;
      case 'updatedAt':
      default:
        return (a.updatedAt - b.updatedAt) * multiplier;
    }
  });
}

export function computeWorkspaceStats(files: ReadonlyArray<ManagedPdfFile>): WorkspaceStats {
  let totalPages = 0;
  let totalBytes = 0;
  let starredCount = 0;

  for (const file of files) {
    totalPages += file.pageCount;
    totalBytes += file.size;
    if (file.starred) starredCount += 1;
  }

  return {
    documentCount: files.length,
    totalPages,
    totalBytes,
    starredCount,
  };
}

export function computeFolderCounts(
  files: ReadonlyArray<ManagedPdfFile>
): Record<string, number> {
  const counts: Record<string, number> = {
    all: files.length,
    starred: 0,
  };

  for (const file of files) {
    if (file.starred) {
      counts.starred += 1;
    }
    counts[file.folderId] = (counts[file.folderId] ?? 0) + 1;
  }
  return counts;
}
