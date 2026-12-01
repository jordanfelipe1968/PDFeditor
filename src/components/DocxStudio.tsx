import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent as ReactClipboardEvent,
} from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Download,
  Eraser,
  FileDown,
  FilePlus,
  FileText,
  FileUp,
  Highlighter,
  Image as ImageIcon,
  Italic,
  List,
  ListOrdered,
  Minus,
  Palette,
  Redo2,
  RefreshCw,
  ScissorsLineDashed,
  Strikethrough,
  Table as TableIcon,
  Underline,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  DocPageMarginPreset,
  EditableRichDoc,
  Locale,
  ManagedPdfFile,
  PdfFolder,
} from '../types/pdf';
import { getFolderDisplayName, t } from '../i18n/translations';
import {
  buildPdfFromRichDoc,
  downloadBlobFile,
  generateDocxBytes,
  htmlToPlainText,
  parseDocxBytes,
  sanitizeRichDocHtml,
  structuredTextToHtml,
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

const TEXT_COLORS = ['#0F172A', '#C83228', '#1D4ED8', '#15803D', '#B45309', '#64748B'];
const HIGHLIGHT_COLORS = ['transparent', '#FEF08A', '#BBF7D0', '#BAE6FD', '#FECDD3'];

const FONT_SIZE_OPTIONS: { label: string; execSize: string }[] = [
  { label: '10 pt', execSize: '2' },
  { label: '12 pt', execSize: '3' },
  { label: '14 pt', execSize: '4' },
  { label: '18 pt', execSize: '5' },
  { label: '24 pt', execSize: '6' },
];

function convertImageBlobToSafePngDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.onload = () => {
      const rawUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawUrl) {
        reject(new Error('Empty image data'));
        return;
      }
      if (/^data:image\/(png|jpe?g);base64,/i.test(rawUrl)) {
        resolve(rawUrl);
        return;
      }
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, img.naturalWidth || 400);
        canvas.height = Math.max(1, img.naturalHeight || 260);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = () => reject(new Error('Invalid image'));
      img.src = rawUrl;
    };
    reader.readAsDataURL(blob);
  });
}

function buildTableHtml(rows: number, cols: number, locale: Locale): string {
  const headerLabel =
    locale === 'pt-BR' ? 'Coluna' : locale === 'ko-KO' ? '열' : 'Column';
  const cellLabel =
    locale === 'pt-BR' ? 'Texto' : locale === 'ko-KO' ? '내용' : 'Cell';

  const headCells = Array.from(
    { length: cols },
    (_, c) => `<th>${headerLabel} ${c + 1}</th>`
  ).join('');
  const bodyRows = Array.from({ length: Math.max(1, rows - 1) }, () => {
    const tds = Array.from({ length: cols }, () => `<td>${cellLabel}</td>`).join('');
    return `<tr>${tds}</tr>`;
  }).join('');

  return `<table><thead><tr>${headCells}</tr></thead><tbody>${bodyRows}</tbody></table><p><br /></p>`;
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
  const [zoom, setZoom] = useState<number>(1);
  const [tablePopoverOpen, setTablePopoverOpen] = useState(false);
  const [tableRows, setTableRows] = useState(3);
  const [tableCols, setTableCols] = useState(3);
  const [colorPopover, setColorPopover] = useState<'text' | 'highlight' | null>(null);
  const [activeBlockTag, setActiveBlockTag] = useState('P');
  const [activeFontFamily, setActiveFontFamily] = useState('Inter, Arial, sans-serif');
  const [activeFontSize, setActiveFontSize] = useState('3');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const editorRef = useRef<HTMLDivElement | null>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const lastCommittedHtmlRef = useRef<string>('');

  const margins: DocPageMarginPreset = docDraft.pageMargins ?? 'normal';

  const activePdfId = files.some((f) => f.id === selectedPdfId)
    ? selectedPdfId
    : files[0]?.id ?? '';

  // Sync external updates (DOCX import, PDF extraction, OCR send) into the A4 editor DOM
  const resolvedInitialHtml = useMemo(() => {
    if (docDraft.html !== undefined) {
      return sanitizeRichDocHtml(docDraft.html);
    }
    if (docDraft.content.trim()) {
      return structuredTextToHtml(docDraft.content);
    }
    return '';
  }, [docDraft.html, docDraft.content]);

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (resolvedInitialHtml !== lastCommittedHtmlRef.current) {
      el.innerHTML = resolvedInitialHtml;
      lastCommittedHtmlRef.current = resolvedInitialHtml;
    }
  }, [resolvedInitialHtml]);

  const counts = useMemo(() => {
    const plain = docDraft.content.trim();
    const words = plain ? plain.split(/\s+/).length : 0;
    const htmlSource = docDraft.html ?? '';
    const explicitBreaks = (htmlSource.match(/data-page-break="true"/gi) ?? []).length;
    const estPages = Math.max(1, explicitBreaks + Math.ceil(Math.max(1, words) / 420));
    return { words, chars: docDraft.content.length, estPages };
  }, [docDraft.content, docDraft.html]);

  const saveSelection = () => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (editorRef.current?.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
    }
  };

  const restoreSelection = () => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (!sel) return;
    if (savedRangeRef.current) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    } else {
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }
  };

  const syncFromEditorDom = () => {
    const el = editorRef.current;
    if (!el) return;
    const safeHtml = sanitizeRichDocHtml(el.innerHTML);
    lastCommittedHtmlRef.current = safeHtml;
    const plain = htmlToPlainText(safeHtml);
    onChangeDocDraft({
      ...docDraft,
      html: safeHtml,
      content: plain,
    });
  };

  const runExecCommand = (command: string, value?: string) => {
    restoreSelection();
    document.execCommand(command, false, value);
    saveSelection();
    syncFromEditorDom();
  };

  const insertSafeHtmlAtCursor = (rawHtml: string) => {
    const safe = sanitizeRichDocHtml(rawHtml);
    if (!safe) return;
    restoreSelection();
    document.execCommand('insertHTML', false, safe);
    saveSelection();
    syncFromEditorDom();
  };

  const handleApplyBlockStyle = (tag: string) => {
    setActiveBlockTag(tag);
    runExecCommand('formatBlock', tag);
  };

  const handleApplyFontFamily = (face: string) => {
    setActiveFontFamily(face);
    runExecCommand('fontName', face);
  };

  const handleApplyFontSize = (sizeVal: string) => {
    setActiveFontSize(sizeVal);
    runExecCommand('fontSize', sizeVal);
  };

  const handleInsertTable = () => {
    const html = buildTableHtml(tableRows, tableCols, locale);
    insertSafeHtmlAtCursor(html);
    setTablePopoverOpen(false);
  };

  const handleInsertImageFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await convertImageBlobToSafePngDataUrl(file);
      insertSafeHtmlAtCursor(
        `<img src="${dataUrl}" alt="Document image" style="max-width: 100%; width: 420px;" /><p><br /></p>`
      );
      onNotify('success', t(locale, 'wordImageInserted'));
    } catch {
      onNotify('error', t(locale, 'docxImportedError', { name: file.name }));
    }
  };

  const handleEditorPaste = async (e: ReactClipboardEvent<HTMLDivElement>) => {
    const items = e.clipboardData?.items;
    if (items) {
      for (let i = 0; i < items.length; i += 1) {
        if (items[i].type.startsWith('image/')) {
          const blob = items[i].getAsFile();
          if (blob) {
            e.preventDefault();
            try {
              const dataUrl = await convertImageBlobToSafePngDataUrl(blob);
              insertSafeHtmlAtCursor(
                `<img src="${dataUrl}" alt="Pasted image" style="max-width: 100%; width: 420px;" /><p><br /></p>`
              );
              onNotify('success', t(locale, 'wordImageInserted'));
            } catch {
              // Ignore undecodable clipboard image
            }
            return;
          }
        }
      }
    }

    const rawHtml = e.clipboardData?.getData('text/html');
    if (rawHtml) {
      e.preventDefault();
      insertSafeHtmlAtCursor(rawHtml);
    }
  };

  const handleImportDocFile = async (rawFile: File | undefined) => {
    if (!rawFile) return;
    setBusy(true);
    try {
      const lower = rawFile.name.toLowerCase();
      if (lower.endsWith('.docx')) {
        const bytes = new Uint8Array(await rawFile.arrayBuffer());
        const parsed = await parseDocxBytes(bytes, rawFile.name);
        lastCommittedHtmlRef.current = '';
        onChangeDocDraft(parsed);
        onNotify('success', t(locale, 'docxImportedSuccess', { name: rawFile.name }));
      } else if (lower.endsWith('.txt') || lower.endsWith('.md')) {
        const text = await rawFile.text();
        const html = structuredTextToHtml(text);
        lastCommittedHtmlRef.current = '';
        onChangeDocDraft({
          title: rawFile.name.replace(/\.(txt|md)$/i, ''),
          author: '',
          content: text,
          html,
          pageMargins: margins,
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
      const html = structuredTextToHtml(assembled);
      lastCommittedHtmlRef.current = '';
      onChangeDocDraft({
        title: pdfFile.metadata.title || pdfFile.name.replace(/\.pdf$/i, ''),
        author: pdfFile.metadata.author || '',
        content: assembled,
        html,
        pageMargins: margins,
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
    const currentHtml = editorRef.current
      ? sanitizeRichDocHtml(editorRef.current.innerHTML)
      : docDraft.html ?? '';
    const currentPlain = htmlToPlainText(currentHtml) || docDraft.content;
    if (!docDraft.title.trim() && !currentPlain.trim() && !currentHtml.includes('<img')) {
      onNotify('error', t(locale, 'docxEmptyBodyError'));
      return;
    }
    setBusy(true);
    try {
      const built = await buildPdfFromRichDoc({
        ...docDraft,
        html: currentHtml,
        content: currentPlain,
        pageMargins: margins,
      });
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
    const currentHtml = editorRef.current
      ? sanitizeRichDocHtml(editorRef.current.innerHTML)
      : docDraft.html ?? '';
    const currentPlain = htmlToPlainText(currentHtml) || docDraft.content;
    if (!docDraft.title.trim() && !currentPlain.trim() && !currentHtml.includes('<img')) {
      onNotify('error', t(locale, 'docxEmptyBodyError'));
      return;
    }
    setBusy(true);
    try {
      const docxBytes = await generateDocxBytes({
        ...docDraft,
        html: currentHtml,
        content: currentPlain,
        pageMargins: margins,
      });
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

  const handleClearSheet = () => {
    lastCommittedHtmlRef.current = '';
    if (editorRef.current) editorRef.current.innerHTML = '';
    onChangeDocDraft({
      ...docDraft,
      content: '',
      html: '',
    });
  };

  const paperPaddingClass =
    margins === 'narrow'
      ? 'px-8 sm:px-10 py-9'
      : margins === 'wide'
      ? 'px-12 sm:px-24 py-16'
      : 'px-10 sm:px-16 py-14';

  const rulerMarks = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20];

  return (
    <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      {/* Hidden File Inputs */}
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
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        aria-hidden="true"
        onChange={(e) => {
          handleInsertImageFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {/* Top Header + Quick Bridges */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-[24px] sm:text-[28px] font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {t(locale, 'docxTitle')}
          </h1>
          <p className="text-[14px] text-slate-600 dark:text-slate-400 max-w-2xl">
            {t(locale, 'docxLead')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="docx-import-btn"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-[13px] font-medium whitespace-nowrap"
          >
            <FileUp className="w-4 h-4 text-[#C83228] dark:text-red-400" aria-hidden="true" />
            <span>{t(locale, 'docxImportLabel')}</span>
          </button>

          <div className="inline-flex items-center rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden">
            <label className="sr-only" htmlFor="docx-source-pdf">
              {t(locale, 'docxFromPdfLabel')}
            </label>
            <select
              id="docx-source-pdf"
              value={activePdfId}
              onChange={(e) => setSelectedPdfId(e.target.value)}
              disabled={files.length === 0}
              className="pl-2.5 pr-6 py-2 text-[13px] bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none max-w-[190px]"
            >
              {files.map((file) => (
                <option key={file.id} value={file.id}>
                  {file.name} ({file.pageCount}p)
                </option>
              ))}
            </select>
            <button
              type="button"
              data-testid="docx-extract-pdf-btn"
              onClick={handleExtractFromPdf}
              disabled={busy || files.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-45 text-white dark:text-slate-900 text-[12.5px] font-medium whitespace-nowrap border-l border-slate-800"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t(locale, 'docxExtractBtn')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main ONLYOFFICE / Word-style Document Editor Shell */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden shadow-xs">
        {/* Document Metadata & Export Strip */}
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 flex-1">
            <div className="sm:col-span-2">
              <label className="sr-only" htmlFor="docx-title-input">
                {t(locale, 'docxDocTitle')}
              </label>
              <input
                id="docx-title-input"
                type="text"
                value={docDraft.title}
                placeholder={t(locale, 'docxDocTitle')}
                onChange={(e) =>
                  onChangeDocDraft({ ...docDraft, title: e.target.value })
                }
                className="w-full px-3 py-1.5 text-[14px] font-semibold rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-[#C83228] focus:outline-none"
              />
            </div>

            <div>
              <label className="sr-only" htmlFor="docx-author-input">
                {t(locale, 'docxDocAuthor')}
              </label>
              <input
                id="docx-author-input"
                type="text"
                value={docDraft.author}
                placeholder={t(locale, 'docxDocAuthor')}
                onChange={(e) =>
                  onChangeDocDraft({ ...docDraft, author: e.target.value })
                }
                className="w-full px-3 py-1.5 text-[13.5px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 focus:border-[#C83228] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" aria-hidden="true" />
              <label className="sr-only" htmlFor="docx-folder-select">
                {t(locale, 'mergeOutputFolderLabel')}
              </label>
              <select
                id="docx-folder-select"
                value={targetFolderId}
                onChange={(e) => setTargetFolderId(e.target.value)}
                className="pl-2 pr-6 py-1.5 text-[12.5px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
              >
                {folders.map((folder) => (
                  <option key={folder.id} value={folder.id}>
                    {getFolderDisplayName(folder, locale)}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              data-testid="docx-download-word-btn"
              onClick={handleDownloadDocx}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 text-slate-800 dark:text-slate-200 text-[13px] font-medium whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t(locale, 'docxExportDocxBtn')}</span>
            </button>

            <button
              type="button"
              data-testid="docx-export-pdf-btn"
              onClick={handleExportPdf}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#C83228] hover:bg-[#A8251C] disabled:opacity-45 text-white text-[13px] font-medium whitespace-nowrap"
            >
              <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t(locale, 'docxExportPdfBtn')}</span>
            </button>
          </div>
        </div>

        {/* ONLYOFFICE / Word-style Formatting Ribbon */}
        <div
          data-testid="word-ribbon"
          className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex flex-wrap items-center gap-1.5 relative"
        >
          {/* Undo / Redo */}
          <div className="inline-flex items-center gap-0.5 pr-2 border-r border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runExecCommand('undo')}
              aria-label={t(locale, 'editorUndo')}
              title={t(locale, 'editorUndo')}
              className="p-1.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300"
            >
              <Undo2 className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runExecCommand('redo')}
              aria-label={t(locale, 'editorRedo')}
              title={t(locale, 'editorRedo')}
              className="p-1.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300"
            >
              <Redo2 className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Paragraph Style + Font Family + Size */}
          <div className="inline-flex flex-wrap items-center gap-1.5 pr-2 border-r border-slate-200 dark:border-slate-800">
            <label className="sr-only" htmlFor="word-block-style">
              {t(locale, 'wordStyleNormal')}
            </label>
            <select
              id="word-block-style"
              data-testid="word-block-style"
              value={activeBlockTag}
              onChange={(e) => handleApplyBlockStyle(e.target.value)}
              className="pl-2 pr-6 py-1 text-[12.5px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 focus:border-[#C83228] focus:outline-none"
            >
              <option value="P">{t(locale, 'wordStyleNormal')}</option>
              <option value="H1">{t(locale, 'wordStyleH1')}</option>
              <option value="H2">{t(locale, 'wordStyleH2')}</option>
              <option value="H3">{t(locale, 'wordStyleH3')}</option>
            </select>

            <label className="sr-only" htmlFor="word-font-family">
              {t(locale, 'wordFontSans')}
            </label>
            <select
              id="word-font-family"
              data-testid="word-font-family"
              value={activeFontFamily}
              onChange={(e) => handleApplyFontFamily(e.target.value)}
              className="pl-2 pr-6 py-1 text-[12.5px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 focus:border-[#C83228] focus:outline-none"
            >
              <option value="Inter, Arial, sans-serif">{t(locale, 'wordFontSans')}</option>
              <option value="Georgia, 'Times New Roman', serif">
                {t(locale, 'wordFontSerif')}
              </option>
              <option value="'IBM Plex Mono', 'Courier New', monospace">
                {t(locale, 'wordFontMono')}
              </option>
            </select>

            <label className="sr-only" htmlFor="word-font-size">
              {t(locale, 'editorFontSize')}
            </label>
            <select
              id="word-font-size"
              data-testid="word-font-size"
              value={activeFontSize}
              onChange={(e) => handleApplyFontSize(e.target.value)}
              className="pl-2 pr-5 py-1 text-[12.5px] font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 focus:border-[#C83228] focus:outline-none"
            >
              {FONT_SIZE_OPTIONS.map((opt) => (
                <option key={opt.execSize} value={opt.execSize}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Inline Character Formatting */}
          <div className="inline-flex items-center gap-0.5 pr-2 border-r border-slate-200 dark:border-slate-800">
            <button
              type="button"
              data-testid="word-btn-bold"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runExecCommand('bold')}
              aria-label={t(locale, 'wordBold')}
              title={t(locale, 'wordBold')}
              className="p-1.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200"
            >
              <Bold className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="word-btn-italic"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runExecCommand('italic')}
              aria-label={t(locale, 'wordItalic')}
              title={t(locale, 'wordItalic')}
              className="p-1.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200"
            >
              <Italic className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="word-btn-underline"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runExecCommand('underline')}
              aria-label={t(locale, 'wordUnderline')}
              title={t(locale, 'wordUnderline')}
              className="p-1.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200"
            >
              <Underline className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="word-btn-strike"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runExecCommand('strikeThrough')}
              aria-label={t(locale, 'wordStrike')}
              title={t(locale, 'wordStrike')}
              className="p-1.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200"
            >
              <Strikethrough className="w-4 h-4" aria-hidden="true" />
            </button>

            {/* Text Color Popover */}
            <div className="relative">
              <button
                type="button"
                data-testid="word-btn-color"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setTablePopoverOpen(false);
                  setColorPopover((c) => (c === 'text' ? null : 'text'));
                }}
                aria-label={t(locale, 'wordTextColor')}
                title={t(locale, 'wordTextColor')}
                className={`p-1.5 rounded text-slate-800 dark:text-slate-200 ${
                  colorPopover === 'text' ? 'bg-slate-200 dark:bg-slate-800' : 'hover:bg-slate-200/70 dark:hover:bg-slate-700'
                }`}
              >
                <Palette className="w-4 h-4 text-[#C83228] dark:text-red-400" aria-hidden="true" />
              </button>
              {colorPopover === 'text' && (
                <div className="absolute left-0 top-full mt-1 z-30 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md shadow-lg p-2 flex items-center gap-1.5">
                  {TEXT_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        runExecCommand('foreColor', hex);
                        setColorPopover(null);
                      }}
                      aria-label={`${t(locale, 'wordTextColor')} ${hex}`}
                      style={{ backgroundColor: hex }}
                      className="w-5 h-5 rounded-full border border-slate-300 dark:border-slate-700 hover:scale-110 transition-transform"
                    />
                  ))}
                </div>
              )}
            </div>

            {/* Highlight Color Popover */}
            <div className="relative">
              <button
                type="button"
                data-testid="word-btn-highlight"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setTablePopoverOpen(false);
                  setColorPopover((c) => (c === 'highlight' ? null : 'highlight'));
                }}
                aria-label={t(locale, 'wordHighlightColor')}
                title={t(locale, 'wordHighlightColor')}
                className={`p-1.5 rounded text-slate-800 dark:text-slate-200 ${
                  colorPopover === 'highlight' ? 'bg-slate-200 dark:bg-slate-800' : 'hover:bg-slate-200/70 dark:hover:bg-slate-700'
                }`}
              >
                <Highlighter className="w-4 h-4 text-amber-600" aria-hidden="true" />
              </button>
              {colorPopover === 'highlight' && (
                <div className="absolute left-0 top-full mt-1 z-30 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md shadow-lg p-2 flex items-center gap-1.5">
                  {HIGHLIGHT_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        runExecCommand('hiliteColor', hex);
                        setColorPopover(null);
                      }}
                      aria-label={`${t(locale, 'wordHighlightColor')} ${hex}`}
                      style={{
                        backgroundColor: hex === 'transparent' ? '#FFFFFF' : hex,
                      }}
                      className="w-5 h-5 rounded-full border border-slate-300 dark:border-slate-700 hover:scale-110 transition-transform relative overflow-hidden"
                    >
                      {hex === 'transparent' && (
                        <span className="block w-full h-[1.5px] bg-[#C83228] -rotate-45" />
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runExecCommand('removeFormat')}
              aria-label={t(locale, 'wordClearFormat')}
              title={t(locale, 'wordClearFormat')}
              className="p-1.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-400"
            >
              <Eraser className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Alignment & Lists */}
          <div className="inline-flex items-center gap-0.5 pr-2 border-r border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runExecCommand('justifyLeft')}
              aria-label={t(locale, 'wordAlignLeft')}
              title={t(locale, 'wordAlignLeft')}
              className="p-1.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300"
            >
              <AlignLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runExecCommand('justifyCenter')}
              aria-label={t(locale, 'wordAlignCenter')}
              title={t(locale, 'wordAlignCenter')}
              className="p-1.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300"
            >
              <AlignCenter className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runExecCommand('justifyRight')}
              aria-label={t(locale, 'wordAlignRight')}
              title={t(locale, 'wordAlignRight')}
              className="p-1.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300"
            >
              <AlignRight className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runExecCommand('justifyFull')}
              aria-label={t(locale, 'wordAlignJustify')}
              title={t(locale, 'wordAlignJustify')}
              className="p-1.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300"
            >
              <AlignJustify className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="word-btn-ul"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runExecCommand('insertUnorderedList')}
              aria-label={t(locale, 'wordBulletList')}
              title={t(locale, 'wordBulletList')}
              className="p-1.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300"
            >
              <List className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="word-btn-ol"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runExecCommand('insertOrderedList')}
              aria-label={t(locale, 'wordNumberedList')}
              title={t(locale, 'wordNumberedList')}
              className="p-1.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300"
            >
              <ListOrdered className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Insert Group: Table, Image, Divider, Page Break */}
          <div className="inline-flex items-center gap-1 pr-2 border-r border-slate-200 dark:border-slate-800 relative">
            <div className="relative">
              <button
                type="button"
                data-testid="word-btn-table"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setColorPopover(null);
                  setTablePopoverOpen((v) => !v);
                }}
                aria-label={t(locale, 'wordInsertTable')}
                title={t(locale, 'wordInsertTable')}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[12px] font-medium whitespace-nowrap ${
                  tablePopoverOpen
                    ? 'bg-[#FDF2F2] dark:bg-red-950/35 text-[#C83228] dark:text-red-400 border border-[#C83228]'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700 border border-transparent'
                }`}
              >
                <TableIcon className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">{t(locale, 'wordInsertTable')}</span>
              </button>

              {tablePopoverOpen && (
                <div
                  data-testid="word-table-popover"
                  className="absolute left-0 top-full mt-1 z-30 w-56 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md shadow-lg p-3 space-y-2.5"
                >
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label
                        htmlFor="word-table-rows"
                        className="block text-[11.5px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                      >
                        {t(locale, 'wordTableRows')}
                      </label>
                      <input
                        id="word-table-rows"
                        type="number"
                        min={2}
                        max={12}
                        value={tableRows}
                        onChange={(e) =>
                          setTableRows(Math.max(2, Math.min(12, Number(e.target.value) || 3)))
                        }
                        className="w-full px-2 py-1 text-[12.5px] font-mono rounded border border-slate-300 dark:border-slate-700"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="word-table-cols"
                        className="block text-[11.5px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                      >
                        {t(locale, 'wordTableCols')}
                      </label>
                      <input
                        id="word-table-cols"
                        type="number"
                        min={1}
                        max={8}
                        value={tableCols}
                        onChange={(e) =>
                          setTableCols(Math.max(1, Math.min(8, Number(e.target.value) || 3)))
                        }
                        className="w-full px-2 py-1 text-[12.5px] font-mono rounded border border-slate-300 dark:border-slate-700"
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid="word-table-confirm-btn"
                    onClick={handleInsertTable}
                    className="w-full px-3 py-1.5 rounded bg-[#C83228] hover:bg-[#A8251C] text-white text-[12.5px] font-medium whitespace-nowrap"
                  >
                    {t(locale, 'wordTableConfirm')} ({tableRows}×{tableCols})
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              data-testid="word-btn-image"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => imageInputRef.current?.click()}
              aria-label={t(locale, 'wordInsertImage')}
              title={t(locale, 'wordInsertImage')}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[12px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700 whitespace-nowrap"
            >
              <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{t(locale, 'wordInsertImage')}</span>
            </button>

            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertSafeHtmlAtCursor('<hr /><p><br /></p>')}
              aria-label={t(locale, 'wordInsertDivider')}
              title={t(locale, 'wordInsertDivider')}
              className="p-1.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300"
            >
              <Minus className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              data-testid="word-btn-pagebreak"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() =>
                insertSafeHtmlAtCursor('<div data-page-break="true"></div><p><br /></p>')
              }
              aria-label={t(locale, 'wordInsertPageBreak')}
              title={t(locale, 'wordInsertPageBreak')}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[12px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700 whitespace-nowrap"
            >
              <ScissorsLineDashed className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden md:inline">{t(locale, 'wordInsertPageBreak')}</span>
            </button>
          </div>

          {/* Page Margins & Zoom */}
          <div className="inline-flex items-center gap-1.5 ml-auto">
            <label className="sr-only" htmlFor="word-margins-select">
              {t(locale, 'wordMarginsLabel')}
            </label>
            <select
              id="word-margins-select"
              data-testid="word-margins-select"
              value={margins}
              onChange={(e) =>
                onChangeDocDraft({
                  ...docDraft,
                  pageMargins: e.target.value as DocPageMarginPreset,
                })
              }
              className="pl-2 pr-5 py-1 text-[12px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 focus:border-[#C83228] focus:outline-none"
            >
              <option value="normal">
                {t(locale, 'wordMarginsLabel')}: {t(locale, 'wordMarginNormal')}
              </option>
              <option value="narrow">
                {t(locale, 'wordMarginsLabel')}: {t(locale, 'wordMarginNarrow')}
              </option>
              <option value="wide">
                {t(locale, 'wordMarginsLabel')}: {t(locale, 'wordMarginWide')}
              </option>
            </select>

            <div className="inline-flex items-center gap-0.5 border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900 px-1 py-0.5">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.8, Number((z - 0.1).toFixed(2))))}
                aria-label={t(locale, 'viewerZoomOut')}
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400"
              >
                <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <span className="font-mono text-[11.5px] tabular-nums text-slate-600 dark:text-slate-400 w-9 text-center">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(1.2, Number((z + 0.1).toFixed(2))))}
                aria-label={t(locale, 'viewerZoomIn')}
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400"
              >
                <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            <button
              type="button"
              onClick={handleClearSheet}
              title={t(locale, 'wordNewTemplate')}
              aria-label={t(locale, 'wordNewTemplate')}
              className="p-1.5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400"
            >
              <FilePlus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Authentic A4 Paper Stage */}
        <div
          className="bg-[#EAECEF] dark:bg-slate-950 px-4 sm:px-8 py-6 overflow-x-auto min-h-[680px] flex flex-col items-center"
          onClick={() => {
            setColorPopover(null);
            setTablePopoverOpen(false);
          }}
        >
          {/* Scaled A4 Sheet Container */}
          <div
            style={{
              width: `${Math.round(794 * zoom)}px`,
              maxWidth: '100%',
            }}
            className="transition-[width] duration-150"
          >
            {/* Subtle Architectural CM Ruler */}
            <div
              aria-hidden="true"
              className="h-6 bg-white/95 dark:bg-slate-900/95 border border-b-0 border-slate-300 dark:border-slate-700 rounded-t-sm px-6 flex items-end justify-between text-[10px] font-mono text-slate-400 dark:text-slate-500 select-none"
            >
              {rulerMarks.map((cm) => (
                <div key={cm} className="flex flex-col items-center">
                  <span>{cm}</span>
                  <span className="w-[1px] h-1.5 bg-slate-300" />
                </div>
              ))}
            </div>

            {/* Crisp White A4 Page Surface */}
            <div
              data-testid="word-a4-paper"
              className={`bg-white border border-slate-300 dark:border-slate-700 shadow-md min-h-[1040px] ${paperPaddingClass}`}
            >
              <div
                ref={editorRef}
                role="textbox"
                aria-multiline="true"
                aria-label={t(locale, 'docxDocBody')}
                data-testid="docx-wysiwyg-editor"
                contentEditable
                suppressContentEditableWarning
                data-placeholder={t(locale, 'docxDocPlaceholder')}
                onInput={syncFromEditorDom}
                onKeyUp={saveSelection}
                onMouseUp={saveSelection}
                onBlur={saveSelection}
                onPaste={handleEditorPaste}
                className="doc-paper-editor min-h-[920px] focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Bottom A4 Status Strip */}
        <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2 text-[12px] text-slate-500 dark:text-slate-400">
          <span className="font-mono tabular-nums" data-testid="word-a4-status">
            {t(locale, 'wordA4Status', { pages: counts.estPages })}
          </span>
          <span className="font-mono tabular-nums">
            {t(locale, 'docxWordsCount', {
              words: counts.words,
              chars: counts.chars,
            })}
          </span>
        </div>
      </section>
    </div>
  );
}
