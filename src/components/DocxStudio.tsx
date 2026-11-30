import { useMemo, useRef, useState } from 'react';
import {
  Download,
  FileDown,
  FileText,
  FileUp,
  RefreshCw,
} from 'lucide-react';
import type { EditableRichDoc, Locale, ManagedPdfFile, PdfFolder } from '../types/pdf';
import { getFolderDisplayName, t } from '../i18n/translations';
import {
  buildPdfFromRichDoc,
  downloadBlobFile,
  generateDocxBytes,
  parseDocxBytes,
} from '../lib/docxEngine';
import { extractPdfTextPages } from '../lib/pdfTextExtractor';
import { ensurePdfExtension } from '../lib/pdfEngine';

interface DocxStudioProps {
  locale: Locale;
  files: ManagedPdfFile[];
  folders: PdfFolder[];
  docDraft: EditableRichDoc;
  onChangeDocDraft: (next: EditableRichDoc) => void;
  onExportPdfToLibrary: (
    bytes: Uint8Array,
    name: string,
    folderId: string,
    pageCount: number
  ) => Promise<ManagedPdfFile>;
  onNotify: (tone: 'success' | 'error' | 'info', message: string) => void;
}

export function DocxStudio({
  locale,
  files,
  folders,
  docDraft,
  onChangeDocDraft,
  onExportPdfToLibrary,
  onNotify,
}: DocxStudioProps) {
  const [selectedPdfId, setSelectedPdfId] = useState<string>(files[0]?.id ?? '');
  const [targetFolderId, setTargetFolderId] = useState<string>('general');
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activePdfId = files.some((f) => f.id === selectedPdfId)
    ? selectedPdfId
    : files[0]?.id ?? '';

  const counts = useMemo(() => {
    const trimmed = docDraft.content.trim();
    const words = trimmed ? trimmed.split(/\s+/).length : 0;
    return { words, chars: docDraft.content.length };
  }, [docDraft.content]);

  const handleImportDocFile = async (rawFile: File | undefined) => {
    if (!rawFile) return;
    setBusy(true);
    try {
      const lower = rawFile.name.toLowerCase();
      if (lower.endsWith('.docx')) {
        const bytes = new Uint8Array(await rawFile.arrayBuffer());
        const parsed = await parseDocxBytes(bytes, rawFile.name);
        onChangeDocDraft(parsed);
        onNotify('success', t(locale, 'docxImportedSuccess', { name: rawFile.name }));
      } else if (lower.endsWith('.txt') || lower.endsWith('.md')) {
        const text = await rawFile.text();
        onChangeDocDraft({
          title: rawFile.name.replace(/\.(txt|md)$/i, ''),
          author: '',
          content: text,
          sourceName: rawFile.name,
        });
        onNotify('success', t(locale, 'docxImportedSuccess', { name: rawFile.name }));
      } else {
        onNotify('error', t(locale, 'docxImportedError', { name: rawFile.name }));
      }
    } catch {
      onNotify('error', t(locale, 'docxImportedError', { name: rawFile.name }));
    } finally {
      setBusy(false);
    }
  };

  const handleExtractFromPdf = async () => {
    const pdfFile = files.find((f) => f.id === activePdfId);
    if (!pdfFile) return;
    setBusy(true);
    try {
      const pages = await extractPdfTextPages(pdfFile.bytes);
      const assembled = pages
        .map((p) => `## Page ${p.pageNumber}\n${p.text}`)
        .join('\n\n');
      onChangeDocDraft({
        title: pdfFile.metadata.title || pdfFile.name.replace(/\.pdf$/i, ''),
        author: pdfFile.metadata.author || '',
        content: assembled,
        sourceName: pdfFile.name,
      });
      onNotify(
        'success',
        t(locale, 'docxExtractedSuccess', {
          name: pdfFile.name,
          pages: pages.length,
        })
      );
    } finally {
      setBusy(false);
    }
  };

  const handleExportPdf = async () => {
    if (!docDraft.title.trim() && !docDraft.content.trim()) {
      onNotify('error', t(locale, 'docxEmptyBodyError'));
      return;
    }
    setBusy(true);
    try {
      const built = await buildPdfFromRichDoc(docDraft);
      const fileName = ensurePdfExtension(docDraft.title || 'Converted_Document');
      const created = await onExportPdfToLibrary(
        built.bytes,
        fileName,
        targetFolderId,
        built.pageCount
      );
      onNotify(
        'success',
        t(locale, 'docxExportedPdfSuccess', {
          name: created.name,
          pages: created.pageCount,
        })
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadDocx = async () => {
    if (!docDraft.title.trim() && !docDraft.content.trim()) {
      onNotify('error', t(locale, 'docxEmptyBodyError'));
      return;
    }
    setBusy(true);
    try {
      const docxBytes = await generateDocxBytes(docDraft);
      const safeBase = (docDraft.title.trim() || 'Document').replace(
        /[/\\:*?"<>|]/g,
        '_'
      );
      const filename = safeBase.toLowerCase().endsWith('.docx')
        ? safeBase
        : `${safeBase}.docx`;
      downloadBlobFile(
        docxBytes,
        filename,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      onNotify('success', t(locale, 'docxExportedWordSuccess', { name: filename }));
    } finally {
      setBusy(false);
    }
  };

  const appendSnippet = (prefix: string) => {
    const spacer = docDraft.content && !docDraft.content.endsWith('\n') ? '\n' : '';
    onChangeDocDraft({
      ...docDraft,
      content: `${docDraft.content}${spacer}${prefix}`,
    });
  };

  return (
    <div className="max-w-[1220px] mx-auto px-4 sm:px-6 lg:px-8 py-7 space-y-6">
      <input
        ref={fileInputRef}
        type="file"
        accept=".docx,.txt,.md,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        className="hidden"
        aria-hidden="true"
        onChange={(e) => {
          handleImportDocFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      <div className="space-y-1">
        <h1 className="text-[24px] sm:text-[28px] font-bold tracking-tight text-slate-900">
          {t(locale, 'docxTitle')}
        </h1>
        <p className="text-[14.5px] text-slate-600 max-w-2xl">
          {t(locale, 'docxLead')}
        </p>
      </div>

      {/* Source Bridges: Import DOCX or Convert Library PDF */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-[15px] font-semibold text-slate-900">
              {t(locale, 'docxImportLabel')}
            </h2>
            <p className="text-[13px] text-slate-500">
              .docx · .txt · .md
            </p>
          </div>
          <div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-[13.5px] font-medium whitespace-nowrap"
            >
              <FileUp className="w-4 h-4 text-[#C83228]" aria-hidden="true" />
              <span>{t(locale, 'docxImportLabel')}</span>
            </button>
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <h2 className="text-[15px] font-semibold text-slate-900">
            {t(locale, 'docxFromPdfLabel')}
          </h2>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <label className="sr-only" htmlFor="docx-source-pdf">
              {t(locale, 'docxFromPdfLabel')}
            </label>
            <select
              id="docx-source-pdf"
              value={activePdfId}
              onChange={(e) => setSelectedPdfId(e.target.value)}
              disabled={files.length === 0}
              className="flex-1 min-w-0 w-full pl-3 pr-7 py-2 text-[13.5px] rounded-md border border-slate-300 bg-white text-slate-900 focus:border-[#C83228] focus:outline-none"
            >
              {files.map((file) => (
                <option key={file.id} value={file.id}>
                  {file.name} ({file.pageCount}p)
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleExtractFromPdf}
              disabled={busy || files.length === 0}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white text-[13.5px] font-medium whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              <span>{t(locale, 'docxExtractBtn')}</span>
            </button>
          </div>
        </section>
      </div>

      {/* Structured Document Editor */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="p-5 border-b border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2">
            <label
              htmlFor="docx-title-input"
              className="block text-[12.5px] font-medium text-slate-700 mb-1"
            >
              {t(locale, 'docxDocTitle')}
            </label>
            <input
              id="docx-title-input"
              type="text"
              value={docDraft.title}
              onChange={(e) =>
                onChangeDocDraft({ ...docDraft, title: e.target.value })
              }
              className="w-full px-3 py-2 text-[14px] font-medium rounded-md border border-slate-300 bg-white text-slate-900 focus:border-[#C83228] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="docx-author-input"
              className="block text-[12.5px] font-medium text-slate-700 mb-1"
            >
              {t(locale, 'docxDocAuthor')}
            </label>
            <input
              id="docx-author-input"
              type="text"
              value={docDraft.author}
              onChange={(e) =>
                onChangeDocDraft({ ...docDraft, author: e.target.value })
              }
              className="w-full px-3 py-2 text-[14px] rounded-md border border-slate-300 bg-white text-slate-900 focus:border-[#C83228] focus:outline-none"
            />
          </div>
        </div>

        {/* Formatting micro-bar */}
        <div className="px-5 py-2.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => appendSnippet('# ')}
              className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 text-[12px] font-medium text-slate-700 whitespace-nowrap"
            >
              {t(locale, 'docxInsertH1')}
            </button>
            <button
              type="button"
              onClick={() => appendSnippet('## ')}
              className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 text-[12px] font-medium text-slate-700 whitespace-nowrap"
            >
              {t(locale, 'docxInsertH2')}
            </button>
            <button
              type="button"
              onClick={() => appendSnippet('- ')}
              className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 text-[12px] font-medium text-slate-700 whitespace-nowrap"
            >
              {t(locale, 'docxInsertBullet')}
            </button>
          </div>

          <span className="text-[12px] font-mono tabular-nums text-slate-500">
            {t(locale, 'docxWordsCount', {
              words: counts.words,
              chars: counts.chars,
            })}
          </span>
        </div>

        <div className="p-5">
          <label className="sr-only" htmlFor="docx-body-textarea">
            {t(locale, 'docxDocBody')}
          </label>
          <textarea
            id="docx-body-textarea"
            data-testid="docx-body-textarea"
            rows={14}
            value={docDraft.content}
            onChange={(e) =>
              onChangeDocDraft({ ...docDraft, content: e.target.value })
            }
            placeholder={t(locale, 'docxDocPlaceholder')}
            className="w-full px-3.5 py-3 text-[14px] leading-relaxed rounded-md border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:border-[#C83228] focus:outline-none font-sans"
          />
        </div>

        {/* Export bar */}
        <div className="px-5 py-4 border-t border-slate-200 bg-slate-50/70 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <FileText className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
            <label
              htmlFor="docx-folder-select"
              className="text-[12.5px] font-medium text-slate-600 whitespace-nowrap"
            >
              {t(locale, 'mergeOutputFolderLabel')}
            </label>
            <select
              id="docx-folder-select"
              value={targetFolderId}
              onChange={(e) => setTargetFolderId(e.target.value)}
              className="pl-2.5 pr-7 py-1.5 text-[13px] rounded-md border border-slate-300 bg-white text-slate-900"
            >
              {folders.map((folder) => (
                <option key={folder.id} value={folder.id}>
                  {getFolderDisplayName(folder, locale)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleDownloadDocx}
              disabled={busy}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-45 text-slate-800 text-[13.5px] font-medium whitespace-nowrap"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>{t(locale, 'docxExportDocxBtn')}</span>
            </button>

            <button
              type="button"
              onClick={handleExportPdf}
              disabled={busy}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#C83228] hover:bg-[#A8251C] disabled:opacity-45 text-white text-[13.5px] font-medium whitespace-nowrap"
            >
              <FileDown className="w-4 h-4" aria-hidden="true" />
              <span>{t(locale, 'docxExportPdfBtn')}</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
