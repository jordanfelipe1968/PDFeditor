import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  Download,
  FileText,
  Moon,
  PenTool,
  Plus,
  Rows3,
  Scissors,
  Search,
  Square,
  Stamp,
  Sun,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  Locale,
  ManagedPdfFile,
  PdfFolder,
  ReaderLayoutMode,
} from '../types/pdf';
import {
  formatBytes,
  formatDate,
  getFolderDisplayName,
  t,
} from '../i18n/translations';
import { renderPdfPageToCanvas } from '../lib/pdfRenderer';
import { extractPdfTextPages } from '../lib/pdfTextExtractor';
import { PdfThumbnail } from './PdfThumbnail';

interface PdfViewerProps {
  locale: Locale;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  files: ManagedPdfFile[];
  folders: PdfFolder[];
  activeFileId: string | null;
  onSelectFile: (fileId: string) => void;
  onOpenEditor: (fileId: string) => void;
  onOpenOrganizer: (fileId: string) => void;
  onOpenStamp: (fileId: string) => void;
  onDownloadFile: (file: ManagedPdfFile) => void;
}

interface TabState {
  page: number;
  zoom: number;
}

export function PdfViewer({
  locale,
  darkMode,
  onToggleDarkMode,
  files,
  folders,
  activeFileId,
  onSelectFile,
  onOpenEditor,
  onOpenOrganizer,
  onOpenStamp,
  onDownloadFile,
}: PdfViewerProps) {
  const activeFile = useMemo(
    () => files.find((f) => f.id === activeFileId) ?? files[0] ?? null,
    [files, activeFileId]
  );

  // Folio-inspired multi-tab workspace with independent per-tab page & zoom state
  const [openTabIds, setOpenTabIds] = useState<string[]>(() =>
    activeFile ? [activeFile.id] : []
  );
  const [tabStates, setTabStates] = useState<Record<string, TabState>>({});
  const [layoutMode, setLayoutMode] = useState<ReaderLayoutMode>('single');
  const nightMode = darkMode;

  // PDFCraft-inspired search-as-you-type inside document
  const [searchQuery, setSearchQuery] = useState('');
  const [extractedPages, setExtractedPages] = useState<string[]>([]);

  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const secondCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Sync open tabs when external file selection or deletions happen
  useEffect(() => {
    const validIds = new Set(files.map((f) => f.id));
    setOpenTabIds((prev) => {
      const pruned = prev.filter((id) => validIds.has(id));
      if (activeFile && !pruned.includes(activeFile.id)) {
        return [...pruned, activeFile.id];
      }
      if (pruned.length === 0 && activeFile) {
        return [activeFile.id];
      }
      return pruned;
    });
  }, [activeFile?.id, files]);

  const currentTabState: TabState = activeFile
    ? tabStates[activeFile.id] ?? { page: 1, zoom: 1.0 }
    : { page: 1, zoom: 1.0 };

  const pageNumber = Math.min(
    Math.max(1, currentTabState.page),
    activeFile?.pageCount ?? 1
  );
  const zoom = currentTabState.zoom;

  const updateCurrentTab = (patch: Partial<TabState>) => {
    if (!activeFile) return;
    setTabStates((prev) => ({
      ...prev,
      [activeFile.id]: {
        page: prev[activeFile.id]?.page ?? 1,
        zoom: prev[activeFile.id]?.zoom ?? 1.0,
        ...patch,
      },
    }));
  };

  // Extract document text layer for instant search-as-you-type
  useEffect(() => {
    if (!activeFile) {
      setExtractedPages([]);
      return;
    }
    let active = true;
    extractPdfTextPages(activeFile.bytes)
      .then((pages) => {
        if (active) setExtractedPages(pages.map((p) => p.text));
      })
      .catch(() => {
        if (active) setExtractedPages([]);
      });
    return () => {
      active = false;
    };
  }, [activeFile?.id, activeFile?.updatedAt]);

  // Render active canvas (Single or Two-Page Spread)
  useEffect(() => {
    if (!activeFile || layoutMode === 'continuous') return;
    if (!canvasRef.current) return;
    let active = true;
    setRendering(true);
    setError(false);

    const effectiveZoom = layoutMode === 'double' ? Math.min(zoom, 0.85) : zoom;
    const renderTasks: Promise<unknown>[] = [
      renderPdfPageToCanvas(
        activeFile.bytes,
        pageNumber,
        canvasRef.current,
        effectiveZoom
      ),
    ];

    if (
      layoutMode === 'double' &&
      pageNumber + 1 <= activeFile.pageCount &&
      secondCanvasRef.current
    ) {
      renderTasks.push(
        renderPdfPageToCanvas(
          activeFile.bytes,
          pageNumber + 1,
          secondCanvasRef.current,
          effectiveZoom
        )
      );
    }

    Promise.all(renderTasks)
      .then(() => {
        if (active) setRendering(false);
      })
      .catch(() => {
        if (active) {
          setRendering(false);
          setError(true);
        }
      });

    return () => {
      active = false;
    };
  }, [activeFile, pageNumber, zoom, layoutMode]);

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: Array<{ pageNumber: number; snippet: string; count: number }> = [];
    extractedPages.forEach((pageText, idx) => {
      const lower = pageText.toLowerCase();
      let pos = lower.indexOf(q);
      if (pos === -1) return;
      let count = 0;
      const firstPos = pos;
      while (pos !== -1) {
        count += 1;
        pos = lower.indexOf(q, pos + q.length);
      }
      const start = Math.max(0, firstPos - 26);
      const end = Math.min(pageText.length, firstPos + q.length + 46);
      const snippet = pageText.slice(start, end).replace(/\s+/g, ' ').trim();
      results.push({
        pageNumber: idx + 1,
        snippet: `${start > 0 ? '…' : ''}${snippet}${end < pageText.length ? '…' : ''}`,
        count,
      });
    });
    return results;
  }, [extractedPages, searchQuery]);

  const totalMatchCount = useMemo(
    () => searchMatches.reduce((acc, m) => acc + m.count, 0),
    [searchMatches]
  );

  if (!activeFile) {
    return (
      <div className="max-w-[1220px] mx-auto px-4 sm:px-6 lg:px-8 py-14 text-center">
        <p className="text-[15px] text-slate-600 dark:text-slate-400">
          {t(locale, 'noDocumentsAvailable')}
        </p>
      </div>
    );
  }

  const folderObj = folders.find((f) => f.id === activeFile.folderId);
  const folderName = folderObj
    ? getFolderDisplayName(folderObj, locale)
    : t(locale, 'folderGeneral');

  const closedFiles = files.filter((f) => !openTabIds.includes(f.id));

  const handleCloseTab = (tabId: string) => {
    if (openTabIds.length <= 1) return;
    const nextTabs = openTabIds.filter((id) => id !== tabId);
    setOpenTabIds(nextTabs);
    if (activeFile.id === tabId && nextTabs[0]) {
      onSelectFile(nextTabs[0]);
    }
  };

  const handleOpenNewTab = (fileId: string) => {
    if (!fileId) return;
    setOpenTabIds((prev) => (prev.includes(fileId) ? prev : [...prev, fileId]));
    onSelectFile(fileId);
  };

  const stepAmount = layoutMode === 'double' ? 2 : 1;

  return (
    <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-4">
      {/* Folio-inspired Multi-Tab Document Bar */}
      <div
        data-testid="viewer-tab-bar"
        className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-slate-200 dark:border-slate-800"
      >
        {openTabIds.map((tabId) => {
          const tabFile = files.find((f) => f.id === tabId);
          if (!tabFile) return null;
          const isActive = tabFile.id === activeFile.id;
          return (
            <div
              key={tabId}
              className={`group inline-flex items-center gap-2 pl-3 pr-2 py-1.5 rounded-t-md border text-[13px] transition-colors shrink-0 max-w-[230px] ${
                isActive
                  ? 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 border-b-white dark:border-b-slate-900 text-slate-900 dark:text-slate-100 font-medium -mb-px'
                  : 'bg-slate-100/80 dark:bg-slate-800/70 border-transparent text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectFile(tabFile.id)}
                className="flex items-center gap-1.5 min-w-0 text-left"
              >
                <FileText
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isActive ? 'text-[#C83228] dark:text-red-400' : 'text-slate-400 dark:text-slate-500'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">{tabFile.name}</span>
              </button>
              {openTabIds.length > 1 && (
                <button
                  type="button"
                  onClick={() => handleCloseTab(tabFile.id)}
                  aria-label={`${t(locale, 'viewerCloseTab')} ${tabFile.name}`}
                  className="p-0.5 rounded text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-700 shrink-0"
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })}

        {closedFiles.length > 0 && (
          <div className="inline-flex items-center gap-1 pl-1 shrink-0">
            <Plus className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            <select
              aria-label={t(locale, 'viewerAddTab')}
              value=""
              onChange={(e) => handleOpenNewTab(e.target.value)}
              className="py-1 px-2 text-[12.5px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600 focus:outline-none max-w-[160px]"
            >
              <option value="">{t(locale, 'viewerAddTab')}...</option>
              {closedFiles.map((file) => (
                <option key={file.id} value={file.id}>
                  {file.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Top reader toolbar: View Modes, Page Navigation, Zoom, Night Mode & Download */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        {/* View Mode Switcher (KillerPDF: Single / Two-Page / Continuous) */}
        <div
          role="group"
          aria-label="Layout"
          className="inline-flex items-center p-0.5 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800"
        >
          <button
            type="button"
            onClick={() => setLayoutMode('single')}
            aria-pressed={layoutMode === 'single'}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[12.5px] font-medium whitespace-nowrap transition-colors ${
              layoutMode === 'single'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Square className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t(locale, 'viewerModeSingle')}</span>
          </button>
          <button
            type="button"
            onClick={() => setLayoutMode('double')}
            aria-pressed={layoutMode === 'double'}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[12.5px] font-medium whitespace-nowrap transition-colors ${
              layoutMode === 'double'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t(locale, 'viewerModeDouble')}</span>
          </button>
          <button
            type="button"
            onClick={() => setLayoutMode('continuous')}
            aria-pressed={layoutMode === 'continuous'}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[12.5px] font-medium whitespace-nowrap transition-colors ${
              layoutMode === 'continuous'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Rows3 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t(locale, 'viewerModeContinuous')}</span>
          </button>
        </div>

        {/* Page navigation */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              updateCurrentTab({ page: Math.max(1, pageNumber - stepAmount) })
            }
            disabled={pageNumber <= 1 || layoutMode === 'continuous'}
            aria-label={t(locale, 'viewerPrevPage')}
            className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 disabled:opacity-35"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          </button>
          <span
            data-testid="viewer-page-indicator"
            className="text-[13px] font-mono tabular-nums text-slate-700 dark:text-slate-200 min-w-[110px] text-center"
          >
            {t(locale, 'viewerPageOf', {
              current: pageNumber,
              total: activeFile.pageCount,
            })}
          </span>
          <button
            type="button"
            onClick={() =>
              updateCurrentTab({
                page: Math.min(activeFile.pageCount, pageNumber + stepAmount),
              })
            }
            disabled={
              pageNumber + (layoutMode === 'double' ? 1 : 0) >=
                activeFile.pageCount || layoutMode === 'continuous'
            }
            aria-label={t(locale, 'viewerNextPage')}
            className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 disabled:opacity-35"
          >
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Zoom, Night Mode & Download */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              updateCurrentTab({
                zoom: Math.max(0.6, Number((zoom - 0.15).toFixed(2))),
              })
            }
            aria-label={t(locale, 'viewerZoomOut')}
            className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
          >
            <ZoomOut className="w-4 h-4" aria-hidden="true" />
          </button>
          <span className="text-[12.5px] font-mono tabular-nums text-slate-700 dark:text-slate-200 w-11 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() =>
              updateCurrentTab({
                zoom: Math.min(1.9, Number((zoom + 0.15).toFixed(2))),
              })
            }
            aria-label={t(locale, 'viewerZoomIn')}
            className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
          >
            <ZoomIn className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            data-testid="viewer-night-toggle"
            onClick={onToggleDarkMode}
            aria-pressed={nightMode}
            title={t(locale, 'viewerNightMode')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-[12.5px] font-medium whitespace-nowrap transition-colors ${
              nightMode
                ? 'border-slate-700 bg-slate-800 hover:bg-slate-700 text-amber-300'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {nightMode ? (
              <Sun className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Moon className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{t(locale, 'viewerNightMode')}</span>
          </button>

          <button
            type="button"
            onClick={() => onDownloadFile(activeFile)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white text-white dark:text-slate-900 text-[13px] font-medium whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t(locale, 'actionDownload')}</span>
          </button>
        </div>
      </div>

      {/* Main reader surface + Search & Properties inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div
          className={`lg:col-span-8 border rounded-lg p-6 min-h-[580px] overflow-auto flex justify-center transition-colors ${
            nightMode
              ? 'bg-slate-900 border-slate-800'
              : 'bg-[#EAECEF] border-slate-200'
          }`}
        >
          {error ? (
            <p className="text-[14px] text-slate-500 self-center">
              {t(locale, 'renderError')}
            </p>
          ) : layoutMode === 'continuous' ? (
            <div className="space-y-5 flex flex-col items-center w-full">
              {Array.from({ length: activeFile.pageCount }, (_, i) => i + 1).map(
                (pNum) => (
                  <div
                    key={`${activeFile.id}-cont-${pNum}`}
                    className="flex flex-col items-center gap-1.5"
                  >
                    <div
                      style={
                        nightMode
                          ? { filter: 'invert(0.9) hue-rotate(180deg)' }
                          : undefined
                      }
                      className="bg-white shadow-md border border-slate-300/80 overflow-hidden"
                    >
                      <PdfThumbnail
                        fileId={activeFile.id}
                        updatedAt={activeFile.updatedAt}
                        bytes={activeFile.bytes}
                        pageNumber={pNum}
                        targetWidth={Math.round(580 * zoom)}
                        alt={`${activeFile.name} — ${pNum}`}
                        className="block"
                      />
                    </div>
                    <span
                      className={`text-[11.5px] font-mono tabular-nums ${
                        nightMode ? 'text-slate-400' : 'text-slate-500'
                      }`}
                    >
                      {t(locale, 'pageLabel', { num: pNum })}
                    </span>
                  </div>
                )
              )}
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row items-start justify-center gap-4">
              <div
                style={
                  nightMode
                    ? { filter: 'invert(0.9) hue-rotate(180deg)' }
                    : undefined
                }
                className="relative bg-white shadow-md border border-slate-300/80"
              >
                <canvas
                  ref={canvasRef}
                  data-testid="pdf-viewer-canvas"
                  className="block max-w-full h-auto"
                />
                {rendering && (
                  <div className="absolute inset-0 bg-white/60 pointer-events-none" />
                )}
              </div>

              {layoutMode === 'double' && pageNumber + 1 <= activeFile.pageCount && (
                <div
                  style={
                    nightMode
                      ? { filter: 'invert(0.9) hue-rotate(180deg)' }
                      : undefined
                  }
                  className="relative bg-white shadow-md border border-slate-300/80"
                >
                  <canvas
                    ref={secondCanvasRef}
                    data-testid="pdf-viewer-canvas-second"
                    className="block max-w-full h-auto"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        <aside className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200 dark:divide-slate-800">
          {/* In-Document Search-as-You-Type (PDFCraft) */}
          <div className="p-4 space-y-2.5">
            <div className="relative">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                data-testid="viewer-search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t(locale, 'viewerSearchPlaceholder')}
                aria-label={t(locale, 'viewerSearchPlaceholder')}
                className="w-full pl-9 pr-3 py-1.5 text-[13px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#C83228] focus:outline-none"
              />
            </div>

            {searchQuery.trim() && (
              <div className="space-y-1.5">
                <p
                  data-testid="viewer-search-count"
                  className="text-[11.5px] font-mono tabular-nums text-slate-500 dark:text-slate-400"
                >
                  {totalMatchCount > 0
                    ? t(locale, 'viewerSearchMatches', { count: totalMatchCount })
                    : t(locale, 'viewerSearchNoMatch')}
                </p>
                {searchMatches.length > 0 && (
                  <ul className="max-h-40 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-700 rounded-md">
                    {searchMatches.map((m) => (
                      <li key={m.pageNumber}>
                        <button
                          type="button"
                          onClick={() => {
                            if (layoutMode === 'continuous') {
                              setLayoutMode('single');
                            }
                            updateCurrentTab({ page: m.pageNumber });
                          }}
                          className="w-full text-left px-2.5 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors space-y-0.5"
                        >
                          <div className="flex items-center justify-between text-[11.5px] font-mono text-[#C83228] dark:text-red-400">
                            <span>{t(locale, 'pageLabel', { num: m.pageNumber })}</span>
                            <span>×{m.count}</span>
                          </div>
                          <p className="text-[12px] text-slate-600 dark:text-slate-400 line-clamp-2">
                            {m.snippet}
                          </p>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          <div className="p-5 space-y-3">
            <h2 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">
              {t(locale, 'viewerProperties')}
            </h2>
            <dl className="space-y-2.5 text-[13px]">
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500 dark:text-slate-400">{t(locale, 'colFolder')}</dt>
                <dd className="text-slate-900 dark:text-slate-100 font-medium text-right">{folderName}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500 dark:text-slate-400">{t(locale, 'colPages')}</dt>
                <dd className="text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                  {activeFile.pageCount}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500 dark:text-slate-400">{t(locale, 'colSize')}</dt>
                <dd className="text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                  {formatBytes(activeFile.size, locale)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500 dark:text-slate-400">{t(locale, 'colUpdated')}</dt>
                <dd className="text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                  {formatDate(activeFile.updatedAt, locale)}
                </dd>
              </div>
            </dl>
          </div>

          <div className="p-5 space-y-2.5 text-[13px]">
            <h3 className="text-[13.5px] font-semibold text-slate-900 dark:text-slate-100">
              {t(locale, 'metadataSection')}
            </h3>
            <dl className="space-y-2">
              <div>
                <dt className="text-[12px] text-slate-500 dark:text-slate-400">{t(locale, 'metaTitleLabel')}</dt>
                <dd className="text-slate-800 dark:text-slate-200">
                  {activeFile.metadata.title || t(locale, 'viewerEmptyMeta')}
                </dd>
              </div>
              <div>
                <dt className="text-[12px] text-slate-500 dark:text-slate-400">{t(locale, 'metaAuthorLabel')}</dt>
                <dd className="text-slate-800 dark:text-slate-200">
                  {activeFile.metadata.author || t(locale, 'viewerEmptyMeta')}
                </dd>
              </div>
              <div>
                <dt className="text-[12px] text-slate-500 dark:text-slate-400">{t(locale, 'metaSubjectLabel')}</dt>
                <dd className="text-slate-800 dark:text-slate-200">
                  {activeFile.metadata.subject || t(locale, 'viewerEmptyMeta')}
                </dd>
              </div>
              <div>
                <dt className="text-[12px] text-slate-500 dark:text-slate-400">
                  {t(locale, 'metaKeywordsLabel')}
                </dt>
                <dd className="text-slate-800 dark:text-slate-200">
                  {activeFile.metadata.keywords || t(locale, 'viewerEmptyMeta')}
                </dd>
              </div>
            </dl>
          </div>

          <div className="p-5 space-y-2">
            <button
              type="button"
              onClick={() => onOpenEditor(activeFile.id)}
              className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-md bg-[#C83228] hover:bg-[#A8251C] text-white text-[13.5px] font-medium whitespace-nowrap"
            >
              <PenTool className="w-4 h-4" aria-hidden="true" />
              <span>{t(locale, 'actionEditPdf')}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenOrganizer(activeFile.id)}
              className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-[13.5px] font-medium whitespace-nowrap"
            >
              <Scissors className="w-4 h-4 text-slate-600 dark:text-slate-400" aria-hidden="true" />
              <span>{t(locale, 'viewerOpenOrganizer')}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenStamp(activeFile.id)}
              className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-[13.5px] font-medium whitespace-nowrap"
            >
              <Stamp className="w-4 h-4 text-slate-600 dark:text-slate-400" aria-hidden="true" />
              <span>{t(locale, 'viewerOpenStamp')}</span>
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
