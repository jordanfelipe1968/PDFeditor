import { useState, type DragEvent, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  Copy,
  Download,
  FilePlus2,
  FileStack,
  FileText,
  FolderInput,
  LayoutGrid,
  Link2,
  List,
  PenTool,
  Pencil,
  Scissors,
  Search,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  FileLayoutMode,
  Locale,
  ManagedPdfFile,
  PdfFolder,
  SortDirection,
  SortField,
} from '../types/pdf';
import {
  formatBytes,
  formatDate,
  getFolderDisplayName,
  t,
} from '../i18n/translations';
import {
  computeWorkspaceStats,
  filterAndSortFiles,
} from '../lib/fileManager';
import { PdfThumbnail } from './PdfThumbnail';

interface FileDashboardProps {
  locale: Locale;
  files: ManagedPdfFile[];
  folders: PdfFolder[];
  activeFolder: string;
  onSelectFolder: (folderId: string) => void;
  onImportFiles: (fileList: FileList | File[]) => void;
  onImportFromUrl: (url: string) => Promise<void>;
  onCreateBlankPdf: () => void;
  onTriggerImport: () => void;
  onOpenViewer: (fileId: string) => void;
  onOpenEditor: (fileId: string) => void;
  onOpenOrganizer: (fileId: string) => void;
  onRenameFile: (fileId: string, newName: string) => void;
  onDuplicateFile: (fileId: string) => void;
  onDeleteFiles: (fileIds: string[]) => void;
  onMoveFiles: (fileIds: string[], targetFolderId: string) => void;
  onToggleStar: (fileId: string) => void;
  onDownloadFiles: (fileIds: string[]) => void;
  onSendToMerge: (fileIds: string[]) => void;
}

export function FileDashboard({
  locale,
  files,
  folders,
  activeFolder,
  onSelectFolder,
  onImportFiles,
  onImportFromUrl,
  onCreateBlankPdf,
  onTriggerImport,
  onOpenViewer,
  onOpenEditor,
  onOpenOrganizer,
  onRenameFile,
  onDuplicateFile,
  onDeleteFiles,
  onMoveFiles,
  onToggleStar,
  onDownloadFiles,
  onSendToMerge,
}: FileDashboardProps) {
  const [search, setSearch] = useState('');
  const [sortField, setSortField] = useState<SortField>('updatedAt');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [layoutMode, setLayoutMode] = useState<FileLayoutMode>('table');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteIds, setConfirmDeleteIds] = useState<string[] | null>(null);
  const [moveTargetFolder, setMoveTargetFolder] = useState<string>('');
  const [urlBarOpen, setUrlBarOpen] = useState(false);
  const [urlDraft, setUrlDraft] = useState('');
  const [fetchingUrl, setFetchingUrl] = useState(false);

  const stats = computeWorkspaceStats(files);
  const visibleFiles = filterAndSortFiles(files, {
    folderFilter: activeFolder,
    search,
    sortField,
    sortDirection,
  });

  // Keep selectedIds pruned to currently existing files
  const validSelectedIds = selectedIds.filter((id) =>
    files.some((file) => file.id === id)
  );
  const allVisibleSelected =
    visibleFiles.length > 0 &&
    visibleFiles.every((f) => validSelectedIds.includes(f.id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(visibleFiles.map((f) => f.id));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleDragOver = (e: DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onImportFiles(e.dataTransfer.files);
    }
  };

  const startRename = (file: ManagedPdfFile) => {
    setRenamingId(file.id);
    setRenameDraft(file.name);
  };

  const commitRename = () => {
    if (renamingId && renameDraft.trim()) {
      onRenameFile(renamingId, renameDraft.trim());
    }
    setRenamingId(null);
    setRenameDraft('');
  };

  const getFolderLabelById = (folderId: string) => {
    const folder = folders.find((f) => f.id === folderId);
    return folder ? getFolderDisplayName(folder, locale) : t(locale, 'folderGeneral');
  };

  const handleBulkMove = (targetId: string) => {
    if (!targetId || validSelectedIds.length === 0) return;
    onMoveFiles(validSelectedIds, targetId);
    setMoveTargetFolder('');
    setSelectedIds([]);
  };

  const confirmDeleteAction = () => {
    if (!confirmDeleteIds) return;
    onDeleteFiles(confirmDeleteIds);
    setSelectedIds((prev) => prev.filter((id) => !confirmDeleteIds.includes(id)));
    setConfirmDeleteIds(null);
  };

  const singleDeleteFile =
    confirmDeleteIds && confirmDeleteIds.length === 1
      ? files.find((f) => f.id === confirmDeleteIds[0])
      : null;

  return (
    <div className="max-w-[1220px] mx-auto px-4 sm:px-6 lg:px-8 py-7 space-y-6">
      {/* Page heading & quick action */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-[24px] sm:text-[28px] font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {t(locale, 'dashboardTitle')}
          </h1>
          <p className="text-[14.5px] text-slate-600 dark:text-slate-400 max-w-2xl">
            {t(locale, 'dashboardLead')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
          <button
            type="button"
            data-testid="toggle-import-url-btn"
            onClick={() => setUrlBarOpen((prev) => !prev)}
            className={`inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-md border text-[13.5px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              urlBarOpen
                ? 'border-[#C83228] bg-[#FDF2F2] dark:bg-red-950/35 text-[#C83228] dark:text-red-400'
                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200'
            }`}
          >
            <Link2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{t(locale, 'importUrlBtn')}</span>
          </button>

          <button
            type="button"
            onClick={onCreateBlankPdf}
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-[13.5px] font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <FilePlus2 className="w-4 h-4 text-slate-600 dark:text-slate-400 shrink-0" aria-hidden="true" />
            <span>{t(locale, 'createBlankPdf')}</span>
          </button>
        </div>
      </div>

      {/* Inline Import PDF from URL bar */}
      {urlBarOpen && (
        <form
          onSubmit={async (e: FormEvent) => {
            e.preventDefault();
            const trimmed = urlDraft.trim();
            if (!trimmed || fetchingUrl) return;
            setFetchingUrl(true);
            try {
              await onImportFromUrl(trimmed);
              setUrlDraft('');
              setUrlBarOpen(false);
            } finally {
              setFetchingUrl(false);
            }
          }}
          data-testid="import-url-form"
          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
        >
          <div className="relative flex-1 min-w-0">
            <Link2
              className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="url"
              required
              value={urlDraft}
              onChange={(e) => setUrlDraft(e.target.value)}
              placeholder={t(locale, 'importUrlPlaceholder')}
              aria-label={t(locale, 'importUrlPlaceholder')}
              className="w-full pl-9 pr-3 py-2 text-[13.5px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#C83228] focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="submit"
              disabled={fetchingUrl || !urlDraft.trim()}
              className="px-3.5 py-2 rounded-md bg-[#C83228] hover:bg-[#A8251C] disabled:opacity-45 text-white text-[13px] font-medium whitespace-nowrap"
            >
              {t(locale, 'importUrlSubmit')}
            </button>
            <button
              type="button"
              onClick={() => setUrlBarOpen(false)}
              aria-label={t(locale, 'cancel')}
              className="p-2 rounded-md border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </form>
      )}

      {/* 4-column flat summary metric strip (single hairline container, no card sandwiches) */}
      <section
        aria-label={t(locale, 'dashboardTitle')}
        className="grid grid-cols-2 lg:grid-cols-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800"
      >
        <div className="p-4 sm:px-5">
          <p className="text-[12.5px] text-slate-500 dark:text-slate-400">{t(locale, 'statDocuments')}</p>
          <p
            data-testid="stat-documents"
            className="mt-1 text-[24px] font-display font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums"
          >
            {stats.documentCount}
          </p>
        </div>
        <div className="p-4 sm:px-5">
          <p className="text-[12.5px] text-slate-500 dark:text-slate-400">{t(locale, 'statPages')}</p>
          <p
            data-testid="stat-pages"
            className="mt-1 text-[24px] font-display font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums"
          >
            {stats.totalPages}
          </p>
        </div>
        <div className="p-4 sm:px-5">
          <p className="text-[12.5px] text-slate-500 dark:text-slate-400">{t(locale, 'statStorage')}</p>
          <p
            data-testid="stat-storage"
            className="mt-1 text-[24px] font-display font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums"
          >
            {formatBytes(stats.totalBytes, locale)}
          </p>
        </div>
        <div className="p-4 sm:px-5">
          <p className="text-[12.5px] text-slate-500 dark:text-slate-400">{t(locale, 'statFolders')}</p>
          <p
            data-testid="stat-folders"
            className="mt-1 text-[24px] font-display font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums"
          >
            {folders.length}
          </p>
        </div>
      </section>

      {/* Dropzone bar */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`rounded-lg border border-dashed transition-colors px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          isDragging
            ? 'border-[#C83228] bg-[#FDF2F2] dark:bg-red-950/35'
            : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-slate-400'
        }`}
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-9 h-9 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 flex items-center justify-center shrink-0">
            <Upload className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-[14px] font-medium text-slate-900 dark:text-slate-100">
              {t(locale, 'dropzoneTitle')}
            </p>
            <p className="text-[12.5px] text-slate-500 dark:text-slate-400">{t(locale, 'dropzoneHint')}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onTriggerImport}
          className="px-3.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          {t(locale, 'importPdf')}
        </button>
      </div>

      {/* Delete confirmation banner when active */}
      {confirmDeleteIds && confirmDeleteIds.length > 0 && (
        <div
          role="alertdialog"
          aria-modal="false"
          className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/40 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <p className="text-[13.5px] font-medium text-red-900 dark:text-red-200">
            {singleDeleteFile
              ? t(locale, 'confirmDeleteSingle', { name: singleDeleteFile.name })
              : t(locale, 'confirmDeleteMultiple', { count: confirmDeleteIds.length })}
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmDeleteIds(null)}
              className="px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-[13px] font-medium whitespace-nowrap"
            >
              {t(locale, 'cancel')}
            </button>
            <button
              type="button"
              onClick={confirmDeleteAction}
              className="px-3 py-1.5 rounded-md bg-[#C83228] hover:bg-[#A8251C] text-white text-[13px] font-medium whitespace-nowrap"
            >
              {t(locale, 'confirmDeleteAction')}
            </button>
          </div>
        </div>
      )}

      {/* Control toolbar: Search, Sort, View Switcher */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search
            className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t(locale, 'searchPlaceholder')}
            aria-label={t(locale, 'searchPlaceholder')}
            className="w-full pl-9 pr-3 py-2 text-[14px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#C83228] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="sort-field-select">
            {t(locale, 'sortUpdated')}
          </label>
          <select
            id="sort-field-select"
            value={sortField}
            onChange={(e) => setSortField(e.target.value as SortField)}
            className="pl-3 pr-7 py-2 text-[13.5px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 focus:border-[#C83228] focus:outline-none"
          >
            <option value="updatedAt">{t(locale, 'sortUpdated')}</option>
            <option value="name">{t(locale, 'sortName')}</option>
            <option value="size">{t(locale, 'sortSize')}</option>
            <option value="pageCount">{t(locale, 'sortPages')}</option>
          </select>

          <button
            type="button"
            onClick={() =>
              setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))
            }
            aria-label={
              sortDirection === 'asc' ? t(locale, 'sortAsc') : t(locale, 'sortDesc')
            }
            title={
              sortDirection === 'asc' ? t(locale, 'sortAsc') : t(locale, 'sortDesc')
            }
            className="p-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          >
            {sortDirection === 'asc' ? (
              <ArrowUp className="w-4 h-4" aria-hidden="true" />
            ) : (
              <ArrowDown className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          <div
            role="group"
            aria-label="Layout"
            className="inline-flex items-center p-0.5 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800"
          >
            <button
              type="button"
              onClick={() => setLayoutMode('table')}
              aria-pressed={layoutMode === 'table'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-[13px] font-medium transition-colors whitespace-nowrap ${
                layoutMode === 'table'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <List className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t(locale, 'viewTable')}</span>
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('grid')}
              aria-pressed={layoutMode === 'grid'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-[13px] font-medium transition-colors whitespace-nowrap ${
                layoutMode === 'grid'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t(locale, 'viewGrid')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Contextual Bulk Action Bar */}
      {validSelectedIds.length > 0 && (
        <div
          data-testid="bulk-action-bar"
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3">
            <span className="text-[13.5px] font-medium tabular-nums">
              {t(locale, 'selectedCount', { count: validSelectedIds.length })}
            </span>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-[12.5px] text-slate-300 dark:text-slate-600 hover:text-white underline underline-offset-2 whitespace-nowrap"
            >
              {t(locale, 'clearSelection')}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onSendToMerge(validSelectedIds)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#C83228] hover:bg-[#A8251C] text-white text-[13px] font-medium whitespace-nowrap"
            >
              <FileStack className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t(locale, 'mergeSelected')}</span>
            </button>

            <div className="inline-flex items-center gap-1.5">
              <FolderInput className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 shrink-0" aria-hidden="true" />
              <select
                aria-label={t(locale, 'moveToFolder')}
                value={moveTargetFolder}
                onChange={(e) => handleBulkMove(e.target.value)}
                className="px-2.5 py-1.5 rounded-md bg-slate-800 border border-slate-700 text-[13px] text-white focus:outline-none"
              >
                <option value="">{t(locale, 'moveToFolder')}</option>
                {folders.map((folder) => (
                  <option key={folder.id} value={folder.id}>
                    {getFolderDisplayName(folder, locale)}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => onDownloadFiles(validSelectedIds)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 text-[13px] font-medium whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t(locale, 'downloadSelected')}</span>
            </button>

            <button
              type="button"
              onClick={() => setConfirmDeleteIds(validSelectedIds)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-800 hover:bg-red-700 text-slate-100 text-[13px] font-medium whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t(locale, 'deleteSelected')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Empty States */}
      {visibleFiles.length === 0 ? (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-14 text-center space-y-3">
          <div className="w-11 h-11 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 mx-auto flex items-center justify-center">
            <FileText className="w-5 h-5" aria-hidden="true" />
          </div>
          <h2 className="text-[17px] font-semibold text-slate-900 dark:text-slate-100">
            {search.trim() ? t(locale, 'emptySearchTitle') : t(locale, 'emptyFolderTitle')}
          </h2>
          <p className="text-[14px] text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {search.trim() ? t(locale, 'emptySearchDesc') : t(locale, 'emptyFolderDesc')}
          </p>
          <div className="pt-2">
            {search.trim() ? (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  onSelectFolder('all');
                }}
                className="px-4 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-[13.5px] font-medium"
              >
                {t(locale, 'resetFilters')}
              </button>
            ) : (
              <button
                type="button"
                onClick={onTriggerImport}
                className="px-4 py-2 rounded-md bg-[#C83228] hover:bg-[#A8251C] text-white text-[13.5px] font-medium"
              >
                {t(locale, 'importPdf')}
              </button>
            )}
          </div>
        </div>
      ) : layoutMode === 'table' ? (
        /* High-density Data Table */
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/60 text-[12px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 pl-4 pr-2 w-10">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAll}
                      aria-label={t(locale, 'colSelectAll')}
                      className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 accent-[#C83228] cursor-pointer"
                    />
                  </th>
                  <th className="py-3 px-3">{t(locale, 'colName')}</th>
                  <th className="py-3 px-3 hidden md:table-cell">{t(locale, 'colFolder')}</th>
                  <th className="py-3 px-3 text-right">{t(locale, 'colPages')}</th>
                  <th className="py-3 px-3 text-right hidden sm:table-cell">
                    {t(locale, 'colSize')}
                  </th>
                  <th className="py-3 px-3 text-right hidden lg:table-cell">
                    {t(locale, 'colUpdated')}
                  </th>
                  <th className="py-3 pl-3 pr-4 text-right">{t(locale, 'colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800 text-[13.5px]">
                {visibleFiles.map((file) => {
                  const isSelected = validSelectedIds.includes(file.id);
                  const isRenaming = renamingId === file.id;

                  return (
                    <tr
                      key={file.id}
                      data-testid="file-row"
                      className={`transition-colors ${
                        isSelected ? 'bg-[#FDF2F2]/70' : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/80'
                      }`}
                    >
                      <td className="py-3 pl-4 pr-2 align-middle">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectOne(file.id)}
                          aria-label={`Select ${file.name}`}
                          className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 accent-[#C83228] cursor-pointer"
                        />
                      </td>

                      <td className="py-3 px-3 align-middle min-w-[220px]">
                        <div className="flex items-center gap-3 min-w-0">
                          <button
                            type="button"
                            onClick={() => onToggleStar(file.id)}
                            aria-label={
                              file.starred
                                ? `${t(locale, 'actionUnstar')} ${file.name}`
                                : `${t(locale, 'actionStar')} ${file.name}`
                            }
                            className="p-1 -ml-1 rounded text-slate-400 dark:text-slate-500 hover:text-amber-600 shrink-0"
                          >
                            <Star
                              className={`w-4 h-4 ${
                                file.starred ? 'fill-amber-500 text-amber-500' : ''
                              }`}
                              aria-hidden="true"
                            />
                          </button>

                          {isRenaming ? (
                            <div className="flex items-center gap-1.5 flex-1 min-w-0">
                              <input
                                type="text"
                                value={renameDraft}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') commitRename();
                                  if (e.key === 'Escape') setRenamingId(null);
                                }}
                                aria-label={t(locale, 'actionRename')}
                                autoFocus
                                className="flex-1 min-w-0 px-2 py-1 text-[13.5px] rounded border border-[#C83228] bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={commitRename}
                                aria-label={t(locale, 'renameSave')}
                                className="p-1.5 rounded bg-[#C83228] text-white hover:bg-[#A8251C]"
                              >
                                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setRenamingId(null)}
                                aria-label={t(locale, 'cancel')}
                                className="p-1.5 rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <X className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          ) : (
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => onOpenViewer(file.id)}
                                className="font-medium text-slate-900 dark:text-slate-100 hover:text-[#C83228] dark:hover:text-red-400 text-left truncate block max-w-[300px] sm:max-w-[360px]"
                              >
                                {file.name}
                              </button>
                              {file.metadata.author && (
                                <p className="text-[12px] text-slate-500 dark:text-slate-400 truncate max-w-[300px]">
                                  {file.metadata.author}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3 align-middle text-slate-600 dark:text-slate-400 hidden md:table-cell whitespace-nowrap">
                        {getFolderLabelById(file.folderId)}
                      </td>

                      <td className="py-3 px-3 align-middle text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {file.pageCount}
                      </td>

                      <td className="py-3 px-3 align-middle text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 hidden sm:table-cell whitespace-nowrap">
                        {formatBytes(file.size, locale)}
                      </td>

                      <td className="py-3 px-3 align-middle text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 hidden lg:table-cell whitespace-nowrap">
                        {formatDate(file.updatedAt, locale)}
                      </td>

                      <td className="py-3 pl-3 pr-4 align-middle text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-0.5">
                          <button
                            type="button"
                            onClick={() => onOpenViewer(file.id)}
                            aria-label={`${t(locale, 'actionPreview')} ${file.name}`}
                            title={t(locale, 'actionPreview')}
                            className="p-1.5 rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <BookOpen className="w-4 h-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenEditor(file.id)}
                            aria-label={`${t(locale, 'actionEditPdf')} ${file.name}`}
                            title={t(locale, 'actionEditPdf')}
                            className="p-1.5 rounded text-slate-500 dark:text-slate-400 hover:text-[#C83228] dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50"
                          >
                            <PenTool className="w-4 h-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenOrganizer(file.id)}
                            aria-label={`${t(locale, 'actionOrganize')} ${file.name}`}
                            title={t(locale, 'actionOrganize')}
                            className="p-1.5 rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Scissors className="w-4 h-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => startRename(file)}
                            aria-label={`${t(locale, 'actionRename')} ${file.name}`}
                            title={t(locale, 'actionRename')}
                            className="p-1.5 rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Pencil className="w-4 h-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDuplicateFile(file.id)}
                            aria-label={`${t(locale, 'actionDuplicate')} ${file.name}`}
                            title={t(locale, 'actionDuplicate')}
                            className="p-1.5 rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Copy className="w-4 h-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDownloadFiles([file.id])}
                            aria-label={`${t(locale, 'actionDownload')} ${file.name}`}
                            title={t(locale, 'actionDownload')}
                            className="p-1.5 rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Download className="w-4 h-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteIds([file.id])}
                            aria-label={`${t(locale, 'actionDelete')} ${file.name}`}
                            title={t(locale, 'actionDelete')}
                            className="p-1.5 rounded text-slate-500 dark:text-slate-400 hover:text-[#C83228] dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Visual Thumbnail Grid View */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {visibleFiles.map((file) => {
            const isSelected = validSelectedIds.includes(file.id);
            return (
              <article
                key={file.id}
                data-testid="file-card"
                className={`bg-white dark:bg-slate-900 border rounded-lg overflow-hidden flex flex-col transition-colors ${
                  isSelected ? 'border-[#C83228]' : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                }`}
              >
                <div className="relative bg-slate-100/80 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 p-4 flex items-center justify-center">
                  <div className="absolute top-3 left-3 z-10">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelectOne(file.id)}
                      aria-label={`Select ${file.name}`}
                      className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 accent-[#C83228] cursor-pointer"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleStar(file.id)}
                    aria-label={
                      file.starred
                        ? `${t(locale, 'actionUnstar')} ${file.name}`
                        : `${t(locale, 'actionStar')} ${file.name}`
                    }
                    className="absolute top-2.5 right-2.5 z-10 p-1.5 rounded bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500 hover:text-amber-600"
                  >
                    <Star
                      className={`w-3.5 h-3.5 ${
                        file.starred ? 'fill-amber-500 text-amber-500' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenViewer(file.id)}
                    aria-label={`${t(locale, 'actionPreview')} ${file.name}`}
                    className="w-[136px] h-[192px] border border-slate-200 dark:border-slate-800 shadow-xs bg-white dark:bg-slate-900 overflow-hidden"
                  >
                    <PdfThumbnail
                      fileId={file.id}
                      updatedAt={file.updatedAt}
                      bytes={file.bytes}
                      pageNumber={1}
                      targetWidth={200}
                      alt={file.name}
                      className="w-full h-full"
                    />
                  </button>
                </div>

                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <button
                      type="button"
                      onClick={() => onOpenViewer(file.id)}
                      className="font-medium text-[14px] text-slate-900 dark:text-slate-100 hover:text-[#C83228] dark:hover:text-red-400 text-left truncate block w-full"
                    >
                      {file.name}
                    </button>
                    <p className="text-[12px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                      <span>{getFolderLabelById(file.folderId)}</span>
                      <span className="mx-1.5" aria-hidden="true">
                        ·
                      </span>
                      <span>{t(locale, 'pagesUnit', { count: file.pageCount })}</span>
                      <span className="mx-1.5" aria-hidden="true">
                        ·
                      </span>
                      <span>{formatBytes(file.size, locale)}</span>
                    </p>
                  </div>

                  <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => onOpenEditor(file.id)}
                        className="text-[12.5px] font-medium text-[#C83228] dark:text-red-400 hover:text-[#A8251C] whitespace-nowrap"
                      >
                        {t(locale, 'actionEditPdf')}
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenOrganizer(file.id)}
                        className="text-[12.5px] font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                      >
                        {t(locale, 'actionOrganize')}
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onDownloadFiles([file.id])}
                        aria-label={`${t(locale, 'actionDownload')} ${file.name}`}
                        className="p-1.5 rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteIds([file.id])}
                        aria-label={`${t(locale, 'actionDelete')} ${file.name}`}
                        className="p-1.5 rounded text-slate-500 dark:text-slate-400 hover:text-[#C83228] dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
