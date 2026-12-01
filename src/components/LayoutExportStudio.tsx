import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Crop,
  Download,
  FileCode2,
  FileImage,
  FileText,
  Grid2x2,
  Layers,
} from 'lucide-react';
import type { Locale, ManagedPdfFile } from '../types/pdf';
import { t } from '../i18n/translations';
import {
  buildBookletPdf,
  buildNUpPdf,
  computeBookletSheets,
  cropPdfPages,
  exportTextToHtml,
  exportTextToMarkdown,
  flattenPdfForms,
  type NUpGridOption,
} from '../lib/pdfImposition';
import { ensurePdfExtension } from '../lib/pdfEngine';
import { renderPdfPageToDataUrl } from '../lib/pdfRenderer';
import { extractPdfTextPages } from '../lib/pdfTextExtractor';
import { downloadBlobFile } from '../lib/docxEngine';
import { PdfThumbnail } from './PdfThumbnail';

interface LayoutExportStudioProps {
  locale: Locale;
  files: ManagedPdfFile[];
  activeFileId: string | null;
  onSelectFile: (fileId: string) => void;
  onCreateDerivedFile: (
    bytes: Uint8Array,
    name: string,
    folderId: string,
    pageCount: number
  ) => Promise<ManagedPdfFile>;
  onNotify: (tone: 'success' | 'error' | 'info', message: string) => void;
}

export function LayoutExportStudio({
  locale,
  files,
  activeFileId,
  onSelectFile,
  onCreateDerivedFile,
  onNotify,
}: LayoutExportStudioProps) {
  const activeFile = useMemo(
    () => files.find((f) => f.id === activeFileId) ?? files[0] ?? null,
    [files, activeFileId]
  );

  const [activeTab, setActiveTab] = useState<'imposition' | 'crop' | 'export'>(
    'imposition'
  );
  const [busy, setBusy] = useState(false);

  // Booklet & N-Up options
  const [drawFoldGuide, setDrawFoldGuide] = useState(true);
  const [nupOption, setNupOption] = useState<NUpGridOption>(4);

  // Crop options (mm)
  const [cropTop, setCropTop] = useState(12);
  const [cropRight, setCropRight] = useState(12);
  const [cropBottom, setCropBottom] = useState(12);
  const [cropLeft, setCropLeft] = useState(12);

  // Image export page selection
  const [exportPageNum, setExportPageNum] = useState(1);

  useEffect(() => {
    setExportPageNum(1);
  }, [activeFile?.id]);

  if (!activeFile) {
    return (
      <div className="max-w-[1220px] mx-auto px-4 sm:px-6 lg:px-8 py-14 text-center">
        <p className="text-[15px] text-slate-600 dark:text-slate-400">
          {t(locale, 'noDocumentsAvailable')}
        </p>
      </div>
    );
  }

  const bookletPairs = computeBookletSheets(activeFile.pageCount);
  const nupSheetsCount = Math.ceil(activeFile.pageCount / nupOption);

  const handleGenerateBooklet = async () => {
    setBusy(true);
    try {
      const result = await buildBookletPdf(activeFile.bytes, { drawFoldGuide });
      const base = activeFile.name.replace(/\.pdf$/i, '');
      const created = await onCreateDerivedFile(
        result.bytes,
        ensurePdfExtension(`${base}_booklet`),
        activeFile.folderId,
        result.pageCount
      );
      onNotify(
        'success',
        t(locale, 'bookletSuccess', { name: created.name, pages: result.pageCount })
      );
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateNUp = async () => {
    setBusy(true);
    try {
      const result = await buildNUpPdf(activeFile.bytes, nupOption);
      const base = activeFile.name.replace(/\.pdf$/i, '');
      const created = await onCreateDerivedFile(
        result.bytes,
        ensurePdfExtension(`${base}_${nupOption}up`),
        activeFile.folderId,
        result.pageCount
      );
      onNotify(
        'success',
        t(locale, 'nupSuccess', { name: created.name, pages: result.pageCount })
      );
    } finally {
      setBusy(false);
    }
  };

  const handleApplyCrop = async () => {
    setBusy(true);
    try {
      const result = await cropPdfPages(activeFile.bytes, {
        top: cropTop,
        right: cropRight,
        bottom: cropBottom,
        left: cropLeft,
      });
      const base = activeFile.name.replace(/\.pdf$/i, '');
      const created = await onCreateDerivedFile(
        result.bytes,
        ensurePdfExtension(`${base}_cropped`),
        activeFile.folderId,
        result.pageCount
      );
      onNotify('success', t(locale, 'cropSuccess', { name: created.name }));
    } catch {
      onNotify('error', t(locale, 'cropErrorRange'));
    } finally {
      setBusy(false);
    }
  };

  const handleExportImage = async (format: 'png' | 'jpeg') => {
    setBusy(true);
    try {
      const safePage = Math.min(Math.max(1, exportPageNum), activeFile.pageCount);
      const rendered = await renderPdfPageToDataUrl(activeFile.bytes, safePage, 1400);
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Image encode failed'));
        img.src = rendered.dataUrl;
      });
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
      }
      const mime = format === 'png' ? 'image/png' : 'image/jpeg';
      const dataUrl = canvas.toDataURL(mime, 0.94);
      const anchor = document.createElement('a');
      const base = activeFile.name.replace(/\.pdf$/i, '');
      const filename = `${base}_p${safePage}.${format === 'png' ? 'png' : 'jpg'}`;
      anchor.href = dataUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      onNotify('success', t(locale, 'exportDownloadedNotice', { name: filename }));
    } finally {
      setBusy(false);
    }
  };

  const handleExportTextFormat = async (kind: 'md' | 'html') => {
    setBusy(true);
    try {
      const pages = await extractPdfTextPages(activeFile.bytes);
      const pageTexts = pages.map((p) => p.text);
      const base = activeFile.name.replace(/\.pdf$/i, '');
      const content =
        kind === 'md'
          ? exportTextToMarkdown(base, pageTexts)
          : exportTextToHtml(base, pageTexts);
      const bytes = new TextEncoder().encode(content);
      const filename = `${base}.${kind}`;
      downloadBlobFile(
        bytes,
        filename,
        kind === 'md' ? 'text/markdown;charset=utf-8' : 'text/html;charset=utf-8'
      );
      onNotify('success', t(locale, 'exportDownloadedNotice', { name: filename }));
    } finally {
      setBusy(false);
    }
  };

  const handleFlattenForms = async () => {
    setBusy(true);
    try {
      const result = await flattenPdfForms(activeFile.bytes);
      const base = activeFile.name.replace(/\.pdf$/i, '');
      const created = await onCreateDerivedFile(
        result.bytes,
        ensurePdfExtension(`${base}_flattened`),
        activeFile.folderId,
        result.pageCount
      );
      onNotify(
        'success',
        t(locale, 'flattenSuccess', {
          name: created.name,
          count: result.flattenedCount,
        })
      );
    } finally {
      setBusy(false);
    }
  };

  // Percentage preview overlay for A4 (210mm x 297mm)
  const cropPreviewTopPct = Math.min(40, (cropTop / 297) * 100);
  const cropPreviewBottomPct = Math.min(40, (cropBottom / 297) * 100);
  const cropPreviewLeftPct = Math.min(40, (cropLeft / 210) * 100);
  const cropPreviewRightPct = Math.min(40, (cropRight / 210) * 100);

  return (
    <div className="max-w-[1220px] mx-auto px-4 sm:px-6 lg:px-8 py-7 space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-[24px] sm:text-[28px] font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {t(locale, 'exportTitle')}
          </h1>
          <p className="text-[14px] text-slate-600 dark:text-slate-400 max-w-3xl">
            {t(locale, 'exportLead')}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <label className="sr-only" htmlFor="export-doc-select">
            {t(locale, 'selectDocumentLabel')}
          </label>
          <select
            id="export-doc-select"
            value={activeFile.id}
            onChange={(e) => onSelectFile(e.target.value)}
            className="px-3 py-2 text-[13.5px] font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-[#C83228] focus:outline-none max-w-[280px]"
          >
            {files.map((file) => (
              <option key={file.id} value={file.id}>
                {file.name} ({file.pageCount}p)
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Studio Tabs */}
      <div
        role="tablist"
        className="flex flex-wrap items-center gap-1 border-b border-slate-200 dark:border-slate-800"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'imposition'}
          onClick={() => setActiveTab('imposition')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-[13.5px] font-medium border-b-2 -mb-px transition-colors whitespace-nowrap ${
            activeTab === 'imposition'
              ? 'border-[#C83228] text-[#C83228] dark:text-red-400'
              : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <BookOpen className="w-4 h-4" aria-hidden="true" />
          <span>{t(locale, 'tabImposition')}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'crop'}
          onClick={() => setActiveTab('crop')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-[13.5px] font-medium border-b-2 -mb-px transition-colors whitespace-nowrap ${
            activeTab === 'crop'
              ? 'border-[#C83228] text-[#C83228] dark:text-red-400'
              : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <Crop className="w-4 h-4" aria-hidden="true" />
          <span>{t(locale, 'tabCrop')}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'export'}
          onClick={() => setActiveTab('export')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-[13.5px] font-medium border-b-2 -mb-px transition-colors whitespace-nowrap ${
            activeTab === 'export'
              ? 'border-[#C83228] text-[#C83228] dark:text-red-400'
              : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <Download className="w-4 h-4" aria-hidden="true" />
          <span>{t(locale, 'tabExportFormats')}</span>
        </button>
      </div>

      {/* TAB 1: Booklet & N-Up Print Imposition */}
      {activeTab === 'imposition' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Booklet Imposition Card */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-md bg-slate-100 dark:bg-slate-800 text-[#C83228] dark:text-red-400 flex items-center justify-center shrink-0">
                  <BookOpen className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-[16px] font-semibold text-slate-900 dark:text-slate-100">
                    {t(locale, 'bookletTitle')}
                  </h2>
                  <p className="text-[13px] text-slate-600 dark:text-slate-400 leading-relaxed">
                    {t(locale, 'bookletDesc')}
                  </p>
                </div>
              </div>

              <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/60 p-3.5 space-y-2">
                <p className="text-[12px] font-medium text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                  {t(locale, 'pagesUnit', { count: bookletPairs.length })}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {bookletPairs.slice(0, 6).map(([left, right], idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded px-2.5 py-1.5 text-[12px] font-mono tabular-nums text-slate-700 dark:text-slate-300"
                    >
                      <span>{left ?? '—'}</span>
                      <span className="text-slate-300 dark:text-slate-600">|</span>
                      <span>{right ?? '—'}</span>
                    </div>
                  ))}
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-[13px] text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={drawFoldGuide}
                  onChange={(e) => setDrawFoldGuide(e.target.checked)}
                  className="w-4 h-4 accent-[#C83228]"
                />
                <span>{t(locale, 'bookletDrawGuide')}</span>
              </label>
            </div>

            <button
              type="button"
              data-testid="generate-booklet-btn"
              onClick={handleGenerateBooklet}
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-[#C83228] hover:bg-[#A8251C] disabled:opacity-45 text-white text-[13.5px] font-medium whitespace-nowrap"
            >
              <BookOpen className="w-4 h-4" aria-hidden="true" />
              <span>{t(locale, 'bookletGenerate')}</span>
            </button>
          </section>

          {/* N-Up Pages per Sheet Card */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 flex items-center justify-center shrink-0">
                  <Grid2x2 className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-[16px] font-semibold text-slate-900 dark:text-slate-100">
                    {t(locale, 'nupTitle')}
                  </h2>
                  <p className="text-[13px] text-slate-600 dark:text-slate-400 leading-relaxed">
                    {t(locale, 'nupDesc')}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-[12.5px] font-medium text-slate-700 dark:text-slate-300">
                  {t(locale, 'nupPerSheet')}
                </p>
                <div className="grid grid-cols-4 gap-2">
                  {([2, 4, 6, 9] as const).map((option) => (
                    <button
                      key={option}
                      type="button"
                      onClick={() => setNupOption(option)}
                      aria-pressed={nupOption === option}
                      className={`py-2.5 rounded-md border font-mono tabular-nums text-[14px] font-semibold transition-colors ${
                        nupOption === option
                          ? 'border-[#C83228] bg-[#FDF2F2] dark:bg-red-950/35 text-[#C83228] dark:text-red-400'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {option}-up
                    </button>
                  ))}
                </div>
              </div>

              <p className="text-[13px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                {t(locale, 'pagesUnit', { count: nupSheetsCount })}
              </p>
            </div>

            <button
              type="button"
              data-testid="generate-nup-btn"
              onClick={handleGenerateNUp}
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-45 text-white dark:text-slate-900 text-[13.5px] font-medium whitespace-nowrap"
            >
              <Grid2x2 className="w-4 h-4" aria-hidden="true" />
              <span>{t(locale, 'nupGenerate')}</span>
            </button>
          </section>
        </div>
      )}

      {/* TAB 2: Page Crop */}
      {activeTab === 'crop' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-5">
            <div className="space-y-1">
              <h2 className="text-[16px] font-semibold text-slate-900 dark:text-slate-100">
                {t(locale, 'cropTitle')}
              </h2>
              <p className="text-[13px] text-slate-600 dark:text-slate-400">{t(locale, 'cropDesc')}</p>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="crop-top"
                  className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  {t(locale, 'cropTop')}
                </label>
                <input
                  id="crop-top"
                  type="number"
                  min={0}
                  max={80}
                  value={cropTop}
                  onChange={(e) => setCropTop(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 text-[13.5px] font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700"
                />
              </div>
              <div>
                <label
                  htmlFor="crop-right"
                  className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  {t(locale, 'cropRight')}
                </label>
                <input
                  id="crop-right"
                  type="number"
                  min={0}
                  max={60}
                  value={cropRight}
                  onChange={(e) => setCropRight(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 text-[13.5px] font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700"
                />
              </div>
              <div>
                <label
                  htmlFor="crop-bottom"
                  className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  {t(locale, 'cropBottom')}
                </label>
                <input
                  id="crop-bottom"
                  type="number"
                  min={0}
                  max={80}
                  value={cropBottom}
                  onChange={(e) => setCropBottom(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 text-[13.5px] font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700"
                />
              </div>
              <div>
                <label
                  htmlFor="crop-left"
                  className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  {t(locale, 'cropLeft')}
                </label>
                <input
                  id="crop-left"
                  type="number"
                  min={0}
                  max={60}
                  value={cropLeft}
                  onChange={(e) => setCropLeft(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 text-[13.5px] font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {[0, 10, 15, 25].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setCropTop(preset);
                    setCropRight(preset);
                    setCropBottom(preset);
                    setCropLeft(preset);
                  }}
                  className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-[12px] font-mono text-slate-700 dark:text-slate-300"
                >
                  {preset} mm
                </button>
              ))}
            </div>

            <button
              type="button"
              data-testid="apply-crop-btn"
              onClick={handleApplyCrop}
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-[#C83228] hover:bg-[#A8251C] disabled:opacity-45 text-white text-[13.5px] font-medium whitespace-nowrap"
            >
              <Crop className="w-4 h-4" aria-hidden="true" />
              <span>{t(locale, 'cropApply')}</span>
            </button>
          </section>

          <section className="lg:col-span-6 bg-[#EAECEF] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-6 flex items-center justify-center min-h-[380px]">
            <div className="relative w-[220px] h-[311px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 shadow-sm overflow-hidden">
              <PdfThumbnail
                fileId={activeFile.id}
                updatedAt={activeFile.updatedAt}
                bytes={activeFile.bytes}
                pageNumber={1}
                targetWidth={320}
                alt={activeFile.name}
                className="w-full h-full"
              />
              {/* Visual dashed crimson crop box */}
              <div
                style={{
                  top: `${cropPreviewTopPct}%`,
                  right: `${cropPreviewRightPct}%`,
                  bottom: `${cropPreviewBottomPct}%`,
                  left: `${cropPreviewLeftPct}%`,
                }}
                className="absolute border-2 border-dashed border-[#C83228] bg-[#C83228]/5 pointer-events-none"
              />
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: Multi-format Export & Flatten Forms */}
      {activeTab === 'export' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Export Images */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="w-9 h-9 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center">
                <FileImage className="w-4 h-4" aria-hidden="true" />
              </div>
              <h2 className="text-[15.5px] font-semibold text-slate-900 dark:text-slate-100">
                {t(locale, 'exportImagesTitle')}
              </h2>
              <p className="text-[13px] text-slate-600 dark:text-slate-400">
                {t(locale, 'exportImagesDesc')}
              </p>

              <div>
                <label
                  htmlFor="export-img-page"
                  className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  {t(locale, 'exportPageSelect')}
                </label>
                <input
                  id="export-img-page"
                  type="number"
                  min={1}
                  max={activeFile.pageCount}
                  value={exportPageNum}
                  onChange={(e) =>
                    setExportPageNum(
                      Math.min(
                        activeFile.pageCount,
                        Math.max(1, Number(e.target.value) || 1)
                      )
                    )
                  }
                  className="w-24 px-2.5 py-1.5 text-[13px] font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleExportImage('png')}
                disabled={busy}
                className="px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[13px] font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap"
              >
                {t(locale, 'exportPngBtn')}
              </button>
              <button
                type="button"
                onClick={() => handleExportImage('jpeg')}
                disabled={busy}
                className="px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[13px] font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap"
              >
                {t(locale, 'exportJpgBtn')}
              </button>
            </div>
          </section>

          {/* Export Markdown & HTML */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="w-9 h-9 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center">
                <FileCode2 className="w-4 h-4" aria-hidden="true" />
              </div>
              <h2 className="text-[15.5px] font-semibold text-slate-900 dark:text-slate-100">
                {t(locale, 'exportTextTitle')}
              </h2>
              <p className="text-[13px] text-slate-600 dark:text-slate-400">
                {t(locale, 'exportTextDesc')}
              </p>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => handleExportTextFormat('md')}
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[13px] font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t(locale, 'exportMdBtn')}</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportTextFormat('html')}
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[13px] font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap"
              >
                <FileCode2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t(locale, 'exportHtmlBtn')}</span>
              </button>
            </div>
          </section>

          {/* Flatten Forms */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="w-9 h-9 rounded-md bg-slate-100 dark:bg-slate-800 text-[#C83228] dark:text-red-400 flex items-center justify-center">
                <Layers className="w-4 h-4" aria-hidden="true" />
              </div>
              <h2 className="text-[15.5px] font-semibold text-slate-900 dark:text-slate-100">
                {t(locale, 'flattenTitle')}
              </h2>
              <p className="text-[13px] text-slate-600 dark:text-slate-400">
                {t(locale, 'flattenDesc')}
              </p>
            </div>

            <button
              type="button"
              data-testid="flatten-forms-btn"
              onClick={handleFlattenForms}
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-md bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-45 text-white dark:text-slate-900 text-[13px] font-medium whitespace-nowrap"
            >
              <Layers className="w-4 h-4" aria-hidden="true" />
              <span>{t(locale, 'flattenBtn')}</span>
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
