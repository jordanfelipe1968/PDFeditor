import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  PenTool,
  Scissors,
  Stamp,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { Locale, ManagedPdfFile, PdfFolder } from '../types/pdf';
import {
  formatBytes,
  formatDate,
  getFolderDisplayName,
  t,
} from '../i18n/translations';
import { renderPdfPageToCanvas } from '../lib/pdfRenderer';

interface PdfViewerProps {
  locale: Locale;
  files: ManagedPdfFile[];
  folders: PdfFolder[];
  activeFileId: string | null;
  onSelectFile: (fileId: string) => void;
  onOpenEditor: (fileId: string) => void;
  onOpenOrganizer: (fileId: string) => void;
  onOpenStamp: (fileId: string) => void;
  onDownloadFile: (file: ManagedPdfFile) => void;
}

export function PdfViewer({
  locale,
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

  const [pageNumber, setPageNumber] = useState(1);
  const [zoom, setZoom] = useState(1.0);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    setPageNumber(1);
  }, [activeFile?.id]);

  useEffect(() => {
    if (!activeFile || !canvasRef.current) return;
    let active = true;
    setRendering(true);
    setError(false);

    renderPdfPageToCanvas(activeFile.bytes, pageNumber, canvasRef.current, zoom)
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
  }, [activeFile, pageNumber, zoom]);

  if (!activeFile) {
    return (
      <div className="max-w-[1220px] mx-auto px-4 sm:px-6 lg:px-8 py-14 text-center">
        <p className="text-[15px] text-slate-600">
          {t(locale, 'noDocumentsAvailable')}
        </p>
      </div>
    );
  }

  const folderObj = folders.find((f) => f.id === activeFile.folderId);
  const folderName = folderObj
    ? getFolderDisplayName(folderObj, locale)
    : t(locale, 'folderGeneral');

  return (
    <div className="max-w-[1220px] mx-auto px-4 sm:px-6 lg:px-8 py-7 space-y-5">
      {/* Top reader toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <label className="sr-only" htmlFor="viewer-doc-select">
            {t(locale, 'selectDocumentLabel')}
          </label>
          <select
            id="viewer-doc-select"
            value={activeFile.id}
            onChange={(e) => onSelectFile(e.target.value)}
            className="px-3 py-1.5 text-[13.5px] font-medium rounded-md border border-slate-300 bg-white text-slate-900 focus:border-[#C83228] focus:outline-none max-w-[260px]"
          >
            {files.map((file) => (
              <option key={file.id} value={file.id}>
                {file.name}
              </option>
            ))}
          </select>
        </div>

        {/* Page navigation */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
            disabled={pageNumber <= 1}
            aria-label={t(locale, 'viewerPrevPage')}
            className="p-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-35"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          </button>
          <span
            data-testid="viewer-page-indicator"
            className="text-[13px] font-mono tabular-nums text-slate-700 min-w-[110px] text-center"
          >
            {t(locale, 'viewerPageOf', {
              current: pageNumber,
              total: activeFile.pageCount,
            })}
          </span>
          <button
            type="button"
            onClick={() =>
              setPageNumber((p) => Math.min(activeFile.pageCount, p + 1))
            }
            disabled={pageNumber >= activeFile.pageCount}
            aria-label={t(locale, 'viewerNextPage')}
            className="p-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-35"
          >
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Zoom & Download */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
            aria-label={t(locale, 'viewerZoomOut')}
            className="p-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700"
          >
            <ZoomOut className="w-4 h-4" aria-hidden="true" />
          </button>
          <span className="text-[12.5px] font-mono tabular-nums text-slate-700 w-12 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.9, Number((z + 0.15).toFixed(2))))}
            aria-label={t(locale, 'viewerZoomIn')}
            className="p-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700"
          >
            <ZoomIn className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onDownloadFile(activeFile)}
            className="ml-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-[13px] font-medium whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t(locale, 'actionDownload')}</span>
          </button>
        </div>
      </div>

      {/* Main reader surface + properties inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 bg-[#EAECEF] border border-slate-200 rounded-lg p-6 min-h-[560px] overflow-auto flex items-start justify-center">
          {error ? (
            <p className="text-[14px] text-slate-600 self-center">
              {t(locale, 'renderError')}
            </p>
          ) : (
            <div className="relative bg-white shadow-md border border-slate-300/80">
              <canvas
                ref={canvasRef}
                data-testid="pdf-viewer-canvas"
                className="block max-w-full h-auto"
              />
              {rendering && (
                <div className="absolute inset-0 bg-white/60 pointer-events-none" />
              )}
            </div>
          )}
        </div>

        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
          <div className="p-5 space-y-3">
            <h2 className="text-[15px] font-semibold text-slate-900">
              {t(locale, 'viewerProperties')}
            </h2>
            <dl className="space-y-2.5 text-[13px]">
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">{t(locale, 'colFolder')}</dt>
                <dd className="text-slate-900 font-medium text-right">{folderName}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">{t(locale, 'colPages')}</dt>
                <dd className="text-slate-900 font-mono tabular-nums">
                  {activeFile.pageCount}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">{t(locale, 'colSize')}</dt>
                <dd className="text-slate-900 font-mono tabular-nums">
                  {formatBytes(activeFile.size, locale)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">{t(locale, 'colUpdated')}</dt>
                <dd className="text-slate-900 font-mono tabular-nums">
                  {formatDate(activeFile.updatedAt, locale)}
                </dd>
              </div>
            </dl>
          </div>

          <div className="p-5 space-y-2.5 text-[13px]">
            <h3 className="text-[13.5px] font-semibold text-slate-900">
              {t(locale, 'metadataSection')}
            </h3>
            <dl className="space-y-2">
              <div>
                <dt className="text-[12px] text-slate-500">{t(locale, 'metaTitleLabel')}</dt>
                <dd className="text-slate-800">
                  {activeFile.metadata.title || t(locale, 'viewerEmptyMeta')}
                </dd>
              </div>
              <div>
                <dt className="text-[12px] text-slate-500">{t(locale, 'metaAuthorLabel')}</dt>
                <dd className="text-slate-800">
                  {activeFile.metadata.author || t(locale, 'viewerEmptyMeta')}
                </dd>
              </div>
              <div>
                <dt className="text-[12px] text-slate-500">{t(locale, 'metaSubjectLabel')}</dt>
                <dd className="text-slate-800">
                  {activeFile.metadata.subject || t(locale, 'viewerEmptyMeta')}
                </dd>
              </div>
              <div>
                <dt className="text-[12px] text-slate-500">
                  {t(locale, 'metaKeywordsLabel')}
                </dt>
                <dd className="text-slate-800">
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
              className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-[13.5px] font-medium whitespace-nowrap"
            >
              <Scissors className="w-4 h-4 text-slate-600" aria-hidden="true" />
              <span>{t(locale, 'viewerOpenOrganizer')}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenStamp(activeFile.id)}
              className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-[13.5px] font-medium whitespace-nowrap"
            >
              <Stamp className="w-4 h-4 text-slate-600" aria-hidden="true" />
              <span>{t(locale, 'viewerOpenStamp')}</span>
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
