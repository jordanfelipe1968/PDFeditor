import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eraser,
  FileSignature,
  FormInput,
  Highlighter,
  Image as ImageIcon,
  Link2,
  MousePointer2,
  Move,
  PenTool,
  Printer,
  Redo2,
  Save,
  Square,
  StickyNote,
  Trash2,
  Type,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  EditorToolMode,
  Locale,
  ManagedPdfFile,
  NormalizedPoint,
  PdfEditorAnnotation,
  ShapeKind,
} from '../types/pdf';
import { t } from '../i18n/translations';
import { renderPdfPageToCanvas } from '../lib/pdfRenderer';
import { commitEditorAnnotations } from '../lib/pdfEditorEngine';
import { ensurePdfExtension } from '../lib/pdfEngine';
import { SignaturePadModal } from './SignaturePadModal';

interface PdfEditorStudioProps {
  locale: Locale;
  files: ManagedPdfFile[];
  activeFileId: string | null;
  onSelectFile: (fileId: string) => void;
  onReplaceFileBytes: (
    fileId: string,
    bytes: Uint8Array,
    pageCount: number
  ) => Promise<void>;
  onCreateEditedCopy: (
    bytes: Uint8Array,
    name: string,
    folderId: string,
    pageCount: number
  ) => Promise<ManagedPdfFile>;
  onDownloadFile: (file: ManagedPdfFile) => void;
  onNotify: (tone: 'success' | 'error' | 'info', message: string) => void;
}

const SWATCH_COLORS = ['#0F172A', '#C83228', '#1D4ED8', '#15803D', '#B45309'];
const HIGHLIGHT_COLORS = ['#FDE047', '#86EFAC', '#FDA4AF', '#93C5FD'];

export function PdfEditorStudio({
  locale,
  files,
  activeFileId,
  onSelectFile,
  onReplaceFileBytes,
  onCreateEditedCopy,
  onDownloadFile,
  onNotify,
}: PdfEditorStudioProps) {
  const activeFile = useMemo(
    () => files.find((f) => f.id === activeFileId) ?? files[0] ?? null,
    [files, activeFileId]
  );

  const [toolTab, setToolTab] = useState<'insert' | 'annotate'>('insert');
  const [tool, setTool] = useState<EditorToolMode>('text');
  const [formSubKind, setFormSubKind] = useState<
    'form-text' | 'form-checkbox' | 'form-dropdown'
  >('form-text');
  const [shapeKind, setShapeKind] = useState<ShapeKind>('rect');
  const [activeColor, setActiveColor] = useState('#0F172A');
  const [strokeWidth, setStrokeWidth] = useState(2.2);
  const [pendingImageUrl, setPendingImageUrl] = useState<string | null>(null);
  const [pendingSignatureUrl, setPendingSignatureUrl] = useState<string | null>(null);
  const [signatureModalOpen, setSignatureModalOpen] = useState(false);

  const [pageNumber, setPageNumber] = useState(1);
  const [zoom, setZoom] = useState(1.0);
  const [canvasBox, setCanvasBox] = useState({ width: 595, height: 842 });
  const [annotations, setAnnotations] = useState<PdfEditorAnnotation[]>([]);
  const [redoStack, setRedoStack] = useState<PdfEditorAnnotation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Interactive drawing / dragging states
  const [draftRect, setDraftRect] = useState<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  } | null>(null);
  const [draftFreehand, setDraftFreehand] = useState<NormalizedPoint[] | null>(null);
  const [draggingItem, setDraggingItem] = useState<{
    id: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  // Reset annotations when switching active file
  useEffect(() => {
    setPageNumber(1);
    setAnnotations([]);
    setRedoStack([]);
    setSelectedId(null);
    setEditingId(null);
  }, [activeFile?.id, activeFile?.updatedAt]);

  // Exit inline editing cleanly when switching tool or page
  useEffect(() => {
    setEditingId(null);
  }, [tool, pageNumber]);

  // Render active PDF page via pdfjs-dist
  useEffect(() => {
    if (!activeFile || !canvasRef.current) return;
    let active = true;
    renderPdfPageToCanvas(activeFile.bytes, pageNumber, canvasRef.current, zoom)
      .then((dims) => {
        if (active) setCanvasBox(dims);
      })
      .catch(() => {
        // Handled cleanly by existing canvas state
      });
    return () => {
      active = false;
    };
  }, [activeFile, pageNumber, zoom]);

  const pageAnnotations = useMemo(
    () => annotations.filter((a) => a.pageNumber === pageNumber),
    [annotations, pageNumber]
  );

  const selectedAnnotation = useMemo(
    () => annotations.find((a) => a.id === selectedId) ?? null,
    [annotations, selectedId]
  );

  const getNormalizedCoords = (e: ReactMouseEvent): NormalizedPoint => {
    const rect = overlayRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) {
      return { x: 0.1, y: 0.1 };
    }
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    return { x, y };
  };

  const updateAnnotation = (
    id: string,
    patch: Partial<PdfEditorAnnotation>
  ) => {
    setAnnotations((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
  };

  const removeAnnotation = (id: string) => {
    setAnnotations((prev) => {
      const removed = prev.find((item) => item.id === id);
      if (removed) {
        setRedoStack((r) => [...r, removed]);
      }
      return prev.filter((item) => item.id !== id);
    });
    if (selectedId === id) setSelectedId(null);
    if (editingId === id) setEditingId(null);
  };

  const handleUndo = () => {
    if (annotations.length === 0) return;
    const last = annotations[annotations.length - 1];
    setAnnotations((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, last]);
    if (selectedId === last.id) setSelectedId(null);
    if (editingId === last.id) setEditingId(null);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const restored = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setAnnotations((prev) => [...prev, restored]);
    setSelectedId(restored.id);
  };

  const handleOverlayMouseDown = (e: ReactMouseEvent) => {
    if (e.target !== overlayRef.current) return;
    const pt = getNormalizedCoords(e);

    // If the user is actively typing inside a box and clicks empty canvas,
    // finish editing cleanly instead of spawning a stray duplicate box.
    if (editingId) {
      setEditingId(null);
      setSelectedId(null);
      return;
    }

    if (tool === 'select') {
      setSelectedId(null);
      return;
    }

    if (tool === 'freehand') {
      setDraftFreehand([pt]);
      return;
    }

    if (tool === 'whiteout' || tool === 'highlight' || tool === 'shape') {
      setDraftRect({ startX: pt.x, startY: pt.y, curX: pt.x, curY: pt.y });
      return;
    }

    // Instant placement tools: text, image, link, form fields, sticky note
    const id = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    let created: PdfEditorAnnotation | null = null;

    if (tool === 'text') {
      created = {
        id,
        pageNumber,
        type: 'text',
        x: Math.min(0.66, pt.x),
        y: Math.min(0.92, pt.y),
        width: 0.34,
        height: 0.05,
        text: '',
        fontSize: 14,
        bold: false,
        color: activeColor,
      };
    } else if (tool === 'image') {
      if (!pendingImageUrl) {
        imageInputRef.current?.click();
        return;
      }
      created = {
        id,
        pageNumber,
        type: 'image',
        x: Math.min(0.7, pt.x),
        y: Math.min(0.8, pt.y),
        width: 0.24,
        height: 0.14,
        imageDataUrl: pendingImageUrl,
      };
    } else if (tool === 'signature') {
      if (!pendingSignatureUrl) {
        setSignatureModalOpen(true);
        return;
      }
      created = {
        id,
        pageNumber,
        type: 'image',
        x: Math.min(0.7, pt.x),
        y: Math.min(0.86, pt.y),
        width: 0.25,
        height: 0.085,
        imageDataUrl: pendingSignatureUrl,
      };
    } else if (tool === 'link') {
      created = {
        id,
        pageNumber,
        type: 'link',
        x: Math.min(0.68, pt.x),
        y: Math.min(0.92, pt.y),
        width: 0.3,
        height: 0.036,
        text: 'https://pdfcraft.app',
        url: 'https://github.com/storytold/pdfcraft',
      };
    } else if (tool === 'note') {
      created = {
        id,
        pageNumber,
        type: 'note',
        x: Math.min(0.72, pt.x),
        y: Math.min(0.86, pt.y),
        width: 0.26,
        height: 0.095,
        text: '',
      };
    } else if (tool === 'form-text') {
      created = {
        id,
        pageNumber,
        type: 'form-text',
        x: Math.min(0.68, pt.x),
        y: Math.min(0.92, pt.y),
        width: 0.3,
        height: 0.04,
        fieldName: `field_${annotations.length + 1}`,
        text: '',
      };
    } else if (tool === 'form-checkbox') {
      created = {
        id,
        pageNumber,
        type: 'form-checkbox',
        x: Math.min(0.94, pt.x),
        y: Math.min(0.94, pt.y),
        width: 0.036,
        height: 0.026,
        fieldName: `check_${annotations.length + 1}`,
        checked: true,
      };
    } else if (tool === 'form-dropdown') {
      created = {
        id,
        pageNumber,
        type: 'form-dropdown',
        x: Math.min(0.68, pt.x),
        y: Math.min(0.92, pt.y),
        width: 0.28,
        height: 0.038,
        fieldName: `select_${annotations.length + 1}`,
        options: ['Option A', 'Option B', 'Option C'],
      };
    }

    if (created) {
      setAnnotations((prev) => [...prev, created!]);
      setRedoStack([]);
      setSelectedId(created.id);
      if (
        created.type === 'text' ||
        created.type === 'note' ||
        created.type === 'form-text'
      ) {
        e.preventDefault();
        setEditingId(created.id);
      }
    }
  };

  const handleOverlayMouseMove = (e: ReactMouseEvent) => {
    const pt = getNormalizedCoords(e);

    if (draggingItem) {
      updateAnnotation(draggingItem.id, {
        x: Math.min(0.95, Math.max(0, pt.x - draggingItem.offsetX)),
        y: Math.min(0.95, Math.max(0, pt.y - draggingItem.offsetY)),
      });
      return;
    }

    if (draftFreehand) {
      setDraftFreehand((prev) => (prev ? [...prev, pt] : [pt]));
      return;
    }

    if (draftRect) {
      setDraftRect((prev) => (prev ? { ...prev, curX: pt.x, curY: pt.y } : null));
    }
  };

  const handleOverlayMouseUp = () => {
    if (draggingItem) {
      setDraggingItem(null);
      return;
    }

    if (draftFreehand) {
      if (draftFreehand.length >= 2) {
        const xs = draftFreehand.map((p) => p.x);
        const ys = draftFreehand.map((p) => p.y);
        const minX = Math.min(...xs);
        const minY = Math.min(...ys);
        const maxX = Math.max(...xs);
        const maxY = Math.max(...ys);
        const id = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        setAnnotations((prev) => [
          ...prev,
          {
            id,
            pageNumber,
            type: 'freehand',
            x: minX,
            y: minY,
            width: Math.max(0.02, maxX - minX),
            height: Math.max(0.02, maxY - minY),
            color: activeColor,
            strokeWidth,
            points: draftFreehand,
          },
        ]);
        setSelectedId(id);
      }
      setDraftFreehand(null);
      return;
    }

    if (draftRect) {
      const x = Math.min(draftRect.startX, draftRect.curX);
      const y = Math.min(draftRect.startY, draftRect.curY);
      const width = Math.max(0.08, Math.abs(draftRect.curX - draftRect.startX));
      const height = Math.max(0.035, Math.abs(draftRect.curY - draftRect.startY));
      const id = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      const created: PdfEditorAnnotation =
        tool === 'whiteout'
          ? { id, pageNumber, type: 'whiteout', x, y, width, height }
          : tool === 'highlight'
          ? {
              id,
              pageNumber,
              type: 'highlight',
              x,
              y,
              width,
              height,
              color: HIGHLIGHT_COLORS.includes(activeColor)
                ? activeColor
                : '#FDE047',
            }
          : {
              id,
              pageNumber,
              type: 'shape',
              x,
              y,
              width,
              height,
              color: activeColor,
              strokeWidth,
              shapeKind,
            };

      setAnnotations((prev) => [...prev, created]);
      setRedoStack([]);
      setSelectedId(id);
      setDraftRect(null);
    }
  };

  const handleImageFileSelected = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPendingImageUrl(reader.result);
        setTool('image');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCommit = async (asCopy: boolean) => {
    if (!activeFile) return;
    if (annotations.length === 0) {
      onNotify('info', t(locale, 'editorNoChanges'));
      return;
    }
    setSaving(true);
    try {
      const result = await commitEditorAnnotations(activeFile.bytes, annotations);
      if (asCopy) {
        const base = activeFile.name.replace(/\.pdf$/i, '');
        const copyName = ensurePdfExtension(`${base}_edited`);
        const created = await onCreateEditedCopy(
          result.bytes,
          copyName,
          activeFile.folderId,
          result.pageCount
        );
        onSelectFile(created.id);
        setAnnotations([]);
        setSelectedId(null);
        onNotify('success', t(locale, 'editorSavedCopy', { name: created.name }));
      } else {
        await onReplaceFileBytes(activeFile.id, result.bytes, result.pageCount);
        setAnnotations([]);
        setSelectedId(null);
        onNotify('success', t(locale, 'editorSaved', { name: activeFile.name }));
      }
    } finally {
      setSaving(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  if (!activeFile) {
    return (
      <div className="max-w-[1220px] mx-auto px-4 sm:px-6 lg:px-8 py-14 text-center">
        <p className="text-[15px] text-slate-600">
          {t(locale, 'noDocumentsAvailable')}
        </p>
      </div>
    );
  }

  const isFormToolActive =
    tool === 'form-text' || tool === 'form-checkbox' || tool === 'form-dropdown';

  return (
    <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg"
        className="hidden"
        aria-hidden="true"
        onChange={(e) => {
          handleImageFileSelected(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {/* Header row */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-[24px] sm:text-[28px] font-bold tracking-tight text-slate-900">
            {t(locale, 'editorTitle')}
          </h1>
          <p className="text-[14px] text-slate-600 max-w-2xl">
            {t(locale, 'editorLead')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label className="sr-only" htmlFor="editor-file-select">
            {t(locale, 'selectDocumentLabel')}
          </label>
          <select
            id="editor-file-select"
            value={activeFile.id}
            onChange={(e) => onSelectFile(e.target.value)}
            className="pl-3 pr-7 py-2 text-[13.5px] font-medium rounded-md border border-slate-300 bg-white text-slate-900 focus:border-[#C83228] focus:outline-none max-w-[260px]"
          >
            {files.map((file) => (
              <option key={file.id} value={file.id}>
                {file.name} ({file.pageCount}p)
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handlePrint}
            aria-label={t(locale, 'editorPrint')}
            title={t(locale, 'editorPrint')}
            className="p-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700"
          >
            <Printer className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onDownloadFile(activeFile)}
            aria-label={t(locale, 'actionDownload')}
            title={t(locale, 'actionDownload')}
            className="p-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => handleCommit(true)}
            disabled={saving || annotations.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-45 text-slate-800 text-[13px] font-medium whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t(locale, 'saveAsCopy')}</span>
          </button>

          <button
            type="button"
            onClick={() => handleCommit(false)}
            disabled={saving || annotations.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#C83228] hover:bg-[#A8251C] disabled:opacity-45 text-white text-[13px] font-medium whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{saving ? t(locale, 'savingChanges') : t(locale, 'saveChanges')}</span>
          </button>
        </div>
      </div>

      {/* Main 3-column PDFescape-inspired workspace: Toolbox | Page Canvas | Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left Toolbox (PDFescape Insert + Annotate grid) */}
        <aside className="xl:col-span-3 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div
            role="tablist"
            className="grid grid-cols-2 border-b border-slate-200 bg-slate-50/70"
          >
            <button
              type="button"
              role="tab"
              aria-selected={toolTab === 'insert'}
              onClick={() => setToolTab('insert')}
              className={`py-2.5 text-[13px] font-semibold transition-colors whitespace-nowrap ${
                toolTab === 'insert'
                  ? 'bg-white text-[#C83228] border-b-2 border-[#C83228]'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t(locale, 'editorTabInsert')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={toolTab === 'annotate'}
              onClick={() => setToolTab('annotate')}
              className={`py-2.5 text-[13px] font-semibold transition-colors whitespace-nowrap ${
                toolTab === 'annotate'
                  ? 'bg-white text-[#C83228] border-b-2 border-[#C83228]'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t(locale, 'editorTabAnnotate')}
            </button>
          </div>

          <div className="p-3.5 space-y-3">
            {/* Pointer / Select toggle */}
            <button
              type="button"
              onClick={() => setTool('select')}
              aria-pressed={tool === 'select'}
              className={`w-full flex items-center justify-center gap-2 py-2 px-3 rounded-md border text-[13px] font-medium transition-colors whitespace-nowrap ${
                tool === 'select'
                  ? 'border-[#C83228] bg-[#FDF2F2] text-[#C83228]'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <MousePointer2 className="w-4 h-4" aria-hidden="true" />
              <span>{t(locale, 'toolSelect')}</span>
            </button>

            {toolTab === 'insert' ? (
              <div className="grid grid-cols-2 gap-1.5" data-testid="editor-insert-grid">
                <button
                  type="button"
                  onClick={() => setTool('text')}
                  aria-pressed={tool === 'text'}
                  className={`flex items-center gap-1.5 px-2 py-2.5 rounded-md border text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                    tool === 'text'
                      ? 'border-[#C83228] bg-[#FDF2F2] text-[#C83228]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Type className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t(locale, 'toolText')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setTool('whiteout')}
                  aria-pressed={tool === 'whiteout'}
                  className={`flex items-center gap-1.5 px-2 py-2.5 rounded-md border text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                    tool === 'whiteout'
                      ? 'border-[#C83228] bg-[#FDF2F2] text-[#C83228]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Eraser className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t(locale, 'toolWhiteout')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setTool('image')}
                  aria-pressed={tool === 'image'}
                  className={`flex items-center gap-1.5 px-2 py-2.5 rounded-md border text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                    tool === 'image'
                      ? 'border-[#C83228] bg-[#FDF2F2] text-[#C83228]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t(locale, 'toolImage')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setTool('freehand')}
                  aria-pressed={tool === 'freehand'}
                  className={`flex items-center gap-1.5 px-2 py-2.5 rounded-md border text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                    tool === 'freehand'
                      ? 'border-[#C83228] bg-[#FDF2F2] text-[#C83228]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <PenTool className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t(locale, 'toolFreehand')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setTool('link')}
                  aria-pressed={tool === 'link'}
                  className={`flex items-center gap-1.5 px-2 py-2.5 rounded-md border text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                    tool === 'link'
                      ? 'border-[#C83228] bg-[#FDF2F2] text-[#C83228]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t(locale, 'toolLink')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setTool(formSubKind)}
                  aria-pressed={isFormToolActive}
                  className={`flex items-center gap-1.5 px-2 py-2.5 rounded-md border text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                    isFormToolActive
                      ? 'border-[#C83228] bg-[#FDF2F2] text-[#C83228]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <FormInput className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t(locale, 'toolFormField')}</span>
                </button>

                <button
                  type="button"
                  data-testid="editor-tool-signature"
                  onClick={() => {
                    setTool('signature');
                    setSignatureModalOpen(true);
                  }}
                  aria-pressed={tool === 'signature'}
                  className={`col-span-2 flex items-center justify-center gap-2 px-2.5 py-2.5 rounded-md border text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                    tool === 'signature'
                      ? 'border-[#C83228] bg-[#FDF2F2] text-[#C83228]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <FileSignature className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t(locale, 'toolSignature')}</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2" data-testid="editor-annotate-grid">
                <button
                  type="button"
                  onClick={() => {
                    setTool('highlight');
                    setActiveColor('#FDE047');
                  }}
                  aria-pressed={tool === 'highlight'}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-md border text-[13px] font-medium transition-colors whitespace-nowrap ${
                    tool === 'highlight'
                      ? 'border-[#C83228] bg-[#FDF2F2] text-[#C83228]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Highlighter className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{t(locale, 'toolHighlight')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setTool('note')}
                  aria-pressed={tool === 'note'}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-md border text-[13px] font-medium transition-colors whitespace-nowrap ${
                    tool === 'note'
                      ? 'border-[#C83228] bg-[#FDF2F2] text-[#C83228]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <StickyNote className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{t(locale, 'toolNote')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setTool('shape')}
                  aria-pressed={tool === 'shape'}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-md border text-[13px] font-medium transition-colors whitespace-nowrap ${
                    tool === 'shape'
                      ? 'border-[#C83228] bg-[#FDF2F2] text-[#C83228]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Square className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{t(locale, 'toolShape')}</span>
                </button>
              </div>
            )}

            {/* Contextual sub-options for Image / Form Field / Shape */}
            {tool === 'image' && (
              <div className="pt-2 border-t border-slate-200 space-y-2">
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  className="w-full px-3 py-2 rounded-md border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[12.5px] font-medium text-slate-800 whitespace-nowrap"
                >
                  {t(locale, 'editorUploadImageBtn')}
                </button>
                {pendingImageUrl && (
                  <p className="text-[12px] text-emerald-700">
                    {t(locale, 'editorImageReady')}
                  </p>
                )}
              </div>
            )}

            {tool === 'signature' && (
              <div className="pt-2 border-t border-slate-200 space-y-2">
                <button
                  type="button"
                  onClick={() => setSignatureModalOpen(true)}
                  className="w-full px-3 py-2 rounded-md border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[12.5px] font-medium text-slate-800 whitespace-nowrap"
                >
                  {t(locale, 'signaturePadTitle')}
                </button>
                {pendingSignatureUrl && (
                  <p className="text-[12px] text-emerald-700 leading-snug">
                    {t(locale, 'signatureReadyHint')}
                  </p>
                )}
              </div>
            )}

            {isFormToolActive && (
              <div className="pt-2 border-t border-slate-200 space-y-1.5">
                <p className="text-[12px] font-medium text-slate-500">
                  {t(locale, 'toolFormField')}
                </p>
                <div className="grid grid-cols-1 gap-1.5">
                  {(
                    [
                      ['form-text', t(locale, 'formKindText')],
                      ['form-checkbox', t(locale, 'formKindCheckbox')],
                      ['form-dropdown', t(locale, 'formKindDropdown')],
                    ] as const
                  ).map(([kind, label]) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => {
                        setFormSubKind(kind);
                        setTool(kind);
                      }}
                      className={`text-left px-2.5 py-1.5 rounded text-[12.5px] font-medium transition-colors ${
                        tool === kind
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {tool === 'shape' && (
              <div className="pt-2 border-t border-slate-200 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShapeKind('rect')}
                  className={`flex-1 py-1.5 px-2 rounded text-[12px] font-medium ${
                    shapeKind === 'rect'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {t(locale, 'shapeRect')}
                </button>
                <button
                  type="button"
                  onClick={() => setShapeKind('ellipse')}
                  className={`flex-1 py-1.5 px-2 rounded text-[12px] font-medium ${
                    shapeKind === 'ellipse'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {t(locale, 'shapeEllipse')}
                </button>
              </div>
            )}

            {/* Color palette */}
            {(tool === 'text' ||
              tool === 'freehand' ||
              tool === 'shape' ||
              tool === 'highlight') && (
              <div className="pt-2 border-t border-slate-200 space-y-2">
                <p className="text-[12px] font-medium text-slate-500">
                  {t(locale, 'editorColor')}
                </p>
                <div className="flex items-center gap-2">
                  {(tool === 'highlight' ? HIGHLIGHT_COLORS : SWATCH_COLORS).map(
                    (hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setActiveColor(hex)}
                        aria-label={`${t(locale, 'editorColor')} ${hex}`}
                        style={{ backgroundColor: hex }}
                        className={`w-6 h-6 rounded-full border transition-transform ${
                          activeColor === hex
                            ? 'ring-2 ring-offset-2 ring-[#C83228] scale-105 border-white'
                            : 'border-slate-300'
                        }`}
                      />
                    )
                  )}
                </div>
              </div>
            )}

            <p className="text-[12px] text-slate-500 pt-2 border-t border-slate-200 leading-snug">
              {tool === 'select'
                ? t(locale, 'editorHintSelect')
                : t(locale, 'editorHintClick')}
            </p>
          </div>
        </aside>

        {/* Center: Interactive PDF Canvas Surface */}
        <section className="xl:col-span-6 space-y-3">
          {/* Canvas toolbar */}
          <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
                disabled={pageNumber <= 1}
                aria-label={t(locale, 'viewerPrevPage')}
                className="p-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-35"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <span className="text-[12.5px] font-mono tabular-nums text-slate-700 px-1.5">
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
                className="p-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-35"
              >
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setZoom((z) => Math.max(0.65, Number((z - 0.15).toFixed(2))))
                }
                aria-label={t(locale, 'viewerZoomOut')}
                className="p-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-700"
              >
                <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <span className="text-[12px] font-mono tabular-nums text-slate-600 w-10 text-center">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() =>
                  setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))
                }
                aria-label={t(locale, 'viewerZoomIn')}
                className="p-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-700"
              >
                <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="editor-undo-btn"
                onClick={handleUndo}
                disabled={annotations.length === 0}
                aria-label={t(locale, 'editorUndo')}
                title={t(locale, 'editorUndo')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-35 text-[12px] font-medium text-slate-700 whitespace-nowrap"
              >
                <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t(locale, 'editorUndo')}</span>
              </button>

              <button
                type="button"
                data-testid="editor-redo-btn"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                aria-label={t(locale, 'editorRedo')}
                title={t(locale, 'editorRedo')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-35 text-[12px] font-medium text-slate-700 whitespace-nowrap"
              >
                <Redo2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t(locale, 'editorRedo')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAnnotations((prev) =>
                    prev.filter((item) => item.pageNumber !== pageNumber)
                  );
                  setSelectedId(null);
                }}
                disabled={pageAnnotations.length === 0}
                className="px-2.5 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-35 text-[12px] font-medium text-slate-700 whitespace-nowrap"
              >
                {t(locale, 'editorClearPage')}
              </button>
            </div>
          </div>

          {/* Interactive stage */}
          <div className="bg-[#EAECEF] border border-slate-200 rounded-lg p-5 overflow-auto min-h-[600px] flex justify-center items-start">
            <div
              className="relative bg-white shadow-md border border-slate-300 select-none"
              style={{ width: `${canvasBox.width}px`, height: `${canvasBox.height}px` }}
            >
              <canvas
                ref={canvasRef}
                data-testid="pdf-editor-canvas"
                className="block pointer-events-none"
              />

              {/* Interactive Overlay Layer */}
              <div
                ref={overlayRef}
                data-testid="pdf-editor-overlay"
                onMouseDown={handleOverlayMouseDown}
                onMouseMove={handleOverlayMouseMove}
                onMouseUp={handleOverlayMouseUp}
                onMouseLeave={handleOverlayMouseUp}
                className={`absolute inset-0 ${
                  tool === 'select' ? 'cursor-default' : 'cursor-crosshair'
                }`}
              >
                {/* SVG Layer for freehand strokes */}
                <svg
                  className="absolute inset-0 w-full h-full pointer-events-none z-[6]"
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                >
                  {pageAnnotations
                    .filter((a) => a.type === 'freehand' && a.points)
                    .map((ann) => {
                      const d = (ann.points ?? [])
                        .map(
                          (p, i) =>
                            `${i === 0 ? 'M' : 'L'} ${(p.x * 100).toFixed(2)} ${(
                              p.y * 100
                            ).toFixed(2)}`
                        )
                        .join(' ');
                      return (
                        <path
                          key={ann.id}
                          d={d}
                          fill="none"
                          stroke={ann.color ?? '#0F172A'}
                          strokeWidth={(ann.strokeWidth ?? 2.2) * 0.18}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      );
                    })}

                  {draftFreehand && draftFreehand.length > 1 && (
                    <path
                      d={draftFreehand
                        .map(
                          (p, i) =>
                            `${i === 0 ? 'M' : 'L'} ${(p.x * 100).toFixed(2)} ${(
                              p.y * 100
                            ).toFixed(2)}`
                        )
                        .join(' ')}
                      fill="none"
                      stroke={activeColor}
                      strokeWidth={strokeWidth * 0.18}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                </svg>

                {/* Interactive positioned overlays */}
                {pageAnnotations.map((ann) => {
                  const isSel = selectedId === ann.id;
                  const startDrag = (e: ReactMouseEvent) => {
                    e.stopPropagation();
                    setSelectedId(ann.id);
                    const pt = getNormalizedCoords(e);
                    setDraggingItem({
                      id: ann.id,
                      offsetX: pt.x - ann.x,
                      offsetY: pt.y - ann.y,
                    });
                  };

                  const boxStyle = {
                    left: `${ann.x * 100}%`,
                    top: `${ann.y * 100}%`,
                    width: `${ann.width * 100}%`,
                    height: `${ann.height * 100}%`,
                  };

                  const isSelectMode = tool === 'select';

                  if (ann.type === 'freehand') {
                    return (
                      <button
                        key={ann.id}
                        type="button"
                        onMouseDown={(e) => {
                          if (!isSelectMode) return;
                          e.stopPropagation();
                          setSelectedId(ann.id);
                        }}
                        aria-label={t(locale, 'toolFreehand')}
                        style={boxStyle}
                        className={`absolute bg-transparent z-[7] ${
                          isSelectMode ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'
                        } ${
                          isSel ? 'ring-1 ring-[#C83228] ring-dashed' : ''
                        }`}
                      />
                    );
                  }

                  if (ann.type === 'whiteout') {
                    return (
                      <div
                        key={ann.id}
                        data-testid="editor-item-whiteout"
                        onMouseDown={isSelectMode ? startDrag : undefined}
                        style={boxStyle}
                        className={`absolute bg-white z-[2] ${
                          isSelectMode ? 'pointer-events-auto cursor-move' : 'pointer-events-none'
                        } ${
                          isSel
                            ? 'ring-2 ring-[#C83228]'
                            : 'border border-dashed border-slate-300'
                        }`}
                      />
                    );
                  }

                  if (ann.type === 'highlight') {
                    return (
                      <div
                        key={ann.id}
                        data-testid="editor-item-highlight"
                        onMouseDown={isSelectMode ? startDrag : undefined}
                        style={{
                          ...boxStyle,
                          backgroundColor: ann.color ?? '#FDE047',
                          opacity: 0.42,
                        }}
                        className={`absolute z-[3] ${
                          isSelectMode ? 'pointer-events-auto cursor-move' : 'pointer-events-none'
                        } ${isSel ? 'ring-2 ring-[#C83228]' : ''}`}
                      />
                    );
                  }

                  if (ann.type === 'shape') {
                    return (
                      <div
                        key={ann.id}
                        data-testid="editor-item-shape"
                        onMouseDown={isSelectMode ? startDrag : undefined}
                        style={{
                          ...boxStyle,
                          borderColor: ann.color ?? '#C83228',
                          borderWidth: `${Math.max(1.5, ann.strokeWidth ?? 2)}px`,
                          borderRadius: ann.shapeKind === 'ellipse' ? '9999px' : '2px',
                        }}
                        className={`absolute bg-transparent z-[4] ${
                          isSelectMode ? 'pointer-events-auto cursor-move' : 'pointer-events-none'
                        } ${isSel ? 'ring-2 ring-offset-1 ring-[#C83228]' : ''}`}
                      />
                    );
                  }

                  if (ann.type === 'text') {
                    const lineCount = Math.max(1, (ann.text ?? '').split('\n').length);
                    const textPlaceholder =
                      locale === 'pt-BR'
                        ? 'Digite o texto...'
                        : locale === 'ko-KO'
                        ? '텍스트 입력...'
                        : 'Type text...';
                    return (
                      <div
                        key={ann.id}
                        data-testid="editor-item-text"
                        style={{
                          left: `${ann.x * 100}%`,
                          top: `${ann.y * 100}%`,
                          width: `${ann.width * 100}%`,
                        }}
                        className={`absolute group ${
                          isSel
                            ? 'ring-2 ring-[#C83228] bg-white/90 rounded-[2px] z-20'
                            : 'hover:ring-1 hover:ring-slate-400 bg-white/40 z-10'
                        }`}
                      >
                        {isSel && (
                          <div className="absolute -top-6 left-0 flex items-center gap-1 bg-[#C83228] text-white rounded-t px-1.5 py-0.5 text-[10.5px] font-medium select-none shadow-xs">
                            <span
                              onMouseDown={startDrag}
                              title={t(locale, 'toolSelect')}
                              className="inline-flex items-center gap-1 cursor-move pr-1"
                            >
                              <Move className="w-3 h-3" aria-hidden="true" />
                              <span>{t(locale, 'toolText')}</span>
                            </span>
                            <button
                              type="button"
                              onMouseDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                removeAnnotation(ann.id);
                              }}
                              aria-label={t(locale, 'editorDeleteItem')}
                              className="p-0.5 hover:bg-black/20 rounded"
                            >
                              <X className="w-3 h-3" aria-hidden="true" />
                            </button>
                          </div>
                        )}
                        <textarea
                          data-testid="editor-inline-text"
                          aria-label={t(locale, 'editorTextValue')}
                          autoFocus={editingId === ann.id}
                          rows={lineCount}
                          value={ann.text ?? ''}
                          placeholder={textPlaceholder}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setSelectedId(ann.id);
                            setEditingId(ann.id);
                          }}
                          onFocus={() => {
                            setSelectedId(ann.id);
                            setEditingId(ann.id);
                          }}
                          onChange={(e) => {
                            updateAnnotation(ann.id, { text: e.target.value });
                            e.currentTarget.style.height = 'auto';
                            e.currentTarget.style.height = `${e.currentTarget.scrollHeight}px`;
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              e.currentTarget.blur();
                              setEditingId(null);
                            }
                          }}
                          style={{
                            color: ann.color ?? '#0F172A',
                            fontSize: `${Math.round((ann.fontSize ?? 14) * zoom)}px`,
                            fontWeight: ann.bold ? 700 : 400,
                          }}
                          className="block w-full bg-transparent px-1.5 py-0.5 leading-snug resize-none overflow-hidden focus:outline-none placeholder:text-slate-400 cursor-text"
                        />
                      </div>
                    );
                  }

                  if (ann.type === 'note') {
                    const notePlaceholder =
                      locale === 'pt-BR'
                        ? 'Escreva uma nota...'
                        : locale === 'ko-KO'
                        ? '메모 입력...'
                        : 'Write a note...';
                    return (
                      <div
                        key={ann.id}
                        data-testid="editor-item-note"
                        style={boxStyle}
                        className={`absolute bg-amber-100 border border-amber-400 flex flex-col shadow-xs ${
                          isSel ? 'ring-2 ring-[#C83228] z-20' : 'z-10'
                        }`}
                      >
                        <div
                          onMouseDown={startDrag}
                          className="h-4 bg-amber-300/80 border-b border-amber-400/80 px-1 flex items-center justify-between cursor-move shrink-0 select-none"
                        >
                          <Move className="w-2.5 h-2.5 text-amber-900" aria-hidden="true" />
                          {isSel && (
                            <button
                              type="button"
                              onMouseDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                removeAnnotation(ann.id);
                              }}
                              aria-label={t(locale, 'editorDeleteItem')}
                              className="text-amber-950 hover:text-[#C83228]"
                            >
                              <X className="w-2.5 h-2.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                        <textarea
                          data-testid="editor-inline-note"
                          aria-label={t(locale, 'toolNote')}
                          autoFocus={editingId === ann.id}
                          value={ann.text ?? ''}
                          placeholder={notePlaceholder}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setSelectedId(ann.id);
                            setEditingId(ann.id);
                          }}
                          onFocus={() => {
                            setSelectedId(ann.id);
                            setEditingId(ann.id);
                          }}
                          onChange={(e) =>
                            updateAnnotation(ann.id, { text: e.target.value })
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              e.currentTarget.blur();
                              setEditingId(null);
                            }
                          }}
                          className="flex-1 w-full bg-transparent p-1.5 text-[11px] text-amber-950 leading-snug resize-none focus:outline-none placeholder:text-amber-700/70 cursor-text"
                        />
                      </div>
                    );
                  }

                  if (ann.type === 'image' && ann.imageDataUrl) {
                    return (
                      <div
                        key={ann.id}
                        data-testid="editor-item-image"
                        onMouseDown={startDrag}
                        style={boxStyle}
                        className={`absolute cursor-move overflow-hidden ${
                          isSel ? 'ring-2 ring-[#C83228]' : ''
                        }`}
                      >
                        <img
                          src={ann.imageDataUrl}
                          alt={t(locale, 'toolImage')}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-contain pointer-events-none"
                        />
                      </div>
                    );
                  }

                  if (ann.type === 'link') {
                    return (
                      <div
                        key={ann.id}
                        data-testid="editor-item-link"
                        onMouseDown={startDrag}
                        style={boxStyle}
                        className={`absolute flex items-center px-1.5 text-[11.5px] text-blue-700 underline bg-blue-50/75 border border-blue-300 cursor-move truncate ${
                          isSel ? 'ring-2 ring-[#C83228]' : ''
                        }`}
                      >
                        {ann.text || ann.url}
                      </div>
                    );
                  }

                  if (ann.type === 'form-text') {
                    return (
                      <div
                        key={ann.id}
                        data-testid="editor-item-form"
                        style={boxStyle}
                        className={`absolute flex items-center bg-sky-50/90 border border-sky-400 ${
                          isSel ? 'ring-2 ring-[#C83228] z-20' : 'z-10'
                        }`}
                      >
                        {isSel && (
                          <div className="absolute -top-5 left-0 flex items-center gap-1 bg-[#C83228] text-white rounded-t px-1.5 py-0.5 text-[10px] font-mono select-none">
                            <span
                              onMouseDown={startDrag}
                              className="inline-flex items-center gap-1 cursor-move pr-1"
                            >
                              <Move className="w-2.5 h-2.5" aria-hidden="true" />
                              <span>{ann.fieldName}</span>
                            </span>
                            <button
                              type="button"
                              onMouseDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                removeAnnotation(ann.id);
                              }}
                              aria-label={t(locale, 'editorDeleteItem')}
                              className="hover:bg-black/20 rounded"
                            >
                              <X className="w-2.5 h-2.5" aria-hidden="true" />
                            </button>
                          </div>
                        )}
                        <input
                          type="text"
                          data-testid="editor-inline-form-text"
                          aria-label={ann.fieldName ?? t(locale, 'toolFormField')}
                          autoFocus={editingId === ann.id}
                          value={ann.text ?? ''}
                          placeholder={`[${ann.fieldName}]`}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setSelectedId(ann.id);
                            setEditingId(ann.id);
                          }}
                          onFocus={() => {
                            setSelectedId(ann.id);
                            setEditingId(ann.id);
                          }}
                          onChange={(e) =>
                            updateAnnotation(ann.id, { text: e.target.value })
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              e.currentTarget.blur();
                              setEditingId(null);
                            }
                          }}
                          className="w-full h-full bg-transparent px-2 text-[11.5px] font-mono text-slate-800 placeholder:text-slate-500 focus:outline-none cursor-text"
                        />
                      </div>
                    );
                  }

                  if (ann.type === 'form-checkbox') {
                    return (
                      <div
                        key={ann.id}
                        data-testid="editor-item-form"
                        onMouseDown={startDrag}
                        style={boxStyle}
                        className={`absolute flex items-center justify-center bg-sky-50 border border-sky-500 text-sky-900 cursor-move ${
                          isSel ? 'ring-2 ring-[#C83228]' : ''
                        }`}
                      >
                        {ann.checked && (
                          <CheckSquare className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </div>
                    );
                  }

                  if (ann.type === 'form-dropdown') {
                    return (
                      <div
                        key={ann.id}
                        data-testid="editor-item-form"
                        onMouseDown={startDrag}
                        style={boxStyle}
                        className={`absolute flex items-center justify-between px-2 text-[11px] font-mono text-slate-700 bg-sky-50/85 border border-sky-400 cursor-move truncate ${
                          isSel ? 'ring-2 ring-[#C83228]' : ''
                        }`}
                      >
                        <span className="truncate">
                          {ann.options?.[0] ?? ann.fieldName}
                        </span>
                        <span aria-hidden="true">▾</span>
                      </div>
                    );
                  }

                  return null;
                })}

                {/* Active drag-draw preview box */}
                {draftRect && (
                  <div
                    style={{
                      left: `${Math.min(draftRect.startX, draftRect.curX) * 100}%`,
                      top: `${Math.min(draftRect.startY, draftRect.curY) * 100}%`,
                      width: `${Math.abs(draftRect.curX - draftRect.startX) * 100}%`,
                      height: `${Math.abs(draftRect.curY - draftRect.startY) * 100}%`,
                    }}
                    className={`absolute pointer-events-none z-30 ${
                      tool === 'whiteout'
                        ? 'bg-white border border-dashed border-[#C83228]'
                        : tool === 'highlight'
                        ? 'bg-yellow-300/45 border border-amber-400'
                        : 'border-2 border-[#C83228]'
                    }`}
                  />
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Right Column: Selected Element Inspector */}
        <aside className="xl:col-span-3 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-200 space-y-0.5">
            <h2 className="text-[14.5px] font-semibold text-slate-900">
              {t(locale, 'editorInspectorTitle')}
            </h2>
            {annotations.length > 0 && (
              <p
                data-testid="editor-pending-count"
                className="text-[12px] font-mono tabular-nums text-[#C83228]"
              >
                {t(locale, 'editorPendingCount', { count: annotations.length })}
              </p>
            )}
          </div>

          <div className="p-4 space-y-4">
            {!selectedAnnotation ? (
              <p className="text-[13px] text-slate-500 leading-relaxed">
                {t(locale, 'editorNoSelection')}
              </p>
            ) : (
              <>
                {(selectedAnnotation.type === 'text' ||
                  selectedAnnotation.type === 'note') && (
                  <div className="space-y-3">
                    <div>
                      <label
                        htmlFor="inspector-text"
                        className="block text-[12px] font-medium text-slate-700 mb-1"
                      >
                        {t(locale, 'editorTextValue')}
                      </label>
                      <textarea
                        id="inspector-text"
                        rows={3}
                        value={selectedAnnotation.text ?? ''}
                        onChange={(e) =>
                          updateAnnotation(selectedAnnotation.id, {
                            text: e.target.value,
                          })
                        }
                        className="w-full px-2.5 py-1.5 text-[13px] rounded border border-slate-300 bg-white text-slate-900 focus:border-[#C83228] focus:outline-none"
                      />
                    </div>

                    {selectedAnnotation.type === 'text' && (
                      <>
                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label
                              htmlFor="inspector-fontsize"
                              className="block text-[12px] font-medium text-slate-700 mb-1"
                            >
                              {t(locale, 'editorFontSize')}
                            </label>
                            <input
                              id="inspector-fontsize"
                              type="number"
                              min={8}
                              max={48}
                              value={selectedAnnotation.fontSize ?? 14}
                              onChange={(e) =>
                                updateAnnotation(selectedAnnotation.id, {
                                  fontSize: Math.max(8, Number(e.target.value) || 14),
                                })
                              }
                              className="w-full px-2.5 py-1.5 text-[13px] font-mono tabular-nums rounded border border-slate-300"
                            />
                          </div>
                          <div className="flex items-end">
                            <label className="inline-flex items-center gap-2 text-[13px] text-slate-700 pb-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={!!selectedAnnotation.bold}
                                onChange={(e) =>
                                  updateAnnotation(selectedAnnotation.id, {
                                    bold: e.target.checked,
                                  })
                                }
                                className="w-4 h-4 accent-[#C83228]"
                              />
                              <span>{t(locale, 'editorBold')}</span>
                            </label>
                          </div>
                        </div>

                        <div>
                          <p className="text-[12px] font-medium text-slate-700 mb-1.5">
                            {t(locale, 'editorColor')}
                          </p>
                          <div className="flex items-center gap-2">
                            {SWATCH_COLORS.map((hex) => (
                              <button
                                key={hex}
                                type="button"
                                onClick={() =>
                                  updateAnnotation(selectedAnnotation.id, { color: hex })
                                }
                                aria-label={hex}
                                style={{ backgroundColor: hex }}
                                className={`w-6 h-6 rounded-full border ${
                                  selectedAnnotation.color === hex
                                    ? 'ring-2 ring-offset-1 ring-[#C83228] border-white'
                                    : 'border-slate-300'
                                }`}
                              />
                            ))}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {selectedAnnotation.type === 'link' && (
                  <div className="space-y-3">
                    <div>
                      <label
                        htmlFor="inspector-link-label"
                        className="block text-[12px] font-medium text-slate-700 mb-1"
                      >
                        {t(locale, 'editorLinkLabel')}
                      </label>
                      <input
                        id="inspector-link-label"
                        type="text"
                        value={selectedAnnotation.text ?? ''}
                        onChange={(e) =>
                          updateAnnotation(selectedAnnotation.id, {
                            text: e.target.value,
                          })
                        }
                        className="w-full px-2.5 py-1.5 text-[13px] rounded border border-slate-300"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="inspector-link-url"
                        className="block text-[12px] font-medium text-slate-700 mb-1"
                      >
                        {t(locale, 'editorLinkUrl')}
                      </label>
                      <input
                        id="inspector-link-url"
                        type="url"
                        value={selectedAnnotation.url ?? ''}
                        onChange={(e) =>
                          updateAnnotation(selectedAnnotation.id, {
                            url: e.target.value,
                          })
                        }
                        className="w-full px-2.5 py-1.5 text-[13px] font-mono rounded border border-slate-300"
                      />
                    </div>
                  </div>
                )}

                {(selectedAnnotation.type === 'form-text' ||
                  selectedAnnotation.type === 'form-checkbox' ||
                  selectedAnnotation.type === 'form-dropdown') && (
                  <div className="space-y-3">
                    <div>
                      <label
                        htmlFor="inspector-field-name"
                        className="block text-[12px] font-medium text-slate-700 mb-1"
                      >
                        {t(locale, 'editorFieldName')}
                      </label>
                      <input
                        id="inspector-field-name"
                        type="text"
                        value={selectedAnnotation.fieldName ?? ''}
                        onChange={(e) =>
                          updateAnnotation(selectedAnnotation.id, {
                            fieldName: e.target.value,
                          })
                        }
                        className="w-full px-2.5 py-1.5 text-[13px] font-mono rounded border border-slate-300"
                      />
                    </div>

                    {selectedAnnotation.type === 'form-text' && (
                      <div>
                        <label
                          htmlFor="inspector-field-default"
                          className="block text-[12px] font-medium text-slate-700 mb-1"
                        >
                          {t(locale, 'editorFieldDefault')}
                        </label>
                        <input
                          id="inspector-field-default"
                          type="text"
                          value={selectedAnnotation.text ?? ''}
                          onChange={(e) =>
                            updateAnnotation(selectedAnnotation.id, {
                              text: e.target.value,
                            })
                          }
                          className="w-full px-2.5 py-1.5 text-[13px] rounded border border-slate-300"
                        />
                      </div>
                    )}

                    {selectedAnnotation.type === 'form-checkbox' && (
                      <label className="inline-flex items-center gap-2 text-[13px] text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={!!selectedAnnotation.checked}
                          onChange={(e) =>
                            updateAnnotation(selectedAnnotation.id, {
                              checked: e.target.checked,
                            })
                          }
                          className="w-4 h-4 accent-[#C83228]"
                        />
                        <span>{t(locale, 'editorFieldChecked')}</span>
                      </label>
                    )}

                    {selectedAnnotation.type === 'form-dropdown' && (
                      <div>
                        <label
                          htmlFor="inspector-dropdown-opts"
                          className="block text-[12px] font-medium text-slate-700 mb-1"
                        >
                          {t(locale, 'editorDropdownOptions')}
                        </label>
                        <textarea
                          id="inspector-dropdown-opts"
                          rows={4}
                          value={(selectedAnnotation.options ?? []).join('\n')}
                          onChange={(e) =>
                            updateAnnotation(selectedAnnotation.id, {
                              options: e.target.value
                                .split(/\r?\n/)
                                .map((s) => s.trim())
                                .filter(Boolean),
                            })
                          }
                          className="w-full px-2.5 py-1.5 text-[12.5px] rounded border border-slate-300"
                        />
                      </div>
                    )}
                  </div>
                )}

                {(selectedAnnotation.type === 'freehand' ||
                  selectedAnnotation.type === 'shape') && (
                  <div>
                    <label
                      htmlFor="inspector-stroke"
                      className="flex items-center justify-between text-[12px] font-medium text-slate-700 mb-1"
                    >
                      <span>{t(locale, 'editorStrokeWidth')}</span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {selectedAnnotation.strokeWidth ?? strokeWidth}px
                      </span>
                    </label>
                    <input
                      id="inspector-stroke"
                      type="range"
                      min={1}
                      max={6}
                      step={0.5}
                      value={selectedAnnotation.strokeWidth ?? strokeWidth}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setStrokeWidth(val);
                        updateAnnotation(selectedAnnotation.id, { strokeWidth: val });
                      }}
                      className="w-full accent-[#C83228]"
                    />
                  </div>
                )}

                <div className="pt-3 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => removeAnnotation(selectedAnnotation.id)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-red-200 bg-red-50 hover:bg-red-100 text-[#C83228] text-[13px] font-medium whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t(locale, 'editorDeleteItem')}</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </aside>
      </div>

      {signatureModalOpen && (
        <SignaturePadModal
          locale={locale}
          onSelectSignature={(dataUrl) => {
            setPendingSignatureUrl(dataUrl);
            setTool('signature');
            setSignatureModalOpen(false);
          }}
          onClose={() => setSignatureModalOpen(false)}
        />
      )}
    </div>
  );
}
