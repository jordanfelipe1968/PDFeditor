import { useEffect, useMemo, useState } from 'react';
import { Stamp } from 'lucide-react';
import type {
  Locale,
  ManagedPdfFile,
  PageNumberConfig,
  PageNumberPosition,
  PdfMetadataInfo,
  WatermarkColor,
  WatermarkConfig,
  WatermarkPosition,
} from '../types/pdf';
import { t } from '../i18n/translations';
import { applyStampAndMetadata, ensurePdfExtension } from '../lib/pdfEngine';
import { PdfThumbnail } from './PdfThumbnail';

interface StampMetadataToolProps {
  locale: Locale;
  files: ManagedPdfFile[];
  activeFileId: string | null;
  onSelectFile: (fileId: string) => void;
  onReplaceStamped: (
    fileId: string,
    bytes: Uint8Array,
    pageCount: number,
    metadata: PdfMetadataInfo
  ) => Promise<void>;
  onCreateStampedCopy: (
    bytes: Uint8Array,
    name: string,
    folderId: string,
    pageCount: number,
    metadata: PdfMetadataInfo
  ) => Promise<ManagedPdfFile>;
  onNotify: (tone: 'success' | 'error' | 'info', message: string) => void;
}

export function StampMetadataTool({
  locale,
  files,
  activeFileId,
  onSelectFile,
  onReplaceStamped,
  onCreateStampedCopy,
  onNotify,
}: StampMetadataToolProps) {
  const activeFile = useMemo(
    () => files.find((f) => f.id === activeFileId) ?? files[0] ?? null,
    [files, activeFileId]
  );

  const [watermark, setWatermark] = useState<WatermarkConfig>({
    enabled: true,
    text: 'CONFIDENTIAL',
    opacity: 0.22,
    fontSize: 42,
    position: 'diagonal',
    color: 'crimson',
  });

  const [pageNumbers, setPageNumbers] = useState<PageNumberConfig>({
    enabled: true,
    position: 'bottom-right',
    startAt: 1,
    prefix: 'Page ',
  });

  const [metadata, setMetadata] = useState<PdfMetadataInfo>({
    title: '',
    author: '',
    subject: '',
    keywords: '',
  });

  const [saveMode, setSaveMode] = useState<'copy' | 'replace'>('copy');
  const [processing, setProcessing] = useState(false);

  useEffect(() => {
    if (activeFile) {
      setMetadata({ ...activeFile.metadata });
    }
  }, [activeFile?.id, activeFile?.updatedAt]);

  const handleApply = async () => {
    if (!activeFile) return;
    setProcessing(true);
    try {
      const result = await applyStampAndMetadata(
        activeFile.bytes,
        watermark,
        pageNumbers,
        metadata
      );
      if (saveMode === 'copy') {
        const base = activeFile.name.replace(/\.pdf$/i, '');
        const nextName = ensurePdfExtension(`${base}_stamped`);
        const created = await onCreateStampedCopy(
          result.bytes,
          nextName,
          activeFile.folderId,
          result.pageCount,
          result.metadata
        );
        onSelectFile(created.id);
        onNotify('success', t(locale, 'stampSuccess', { name: created.name }));
      } else {
        await onReplaceStamped(
          activeFile.id,
          result.bytes,
          result.pageCount,
          result.metadata
        );
        onNotify('success', t(locale, 'stampSuccess', { name: activeFile.name }));
      }
    } finally {
      setProcessing(false);
    }
  };

  if (!activeFile) {
    return (
      <div className="max-w-[1220px] mx-auto px-4 sm:px-6 lg:px-8 py-14 text-center">
        <p className="text-[15px] text-slate-600 dark:text-slate-400">
          {t(locale, 'noDocumentsAvailable')}
        </p>
      </div>
    );
  }

  const previewColorClass =
    watermark.color === 'crimson'
      ? 'text-[#C83228] dark:text-red-400'
      : watermark.color === 'navy'
      ? 'text-[#1D3E73] dark:text-blue-300'
      : 'text-slate-600 dark:text-slate-400';

  return (
    <div className="max-w-[1220px] mx-auto px-4 sm:px-6 lg:px-8 py-7 space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-[24px] sm:text-[28px] font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {t(locale, 'stampTitle')}
          </h1>
          <p className="text-[14.5px] text-slate-600 dark:text-slate-400 max-w-2xl">
            {t(locale, 'stampLead')}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2 shrink-0">
          <label
            htmlFor="stamp-file-select"
            className="text-[12.5px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap"
          >
            {t(locale, 'selectDocumentLabel')}
          </label>
          <select
            id="stamp-file-select"
            value={activeFile.id}
            onChange={(e) => onSelectFile(e.target.value)}
            className="px-3 py-2 text-[13.5px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-[#C83228] focus:outline-none max-w-[300px]"
          >
            {files.map((file) => (
              <option key={file.id} value={file.id}>
                {file.name} ({file.pageCount}p)
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Settings Form */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200 dark:divide-slate-800">
          {/* Watermark section */}
          <section className="p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">
                {t(locale, 'watermarkSection')}
              </h2>
              <label className="inline-flex items-center gap-2 text-[13px] font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={watermark.enabled}
                  onChange={(e) =>
                    setWatermark((prev) => ({ ...prev, enabled: e.target.checked }))
                  }
                  className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 accent-[#C83228]"
                />
                <span>{t(locale, 'watermarkEnable')}</span>
              </label>
            </div>

            {watermark.enabled && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="watermark-text"
                    className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {t(locale, 'watermarkTextLabel')}
                  </label>
                  <input
                    id="watermark-text"
                    type="text"
                    value={watermark.text}
                    onChange={(e) =>
                      setWatermark((prev) => ({ ...prev, text: e.target.value }))
                    }
                    placeholder={t(locale, 'watermarkTextPlaceholder')}
                    className="w-full px-3 py-2 text-[13.5px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-[#C83228] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="watermark-pos"
                    className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {t(locale, 'watermarkPositionLabel')}
                  </label>
                  <select
                    id="watermark-pos"
                    value={watermark.position}
                    onChange={(e) =>
                      setWatermark((prev) => ({
                        ...prev,
                        position: e.target.value as WatermarkPosition,
                      }))
                    }
                    className="w-full px-3 py-2 text-[13.5px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-[#C83228] focus:outline-none"
                  >
                    <option value="diagonal">{t(locale, 'posDiagonal')}</option>
                    <option value="header">{t(locale, 'posHeader')}</option>
                    <option value="footer">{t(locale, 'posFooter')}</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="watermark-color"
                    className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {t(locale, 'watermarkColorLabel')}
                  </label>
                  <select
                    id="watermark-color"
                    value={watermark.color}
                    onChange={(e) =>
                      setWatermark((prev) => ({
                        ...prev,
                        color: e.target.value as WatermarkColor,
                      }))
                    }
                    className="w-full px-3 py-2 text-[13.5px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-[#C83228] focus:outline-none"
                  >
                    <option value="crimson">{t(locale, 'colorCrimson')}</option>
                    <option value="slate">{t(locale, 'colorSlate')}</option>
                    <option value="navy">{t(locale, 'colorNavy')}</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="watermark-opacity"
                    className="flex items-center justify-between text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    <span>{t(locale, 'watermarkOpacityLabel')}</span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {Math.round(watermark.opacity * 100)}%
                    </span>
                  </label>
                  <input
                    id="watermark-opacity"
                    type="range"
                    min={0.08}
                    max={0.6}
                    step={0.02}
                    value={watermark.opacity}
                    onChange={(e) =>
                      setWatermark((prev) => ({
                        ...prev,
                        opacity: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-[#C83228]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="watermark-size"
                    className="flex items-center justify-between text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    <span>{t(locale, 'watermarkSizeLabel')}</span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {watermark.fontSize} pt
                    </span>
                  </label>
                  <input
                    id="watermark-size"
                    type="range"
                    min={18}
                    max={64}
                    step={2}
                    value={watermark.fontSize}
                    onChange={(e) =>
                      setWatermark((prev) => ({
                        ...prev,
                        fontSize: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-[#C83228]"
                  />
                </div>
              </div>
            )}
          </section>

          {/* Page Numbering section */}
          <section className="p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">
                {t(locale, 'pageNumbersSection')}
              </h2>
              <label className="inline-flex items-center gap-2 text-[13px] font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pageNumbers.enabled}
                  onChange={(e) =>
                    setPageNumbers((prev) => ({
                      ...prev,
                      enabled: e.target.checked,
                    }))
                  }
                  className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 accent-[#C83228]"
                />
                <span>{t(locale, 'pageNumbersEnable')}</span>
              </label>
            </div>

            {pageNumbers.enabled && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label
                    htmlFor="pagenum-pos"
                    className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {t(locale, 'pageNumbersPositionLabel')}
                  </label>
                  <select
                    id="pagenum-pos"
                    value={pageNumbers.position}
                    onChange={(e) =>
                      setPageNumbers((prev) => ({
                        ...prev,
                        position: e.target.value as PageNumberPosition,
                      }))
                    }
                    className="w-full px-3 py-2 text-[13.5px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-[#C83228] focus:outline-none"
                  >
                    <option value="bottom-center">{t(locale, 'posBottomCenter')}</option>
                    <option value="bottom-right">{t(locale, 'posBottomRight')}</option>
                    <option value="top-right">{t(locale, 'posTopRight')}</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="pagenum-prefix"
                    className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {t(locale, 'pageNumbersPrefixLabel')}
                  </label>
                  <input
                    id="pagenum-prefix"
                    type="text"
                    value={pageNumbers.prefix}
                    onChange={(e) =>
                      setPageNumbers((prev) => ({ ...prev, prefix: e.target.value }))
                    }
                    placeholder={t(locale, 'pageNumbersPrefixPlaceholder')}
                    className="w-full px-3 py-2 text-[13.5px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-[#C83228] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pagenum-start"
                    className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {t(locale, 'pageNumbersStartLabel')}
                  </label>
                  <input
                    id="pagenum-start"
                    type="number"
                    min={1}
                    max={999}
                    value={pageNumbers.startAt}
                    onChange={(e) =>
                      setPageNumbers((prev) => ({
                        ...prev,
                        startAt: Math.max(1, Number(e.target.value) || 1),
                      }))
                    }
                    className="w-full px-3 py-2 text-[13.5px] font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-[#C83228] focus:outline-none"
                  />
                </div>
              </div>
            )}
          </section>

          {/* Metadata section */}
          <section className="p-5 space-y-4">
            <h2 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">
              {t(locale, 'metadataSection')}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="meta-title"
                  className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  {t(locale, 'metaTitleLabel')}
                </label>
                <input
                  id="meta-title"
                  type="text"
                  value={metadata.title}
                  onChange={(e) =>
                    setMetadata((prev) => ({ ...prev, title: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-[13.5px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-[#C83228] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="meta-author"
                  className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  {t(locale, 'metaAuthorLabel')}
                </label>
                <input
                  id="meta-author"
                  type="text"
                  value={metadata.author}
                  onChange={(e) =>
                    setMetadata((prev) => ({ ...prev, author: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-[13.5px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-[#C83228] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="meta-subject"
                  className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  {t(locale, 'metaSubjectLabel')}
                </label>
                <input
                  id="meta-subject"
                  type="text"
                  value={metadata.subject}
                  onChange={(e) =>
                    setMetadata((prev) => ({ ...prev, subject: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-[13.5px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-[#C83228] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="meta-keywords"
                  className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  {t(locale, 'metaKeywordsLabel')}
                </label>
                <input
                  id="meta-keywords"
                  type="text"
                  value={metadata.keywords}
                  onChange={(e) =>
                    setMetadata((prev) => ({ ...prev, keywords: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-[13.5px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-[#C83228] focus:outline-none"
                />
              </div>
            </div>
          </section>

          {/* Footer Apply Controls */}
          <div className="p-5 bg-slate-50/70 dark:bg-slate-800/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="inline-flex items-center p-0.5 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 self-start">
              <button
                type="button"
                onClick={() => setSaveMode('copy')}
                aria-pressed={saveMode === 'copy'}
                className={`px-3 py-1.5 rounded text-[12.5px] font-medium whitespace-nowrap ${
                  saveMode === 'copy'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {t(locale, 'stampSaveModeCopy')}
              </button>
              <button
                type="button"
                onClick={() => setSaveMode('replace')}
                aria-pressed={saveMode === 'replace'}
                className={`px-3 py-1.5 rounded text-[12.5px] font-medium whitespace-nowrap ${
                  saveMode === 'replace'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {t(locale, 'stampSaveModeReplace')}
              </button>
            </div>

            <button
              type="button"
              onClick={handleApply}
              disabled={processing}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md bg-[#C83228] hover:bg-[#A8251C] disabled:opacity-50 text-white text-[13.5px] font-medium whitespace-nowrap"
            >
              <Stamp className="w-4 h-4" aria-hidden="true" />
              <span>
                {processing ? t(locale, 'stampApplying') : t(locale, 'stampApplyAction')}
              </span>
            </button>
          </div>
        </div>

        {/* Right: Live A4 Visual Preview */}
        <aside className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">
              {t(locale, 'stampPreviewTitle')}
            </h2>
            <span className="text-[12px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {t(locale, 'pageLabel', { num: 1 })}
            </span>
          </div>

          <div className="p-6 bg-slate-100/80 dark:bg-slate-800/80 flex items-center justify-center">
            <div className="relative w-[290px] aspect-[595/842] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 shadow-sm overflow-hidden select-none">
              <PdfThumbnail
                fileId={activeFile.id}
                updatedAt={activeFile.updatedAt}
                bytes={activeFile.bytes}
                pageNumber={1}
                targetWidth={320}
                alt={activeFile.name}
                className="w-full h-full"
              />

              {/* Live Watermark Overlay Preview */}
              {watermark.enabled && watermark.text.trim() && (
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-0 flex px-4 ${
                    watermark.position === 'diagonal'
                      ? 'items-center justify-center'
                      : watermark.position === 'header'
                      ? 'items-start justify-center pt-4'
                      : 'items-end justify-center pb-5'
                  }`}
                >
                  <span
                    style={{
                      opacity: watermark.opacity,
                      fontSize: `${Math.max(10, Math.round(watermark.fontSize * 0.45))}px`,
                      transform:
                        watermark.position === 'diagonal'
                          ? 'rotate(-45deg)'
                          : undefined,
                    }}
                    className={`font-display font-bold tracking-wider text-center whitespace-nowrap ${previewColorClass}`}
                  >
                    {watermark.text}
                  </span>
                </div>
              )}

              {/* Live Page Number Overlay Preview */}
              {pageNumbers.enabled && (
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-x-4 text-[9px] font-mono text-slate-600 ${
                    pageNumbers.position === 'top-right'
                      ? 'top-2.5 text-right'
                      : pageNumbers.position === 'bottom-right'
                      ? 'bottom-2.5 text-right'
                      : 'bottom-2.5 text-center'
                  }`}
                >
                  {`${pageNumbers.prefix}${pageNumbers.startAt} / ${
                    pageNumbers.startAt + activeFile.pageCount - 1
                  }`}
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
