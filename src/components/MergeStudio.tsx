import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Download,
  FileStack,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Locale,
  ManagedPdfFile,
  MergeSourceItem,
  PdfFolder,
} from '../types/pdf';
import {
  formatBytes,
  getFolderDisplayName,
  t,
} from '../i18n/translations';
import {
  ensurePdfExtension,
  mergePdfDocuments,
  parsePageRange,
} from '../lib/pdfEngine';

interface MergeStudioProps {
  locale: Locale;
  files: ManagedPdfFile[];
  folders: PdfFolder[];
  queue: MergeSourceItem[];
  onChangeQueue: (next: MergeSourceItem[]) => void;
  onMergedCreated: (
    bytes: Uint8Array,
    name: string,
    folderId: string,
    pageCount: number
  ) => Promise<ManagedPdfFile>;
  onDownloadFile: (file: ManagedPdfFile) => void;
  onNotify: (tone: 'success' | 'error' | 'info', message: string) => void;
}

export function MergeStudio({
  locale,
  files,
  folders,
  queue,
  onChangeQueue,
  onMergedCreated,
  onDownloadFile,
  onNotify,
}: MergeStudioProps) {
  const [outputName, setOutputName] = useState('Merged_Document.pdf');
  const [targetFolderId, setTargetFolderId] = useState('merged');
  const [isMerging, setIsMerging] = useState(false);
  const [lastMerged, setLastMerged] = useState<ManagedPdfFile | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const fileMap = useMemo(() => {
    const map = new Map<string, ManagedPdfFile>();
    for (const f of files) map.set(f.id, f);
    return map;
  }, [files]);

  const validQueue = useMemo(
    () => queue.filter((item) => fileMap.has(item.fileId)),
    [queue, fileMap]
  );

  const summary = useMemo(() => {
    let totalPages = 0;
    let hasRangeError = false;
    for (const item of validQueue) {
      const file = fileMap.get(item.fileId);
      if (!file) continue;
      const parsed = parsePageRange(item.pageRange, file.pageCount);
      if (!parsed.valid) {
        hasRangeError = true;
      } else {
        totalPages += parsed.indices.length;
      }
    }
    return { totalPages, hasRangeError };
  }, [validQueue, fileMap]);

  const appendFileToQueue = (fileId: string) => {
    setValidationError(null);
    onChangeQueue([
      ...validQueue,
      {
        entryId: `${fileId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        fileId,
        pageRange: '',
      },
    ]);
  };

  const moveItem = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= validQueue.length) return;
    const copy = [...validQueue];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    onChangeQueue(copy);
  };

  const removeItem = (entryId: string) => {
    setValidationError(null);
    onChangeQueue(validQueue.filter((item) => item.entryId !== entryId));
  };

  const updateRange = (entryId: string, pageRange: string) => {
    setValidationError(null);
    onChangeQueue(
      validQueue.map((item) =>
        item.entryId === entryId ? { ...item, pageRange } : item
      )
    );
  };

  const handleRunMerge = async () => {
    setValidationError(null);
    if (validQueue.length < 2) {
      const msg = t(locale, 'mergeErrorNeedTwo');
      setValidationError(msg);
      onNotify('error', msg);
      return;
    }

    const sources: Array<{ bytes: Uint8Array; pageRange: string }> = [];
    for (const item of validQueue) {
      const file = fileMap.get(item.fileId);
      if (!file) continue;
      const parsed = parsePageRange(item.pageRange, file.pageCount);
      if (!parsed.valid) {
        const msg = t(locale, 'mergeErrorRange', {
          name: file.name,
          max: file.pageCount,
        });
        setValidationError(msg);
        onNotify('error', msg);
        return;
      }
      sources.push({ bytes: file.bytes, pageRange: item.pageRange });
    }

    setIsMerging(true);
    try {
      const normalizedName = ensurePdfExtension(outputName);
      const titleBase = normalizedName.replace(/\.pdf$/i, '');
      const result = await mergePdfDocuments(sources, titleBase);
      const savedFile = await onMergedCreated(
        result.bytes,
        normalizedName,
        targetFolderId,
        result.pageCount
      );
      setLastMerged(savedFile);
      onNotify(
        'success',
        t(locale, 'mergeSuccess', {
          name: savedFile.name,
          pages: savedFile.pageCount,
        })
      );
    } catch {
      const msg = t(locale, 'mergeErrorNeedTwo');
      setValidationError(msg);
      onNotify('error', msg);
    } finally {
      setIsMerging(false);
    }
  };

  const queuedCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of validQueue) {
      counts[item.fileId] = (counts[item.fileId] ?? 0) + 1;
    }
    return counts;
  }, [validQueue]);

  return (
    <div className="max-w-[1220px] mx-auto px-4 sm:px-6 lg:px-8 py-7 space-y-6">
      <div className="space-y-1">
        <h1 className="text-[24px] sm:text-[28px] font-bold tracking-tight text-slate-900 dark:text-slate-100">
          {t(locale, 'mergeTitle')}
        </h1>
        <p className="text-[14.5px] text-slate-600 dark:text-slate-400 max-w-2xl">
          {t(locale, 'mergeLead')}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left column: Library selector */}
        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">
              {t(locale, 'mergeLibraryHeading')}
            </h2>
            <p className="text-[12.5px] text-slate-500 dark:text-slate-400 mt-0.5">
              {t(locale, 'mergeLibraryHint')}
            </p>
          </div>

          {files.length === 0 ? (
            <div className="px-5 py-10 text-center text-[13.5px] text-slate-500 dark:text-slate-400">
              {t(locale, 'noDocumentsAvailable')}
            </div>
          ) : (
            <ul className="divide-y divide-slate-200/80 dark:divide-slate-800 max-h-[540px] overflow-y-auto">
              {files.map((file) => {
                const countInQueue = queuedCounts[file.id] ?? 0;
                return (
                  <li
                    key={file.id}
                    className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/80 dark:hover:bg-slate-800/80 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-medium text-slate-900 dark:text-slate-100 truncate">
                        {file.name}
                      </p>
                      <p className="text-[12px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                        {t(locale, 'pagesUnit', { count: file.pageCount })}
                        <span className="mx-1.5" aria-hidden="true">
                          ·
                        </span>
                        {formatBytes(file.size, locale)}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => appendFileToQueue(file.id)}
                      aria-label={`${t(locale, 'mergeAddFile')} ${file.name}`}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12.5px] font-medium border transition-colors whitespace-nowrap shrink-0 ${
                        countInQueue > 0
                          ? 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                          : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:border-[#C83228] hover:text-[#C83228] dark:hover:text-red-400'
                      }`}
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {countInQueue > 0
                          ? `${t(locale, 'mergeAdded')} (${countInQueue})`
                          : t(locale, 'mergeAddFile')}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Right column: Ordered Merge Queue + Output Config */}
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <h2 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {t(locale, 'mergeQueueHeading', { count: validQueue.length })}
            </h2>
            {validQueue.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setValidationError(null);
                  onChangeQueue([]);
                }}
                className="text-[12.5px] font-medium text-slate-500 dark:text-slate-400 hover:text-[#C83228] dark:hover:text-red-400 whitespace-nowrap"
              >
                {t(locale, 'mergeClearQueue')}
              </button>
            )}
          </div>

          {validQueue.length === 0 ? (
            <div className="px-6 py-12 text-center space-y-2 border-b border-slate-200 dark:border-slate-800">
              <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 mx-auto flex items-center justify-center">
                <FileStack className="w-5 h-5" aria-hidden="true" />
              </div>
              <p className="text-[14.5px] font-medium text-slate-900 dark:text-slate-100">
                {t(locale, 'mergeQueueEmptyTitle')}
              </p>
              <p className="text-[13px] text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                {t(locale, 'mergeQueueEmptyDesc')}
              </p>
            </div>
          ) : (
            <ol
              data-testid="merge-queue-list"
              className="divide-y divide-slate-200/80 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-800"
            >
              {validQueue.map((item, idx) => {
                const file = fileMap.get(item.fileId);
                if (!file) return null;
                const rangeParsed = parsePageRange(item.pageRange, file.pageCount);
                const invalidRange = item.pageRange.trim() !== '' && !rangeParsed.valid;

                return (
                  <li key={item.entryId} className="px-5 py-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-6 h-6 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono text-[12px] font-medium flex items-center justify-center shrink-0 tabular-nums">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="text-[14px] font-medium text-slate-900 dark:text-slate-100 truncate">
                            {file.name}
                          </p>
                          <p className="text-[12px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                            {t(locale, 'pagesUnit', { count: file.pageCount })}
                            <span className="mx-1.5" aria-hidden="true">
                              ·
                            </span>
                            {formatBytes(file.size, locale)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => moveItem(idx, -1)}
                          disabled={idx === 0}
                          aria-label={`${t(locale, 'mergeMoveUp')} ${file.name}`}
                          className="p-1.5 rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30"
                        >
                          <ArrowUp className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveItem(idx, 1)}
                          disabled={idx === validQueue.length - 1}
                          aria-label={`${t(locale, 'mergeMoveDown')} ${file.name}`}
                          className="p-1.5 rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30"
                        >
                          <ArrowDown className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeItem(item.entryId)}
                          aria-label={`${t(locale, 'mergeRemoveItem')} ${file.name}`}
                          className="p-1.5 rounded text-slate-500 dark:text-slate-400 hover:text-[#C83228] dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div className="pl-9 flex flex-col sm:flex-row sm:items-center gap-2">
                      <label
                        htmlFor={`range-${item.entryId}`}
                        className="text-[12px] text-slate-500 dark:text-slate-400 whitespace-nowrap"
                      >
                        {t(locale, 'mergePageRangeLabel')}
                      </label>
                      <input
                        id={`range-${item.entryId}`}
                        type="text"
                        value={item.pageRange}
                        onChange={(e) => updateRange(item.entryId, e.target.value)}
                        placeholder={t(locale, 'mergePageRangePlaceholder')}
                        className={`flex-1 px-2.5 py-1.5 text-[12.5px] font-mono rounded border bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none ${
                          invalidRange
                            ? 'border-red-500 focus:border-red-600'
                            : 'border-slate-300 dark:border-slate-700 focus:border-[#C83228]'
                        }`}
                      />
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          {/* Output configuration & execute */}
          <div className="p-5 bg-slate-50/70 dark:bg-slate-800/50 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="merge-output-name"
                  className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {t(locale, 'mergeOutputNameLabel')}
                </label>
                <input
                  id="merge-output-name"
                  type="text"
                  value={outputName}
                  onChange={(e) => setOutputName(e.target.value)}
                  className="w-full px-3 py-2 text-[13.5px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-[#C83228] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="merge-output-folder"
                  className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {t(locale, 'mergeOutputFolderLabel')}
                </label>
                <select
                  id="merge-output-folder"
                  value={targetFolderId}
                  onChange={(e) => setTargetFolderId(e.target.value)}
                  className="w-full px-3 py-2 text-[13.5px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-[#C83228] focus:outline-none"
                >
                  {folders.map((folder) => (
                    <option key={folder.id} value={folder.id}>
                      {getFolderDisplayName(folder, locale)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {validationError && (
              <div
                role="alert"
                className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-md border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300 text-[13px]"
              >
                <span>{validationError}</span>
                <button
                  type="button"
                  onClick={() => setValidationError(null)}
                  aria-label={t(locale, 'dismissNotice')}
                  className="p-0.5 text-red-700 hover:text-red-900"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <p className="text-[13px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                {t(locale, 'mergeTotalSummary', {
                  files: validQueue.length,
                  pages: summary.totalPages,
                })}
              </p>

              <div className="flex flex-wrap items-center gap-2">
                {lastMerged && (
                  <button
                    type="button"
                    onClick={() => onDownloadFile(lastMerged)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-[13px] font-medium whitespace-nowrap"
                  >
                    <Download className="w-4 h-4" aria-hidden="true" />
                    <span>{t(locale, 'mergeDownloadLast')}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleRunMerge}
                  disabled={isMerging || summary.hasRangeError}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#C83228] hover:bg-[#A8251C] disabled:opacity-50 text-white text-[13.5px] font-medium transition-colors whitespace-nowrap"
                >
                  <FileStack className="w-4 h-4" aria-hidden="true" />
                  <span>
                    {isMerging
                      ? t(locale, 'mergeRunning')
                      : t(locale, 'mergeRunAction')}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
