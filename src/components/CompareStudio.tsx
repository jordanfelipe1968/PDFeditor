import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  FileDiff,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { Locale, ManagedPdfFile } from '../types/pdf';
import { t } from '../i18n/translations';
import { renderPdfPageToCanvas } from '../lib/pdfRenderer';
import { extractPdfTextPages } from '../lib/pdfTextExtractor';
import {
  compareDocumentPages,
  type DocumentDiffSummary,
} from '../lib/pdfCompare';

interface CompareStudioProps {
  locale: Locale;
  files: ManagedPdfFile[];
}

export function CompareStudio({ locale, files }: CompareStudioProps) {
  const [docAId, setDocAId] = useState<string>(files[0]?.id ?? '');
  const [docBId, setDocBId] = useState<string>(files[1]?.id ?? files[0]?.id ?? '');
  const [mode, setMode] = useState<'visual' | 'diff'>('visual');
  const [pageNumber, setPageNumber] = useState(1);
  const [zoom, setZoom] = useState(0.8);
  const [diffSummary, setDiffSummary] = useState<DocumentDiffSummary | null>(null);
  const [analyzing, setAnalyzing] = useState(false);

  const canvasARef = useRef<HTMLCanvasElement | null>(null);
  const canvasBRef = useRef<HTMLCanvasElement | null>(null);

  const docA = useMemo(
    () => files.find((f) => f.id === docAId) ?? files[0] ?? null,
    [files, docAId]
  );
  const docB = useMemo(
    () =>
      files.find((f) => f.id === docBId) ??
      files[1] ??
      files[0] ??
      null,
    [files, docBId]
  );

  const maxPages = Math.max(docA?.pageCount ?? 1, docB?.pageCount ?? 1);

  useEffect(() => {
    setPageNumber(1);
  }, [docA?.id, docB?.id]);

  // Extract text from both PDFs and compute pure LCS diff whenever documents change
  useEffect(() => {
    if (!docA || !docB) {
      setDiffSummary(null);
      return;
    }
    let active = true;
    setAnalyzing(true);
    Promise.all([
      extractPdfTextPages(docA.bytes),
      extractPdfTextPages(docB.bytes),
    ])
      .then(([pagesA, pagesB]) => {
        if (!active) return;
        setDiffSummary(
          compareDocumentPages(
            pagesA.map((p) => p.text),
            pagesB.map((p) => p.text)
          )
        );
        setAnalyzing(false);
      })
      .catch(() => {
        if (active) setAnalyzing(false);
      });
    return () => {
      active = false;
    };
  }, [docA?.id, docA?.updatedAt, docB?.id, docB?.updatedAt]);

  // Render synchronized visual side-by-side canvases
  useEffect(() => {
    if (mode !== 'visual') return;
    let active = true;

    if (docA && canvasARef.current && pageNumber <= docA.pageCount) {
      renderPdfPageToCanvas(docA.bytes, pageNumber, canvasARef.current, zoom).catch(
        () => {
          if (!active) return;
        }
      );
    }
    if (docB && canvasBRef.current && pageNumber <= docB.pageCount) {
      renderPdfPageToCanvas(docB.bytes, pageNumber, canvasBRef.current, zoom).catch(
        () => {
          if (!active) return;
        }
      );
    }

    return () => {
      active = false;
    };
  }, [docA, docB, pageNumber, zoom, mode]);

  if (files.length < 2 || !docA || !docB) {
    return (
      <div className="max-w-[1220px] mx-auto px-4 sm:px-6 lg:px-8 py-14 text-center">
        <p className="text-[15px] text-slate-600">{t(locale, 'compareNeedTwo')}</p>
      </div>
    );
  }

  const activePageDiff = diffSummary?.pages[pageNumber - 1] ?? null;

  return (
    <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-7 space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-[24px] sm:text-[28px] font-bold tracking-tight text-slate-900">
            {t(locale, 'compareTitle')}
          </h1>
          <p className="text-[14px] text-slate-600 max-w-3xl">
            {t(locale, 'compareLead')}
          </p>
        </div>

        <div
          role="tablist"
          className="inline-flex items-center p-1 rounded-md border border-slate-300 bg-slate-100 self-start lg:self-auto shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'visual'}
            onClick={() => setMode('visual')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-[13px] font-medium whitespace-nowrap transition-colors ${
              mode === 'visual'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t(locale, 'compareModeVisual')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'diff'}
            onClick={() => setMode('diff')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-[13px] font-medium whitespace-nowrap transition-colors ${
              mode === 'diff'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileDiff className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t(locale, 'compareModeDiff')}</span>
          </button>
        </div>
      </div>

      {/* Document A & Document B selector strip + compact diff metrics */}
      <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label
              htmlFor="compare-doc-a"
              className="block text-[12px] font-semibold text-slate-600"
            >
              {t(locale, 'compareDocA')}
            </label>
            <select
              id="compare-doc-a"
              value={docA.id}
              onChange={(e) => setDocAId(e.target.value)}
              className="w-full px-3 py-2 text-[13.5px] rounded-md border border-slate-300 bg-white text-slate-900 focus:border-[#C83228] focus:outline-none"
            >
              {files.map((file) => (
                <option key={file.id} value={file.id}>
                  {file.name} ({file.pageCount}p)
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="compare-doc-b"
              className="block text-[12px] font-semibold text-slate-600"
            >
              {t(locale, 'compareDocB')}
            </label>
            <select
              id="compare-doc-b"
              value={docB.id}
              onChange={(e) => setDocBId(e.target.value)}
              className="w-full px-3 py-2 text-[13.5px] rounded-md border border-slate-300 bg-white text-slate-900 focus:border-[#C83228] focus:outline-none"
            >
              {files.map((file) => (
                <option key={file.id} value={file.id}>
                  {file.name} ({file.pageCount}p)
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Diff summary strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-slate-50/60">
          <div className="px-4 py-3">
            <p className="text-[11.5px] text-slate-500">{t(locale, 'statPages')}</p>
            <p className="text-[18px] font-mono tabular-nums font-semibold text-slate-900">
              {diffSummary?.totalPagesCompared ?? maxPages}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-[11.5px] text-slate-500">{t(locale, 'compareChangedPages')}</p>
            <p
              data-testid="compare-changed-pages"
              className="text-[18px] font-mono tabular-nums font-semibold text-slate-900"
            >
              {analyzing ? '…' : diffSummary?.changedPages ?? 0}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-[11.5px] text-slate-500">{t(locale, 'compareAddedLines')}</p>
            <p
              data-testid="compare-added-lines"
              className="text-[18px] font-mono tabular-nums font-semibold text-emerald-700"
            >
              +{analyzing ? '…' : diffSummary?.totalAdded ?? 0}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-[11.5px] text-slate-500">{t(locale, 'compareRemovedLines')}</p>
            <p
              data-testid="compare-removed-lines"
              className="text-[18px] font-mono tabular-nums font-semibold text-[#C83228]"
            >
              -{analyzing ? '…' : diffSummary?.totalRemoved ?? 0}
            </p>
          </div>
        </div>
      </div>

      {/* Synchronized Page & Zoom Controls */}
      <div className="bg-white border border-slate-200 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
            disabled={pageNumber <= 1}
            aria-label={t(locale, 'viewerPrevPage')}
            className="p-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-35 text-slate-700"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          </button>
          <span className="text-[13px] font-mono tabular-nums text-slate-700 min-w-[116px] text-center">
            {t(locale, 'viewerPageOf', { current: pageNumber, total: maxPages })}
          </span>
          <button
            type="button"
            onClick={() => setPageNumber((p) => Math.min(maxPages, p + 1))}
            disabled={pageNumber >= maxPages}
            aria-label={t(locale, 'viewerNextPage')}
            className="p-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-35 text-slate-700"
          >
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>

          {activePageDiff && (
            <span
              className={`ml-2 text-[12px] font-mono tabular-nums ${
                activePageDiff.hasChanges ? 'text-[#C83228] font-medium' : 'text-emerald-700'
              }`}
            >
              {activePageDiff.hasChanges
                ? `${t(locale, 'comparePageBadgeChanged')} (+${activePageDiff.addedCount} / -${activePageDiff.removedCount})`
                : t(locale, 'comparePageBadgeSame')}
            </span>
          )}
        </div>

        {mode === 'visual' && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.1).toFixed(2))))}
              aria-label={t(locale, 'viewerZoomOut')}
              className="p-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-700"
            >
              <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <span className="text-[12px] font-mono tabular-nums text-slate-700 w-11 text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.4, Number((z + 0.1).toFixed(2))))}
              aria-label={t(locale, 'viewerZoomIn')}
              className="p-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-700"
            >
              <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {mode === 'visual' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Pane A */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col">
            <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/80 flex items-center justify-between gap-2 text-[12.5px]">
              <span className="font-semibold text-slate-900 truncate">{docA.name}</span>
              <span className="font-mono tabular-nums text-slate-500 shrink-0">
                {t(locale, 'pageLabel', { num: pageNumber })} / {docA.pageCount}
              </span>
            </div>
            <div className="bg-[#EAECEF] p-4 min-h-[520px] overflow-auto flex justify-center items-start">
              {pageNumber <= docA.pageCount ? (
                <div className="bg-white border border-slate-300 shadow-xs">
                  <canvas
                    ref={canvasARef}
                    data-testid="compare-canvas-a"
                    className="block max-w-full h-auto"
                  />
                </div>
              ) : (
                <p className="text-[13px] text-slate-500 self-center">
                  —
                </p>
              )}
            </div>
          </div>

          {/* Pane B */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col">
            <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/80 flex items-center justify-between gap-2 text-[12.5px]">
              <span className="font-semibold text-slate-900 truncate">{docB.name}</span>
              <span className="font-mono tabular-nums text-slate-500 shrink-0">
                {t(locale, 'pageLabel', { num: pageNumber })} / {docB.pageCount}
              </span>
            </div>
            <div className="bg-[#EAECEF] p-4 min-h-[520px] overflow-auto flex justify-center items-start">
              {pageNumber <= docB.pageCount ? (
                <div className="bg-white border border-slate-300 shadow-xs">
                  <canvas
                    ref={canvasBRef}
                    data-testid="compare-canvas-b"
                    className="block max-w-full h-auto"
                  />
                </div>
              ) : (
                <p className="text-[13px] text-slate-500 self-center">
                  —
                </p>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Structured Line-by-Line Diff View */
        <div
          data-testid="compare-diff-list"
          className="bg-white border border-slate-200 rounded-lg overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center gap-2">
            {(diffSummary?.pages ?? []).map((p) => (
              <button
                key={p.pageNumber}
                type="button"
                onClick={() => setPageNumber(p.pageNumber)}
                className={`px-2.5 py-1 rounded border text-[12px] font-mono tabular-nums transition-colors ${
                  pageNumber === p.pageNumber
                    ? 'border-[#C83228] bg-[#FDF2F2] text-[#C83228] font-semibold'
                    : p.hasChanges
                    ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                P{p.pageNumber}
                {p.hasChanges ? ` (+${p.addedCount}/-${p.removedCount})` : ''}
              </button>
            ))}
          </div>

          <div className="divide-y divide-slate-100 font-mono text-[12.5px] leading-relaxed">
            {!activePageDiff || activePageDiff.entries.length === 0 ? (
              <p className="p-6 text-center text-slate-500 font-sans text-[13.5px]">
                {t(locale, 'compareIdentical')}
              </p>
            ) : !activePageDiff.hasChanges ? (
              <>
                <p className="px-4 py-2.5 bg-emerald-50/70 text-emerald-800 font-sans text-[13px]">
                  {t(locale, 'compareIdentical')}
                </p>
                {activePageDiff.entries.map((entry, idx) => (
                  <div
                    key={idx}
                    className="px-4 py-1.5 flex items-baseline gap-3 text-slate-700"
                  >
                    <span className="w-5 text-slate-400 select-none shrink-0"> </span>
                    <span className="whitespace-pre-wrap break-words">{entry.text}</span>
                  </div>
                ))}
              </>
            ) : (
              activePageDiff.entries.map((entry, idx) => (
                <div
                  key={idx}
                  className={`px-4 py-1.5 flex items-baseline gap-3 ${
                    entry.kind === 'added'
                      ? 'bg-emerald-50 text-emerald-950'
                      : entry.kind === 'removed'
                      ? 'bg-red-50 text-red-950'
                      : 'text-slate-700'
                  }`}
                >
                  <span
                    className={`w-5 font-bold select-none shrink-0 ${
                      entry.kind === 'added'
                        ? 'text-emerald-700'
                        : entry.kind === 'removed'
                        ? 'text-[#C83228]'
                        : 'text-slate-300'
                    }`}
                  >
                    {entry.kind === 'added' ? '+' : entry.kind === 'removed' ? '−' : ' '}
                  </span>
                  <span className="whitespace-pre-wrap break-words">{entry.text}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
