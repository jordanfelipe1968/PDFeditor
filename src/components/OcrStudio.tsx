import { useMemo, useRef, useState } from 'react';
import {
  Copy,
  FileDown,
  FileText,
  Image as ImageIcon,
  ScanText,
} from 'lucide-react';
import type {
  EditableRichDoc,
  Locale,
  ManagedPdfFile,
  OcrLanguageCode,
} from '../types/pdf';
import { t } from '../i18n/translations';
import { extractPdfTextPages } from '../lib/pdfTextExtractor';
import { renderPdfPageToDataUrl } from '../lib/pdfRenderer';
import { buildPdfFromRichDoc } from '../lib/docxEngine';
import { ensurePdfExtension } from '../lib/pdfEngine';

interface OcrStudioProps {
  locale: Locale;
  files: ManagedPdfFile[];
  activeFileId: string | null;
  onSelectFile: (fileId: string) => void;
  onSendToDocx: (draft: EditableRichDoc) => void;
  onSaveSearchablePdf: (
    bytes: Uint8Array,
    name: string,
    folderId: string,
    pageCount: number
  ) => Promise<ManagedPdfFile>;
  onNotify: (tone: 'success' | 'error' | 'info', message: string) => void;
}

export function OcrStudio({
  locale,
  files,
  activeFileId,
  onSelectFile,
  onSendToDocx,
  onSaveSearchablePdf,
  onNotify,
}: OcrStudioProps) {
  const activeFile = useMemo(
    () => files.find((f) => f.id === activeFileId) ?? files[0] ?? null,
    [files, activeFileId]
  );

  const [sourceKind, setSourceKind] = useState<'pdf' | 'image'>('pdf');
  const [engineMode, setEngineMode] = useState<'fast' | 'optical'>('fast');
  const [ocrLang, setOcrLang] = useState<OcrLanguageCode>(
    locale === 'en-US' ? 'eng' : locale === 'ko-KO' ? 'kor' : 'por'
  );
  const [pageScope, setPageScope] = useState<'all' | 'single'>('all');
  const [specificPage, setSpecificPage] = useState(1);

  const [uploadedImageUrl, setUploadedImageUrl] = useState<string | null>(null);
  const [uploadedImageName, setUploadedImageName] = useState<string>('');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [recognizedText, setRecognizedText] = useState('');

  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const handleImagePick = (file: File | undefined) => {
    if (!file) return;
    setUploadedImageName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setUploadedImageUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const runOpticalTesseract = async (imageSources: string[]): Promise<string> => {
    const Tesseract = await import('tesseract.js');
    const chunks: string[] = [];

    for (let i = 0; i < imageSources.length; i += 1) {
      const res = await Tesseract.recognize(imageSources[i], ocrLang, {
        logger: (info) => {
          if (info.status === 'recognizing text' && typeof info.progress === 'number') {
            const overall = ((i + info.progress) / imageSources.length) * 100;
            setProgress(Math.round(overall));
          }
        },
      });
      const prefix = imageSources.length > 1 ? `## Page ${i + 1}\n` : '';
      chunks.push(`${prefix}${res.data.text.trim()}`);
    }

    return chunks.join('\n\n');
  };

  const handleRunOcr = async () => {
    setRunning(true);
    setProgress(5);
    try {
      if (sourceKind === 'image') {
        if (!uploadedImageUrl) {
          onNotify('error', t(locale, 'ocrNoImageSelected'));
          return;
        }
        try {
          const text = await runOpticalTesseract([uploadedImageUrl]);
          setRecognizedText(text);
          const words = text.trim() ? text.trim().split(/\s+/).length : 0;
          onNotify('success', t(locale, 'ocrCompletedNotice', { words }));
        } catch {
          onNotify('error', t(locale, 'ocrOpticalError'));
        }
        return;
      }

      if (!activeFile) {
        onNotify('error', t(locale, 'noDocumentsAvailable'));
        return;
      }

      const targetPages =
        pageScope === 'single'
          ? [Math.min(activeFile.pageCount, Math.max(1, specificPage))]
          : Array.from({ length: activeFile.pageCount }, (_, idx) => idx + 1);

      if (engineMode === 'fast') {
        setProgress(45);
        const extracted = await extractPdfTextPages(activeFile.bytes, targetPages);
        const combined = extracted
          .map((p) => `## Page ${p.pageNumber}\n${p.text}`)
          .join('\n\n');
        setProgress(100);
        setRecognizedText(combined);
        const words = combined.trim() ? combined.trim().split(/\s+/).length : 0;
        onNotify('success', t(locale, 'ocrCompletedNotice', { words }));
      } else {
        try {
          const images: string[] = [];
          for (let i = 0; i < targetPages.length; i += 1) {
            const rendered = await renderPdfPageToDataUrl(
              activeFile.bytes,
              targetPages[i],
              1100
            );
            images.push(rendered.dataUrl);
            setProgress(Math.round(((i + 1) / targetPages.length) * 20));
          }
          const text = await runOpticalTesseract(images);
          setRecognizedText(text);
          const words = text.trim() ? text.trim().split(/\s+/).length : 0;
          onNotify('success', t(locale, 'ocrCompletedNotice', { words }));
        } catch {
          onNotify('error', t(locale, 'ocrOpticalError'));
        }
      }
    } finally {
      setRunning(false);
    }
  };

  const handleCopy = async () => {
    if (!recognizedText.trim()) return;
    try {
      await navigator.clipboard.writeText(recognizedText);
      onNotify('success', t(locale, 'ocrCopiedNotice'));
    } catch {
      onNotify('info', t(locale, 'ocrCopiedNotice'));
    }
  };

  const handleSendToDocx = () => {
    if (!recognizedText.trim()) return;
    const baseTitle =
      sourceKind === 'image'
        ? uploadedImageName.replace(/\.(png|jpe?g|webp)$/i, '') || 'OCR_Document'
        : activeFile?.name.replace(/\.pdf$/i, '') || 'OCR_Document';
    onSendToDocx({
      title: `${baseTitle} (OCR)`,
      author: activeFile?.metadata.author ?? '',
      content: recognizedText,
      sourceName: baseTitle,
    });
  };

  const handleSaveSearchablePdf = async () => {
    if (!recognizedText.trim()) return;
    const baseTitle =
      sourceKind === 'image'
        ? uploadedImageName.replace(/\.(png|jpe?g|webp)$/i, '') || 'OCR_Scan'
        : activeFile?.name.replace(/\.pdf$/i, '') || 'OCR_Document';
    const built = await buildPdfFromRichDoc({
      title: `${baseTitle} — OCR`,
      author: activeFile?.metadata.author ?? 'PDFCraft OCR',
      content: recognizedText,
    });
    const outName = ensurePdfExtension(`${baseTitle}_ocr`);
    const created = await onSaveSearchablePdf(
      built.bytes,
      outName,
      activeFile?.folderId ?? 'general',
      built.pageCount
    );
    onNotify('success', t(locale, 'ocrSavedPdfNotice', { name: created.name }));
  };

  return (
    <div className="max-w-[1220px] mx-auto px-4 sm:px-6 lg:px-8 py-7 space-y-6">
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        aria-hidden="true"
        onChange={(e) => {
          handleImagePick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      <div className="space-y-1">
        <h1 className="text-[24px] sm:text-[28px] font-bold tracking-tight text-slate-900 dark:text-slate-100">
          {t(locale, 'ocrTitle')}
        </h1>
        <p className="text-[14.5px] text-slate-600 dark:text-slate-400 max-w-2xl">
          {t(locale, 'ocrLead')}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: OCR Configuration */}
        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
          {/* Source mode switcher */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setSourceKind('pdf')}
              aria-pressed={sourceKind === 'pdf'}
              className={`py-2 px-3 rounded text-[13px] font-medium whitespace-nowrap ${
                sourceKind === 'pdf'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {t(locale, 'ocrSourcePdf')}
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceKind('image');
                setEngineMode('optical');
              }}
              aria-pressed={sourceKind === 'image'}
              className={`py-2 px-3 rounded text-[13px] font-medium whitespace-nowrap ${
                sourceKind === 'image'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {t(locale, 'ocrSourceImage')}
            </button>
          </div>

          {sourceKind === 'pdf' ? (
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="ocr-pdf-select"
                  className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  {t(locale, 'selectDocumentLabel')}
                </label>
                <select
                  id="ocr-pdf-select"
                  value={activeFile?.id ?? ''}
                  onChange={(e) => onSelectFile(e.target.value)}
                  disabled={files.length === 0}
                  className="w-full pl-3 pr-7 py-2 text-[13.5px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-[#C83228] focus:outline-none"
                >
                  {files.map((file) => (
                    <option key={file.id} value={file.id}>
                      {file.name} ({file.pageCount}p)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="ocr-engine-select"
                  className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  {t(locale, 'ocrEngineLabel')}
                </label>
                <select
                  id="ocr-engine-select"
                  value={engineMode}
                  onChange={(e) =>
                    setEngineMode(e.target.value as 'fast' | 'optical')
                  }
                  className="w-full pl-3 pr-7 py-2 text-[13.5px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-[#C83228] focus:outline-none"
                >
                  <option value="fast">{t(locale, 'ocrEngineFastPdf')}</option>
                  <option value="optical">{t(locale, 'ocrEngineOptical')}</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="ocr-scope-select"
                    className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {t(locale, 'colPages')}
                  </label>
                  <select
                    id="ocr-scope-select"
                    value={pageScope}
                    onChange={(e) =>
                      setPageScope(e.target.value as 'all' | 'single')
                    }
                    className="w-full pl-3 pr-7 py-2 text-[13.5px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  >
                    <option value="all">{t(locale, 'ocrPageScopeAll')}</option>
                    <option value="single">{t(locale, 'ocrPageScopeSingle')}</option>
                  </select>
                </div>

                {pageScope === 'single' && (
                  <div>
                    <label
                      htmlFor="ocr-page-num"
                      className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {t(locale, 'ocrPageNumberLabel')}
                    </label>
                    <input
                      id="ocr-page-num"
                      type="number"
                      min={1}
                      max={activeFile?.pageCount ?? 1}
                      value={specificPage}
                      onChange={(e) =>
                        setSpecificPage(Math.max(1, Number(e.target.value) || 1))
                      }
                      className="w-full px-3 py-2 text-[13.5px] font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700"
                    />
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className="w-full px-4 py-6 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 hover:bg-slate-100/70 dark:hover:bg-slate-800/70 flex flex-col items-center gap-2 text-center"
              >
                <ImageIcon className="w-6 h-6 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                <span className="text-[13.5px] font-medium text-slate-800 dark:text-slate-200">
                  {uploadedImageName || t(locale, 'ocrUploadImageLabel')}
                </span>
              </button>

              {uploadedImageUrl && (
                <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden bg-slate-50 dark:bg-slate-800/60 max-h-[180px] flex items-center justify-center">
                  <img
                    src={uploadedImageUrl}
                    alt={uploadedImageName}
                    referrerPolicy="no-referrer"
                    className="max-h-[180px] object-contain"
                  />
                </div>
              )}
            </div>
          )}

          {/* OCR Language Selector (PT-BR, EN-US, KO-KO) */}
          <div>
            <label
              htmlFor="ocr-lang-select"
              className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              {t(locale, 'ocrLanguageLabel')}
            </label>
            <select
              id="ocr-lang-select"
              value={ocrLang}
              onChange={(e) => setOcrLang(e.target.value as OcrLanguageCode)}
              className="w-full pl-3 pr-7 py-2 text-[13.5px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-[#C83228] focus:outline-none"
            >
              <option value="por">Português (PT-BR / por)</option>
              <option value="eng">English (EN-US / eng)</option>
              <option value="kor">한국어 (KO-KO / kor)</option>
            </select>
          </div>

          {running && (
            <div className="space-y-1.5">
              <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-[#C83228] transition-all duration-150"
                  style={{ width: `${Math.max(8, progress)}%` }}
                />
              </div>
              <p className="text-[12px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                {t(locale, 'ocrRunning', { progress })}
              </p>
            </div>
          )}

          <button
            type="button"
            onClick={handleRunOcr}
            disabled={running}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-[#C83228] hover:bg-[#A8251C] disabled:opacity-50 text-white text-[13.5px] font-medium whitespace-nowrap"
          >
            <ScanText className="w-4 h-4" aria-hidden="true" />
            <span>
              {running
                ? t(locale, 'ocrRunning', { progress })
                : t(locale, 'ocrRunAction')}
            </span>
          </button>
        </section>

        {/* Right: Editable Recognized Text Output & Export */}
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <h2 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">
              {t(locale, 'ocrResultHeading')}
            </h2>
            <button
              type="button"
              onClick={handleCopy}
              disabled={!recognizedText.trim()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 text-[12.5px] font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t(locale, 'ocrCopyBtn')}</span>
            </button>
          </div>

          <div className="p-5">
            <textarea
              data-testid="ocr-result-textarea"
              aria-label={t(locale, 'ocrResultHeading')}
              rows={15}
              value={recognizedText}
              onChange={(e) => setRecognizedText(e.target.value)}
              placeholder={t(locale, 'ocrResultPlaceholder')}
              className="w-full px-3.5 py-3 text-[13.5px] leading-relaxed font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#C83228] focus:outline-none"
            />
          </div>

          <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={handleSendToDocx}
              disabled={!recognizedText.trim()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 text-slate-800 dark:text-slate-200 text-[13.5px] font-medium whitespace-nowrap"
            >
              <FileText className="w-4 h-4" aria-hidden="true" />
              <span>{t(locale, 'ocrSendToDocxBtn')}</span>
            </button>

            <button
              type="button"
              onClick={handleSaveSearchablePdf}
              disabled={!recognizedText.trim()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-45 text-white dark:text-slate-900 text-[13.5px] font-medium whitespace-nowrap"
            >
              <FileDown className="w-4 h-4" aria-hidden="true" />
              <span>{t(locale, 'ocrSavePdfBtn')}</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
