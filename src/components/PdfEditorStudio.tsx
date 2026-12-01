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
  Crop,
  Download,
  Eraser,
  FilePlus2,
  FileSignature,
  FormInput,
  Highlighter,
  Image as ImageIcon,
  Link2,
  Maximize2,
  MousePointer2,
  Move,
  MoveVertical,
  PenTool,
  Printer,
  Redo2,
  RotateCcw,
  RotateCw,
  Save,
  Square,
  StickyNote,
  Strikethrough,
  TextCursorInput,
  Trash2,
  Type,
  Underline,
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
import {
  appendBlankOrDocumentToPdf,
  commitEditorAnnotations,
  computeNormalizedImagePlacement,
  cropSinglePdfPageByRect,
  mutateSinglePdfPage,
  type SinglePageMutation,
} from '../lib/pdfEditorEngine';
import { ensurePdfExtension } from '../lib/pdfEngine';
import { SignaturePadModal } from './SignaturePadModal';

interface PreparedImageAsset {
  dataUrl: string;
  naturalWidth: number;
  naturalHeight: number;
}

type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se';

/**
 * Loads any browser-supported image Blob (PNG, JPEG, WebP, GIF, BMP), measures its
 * natural pixel dimensions, and ensures the output DataURL is PNG or JPEG so pdf-lib
 * embeds it reliably without silently dropping clipboard screenshots or WebP assets.
 */
function loadImageBlobWithMetrics(blob: Blob): Promise<PreparedImageAsset> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image blob'));
    reader.onload = () => {
      const rawUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawUrl) {
        reject(new Error('Empty image data'));
        return;
      }
      const img = new Image();
      img.onload = () => {
        const naturalWidth = Math.max(1, img.naturalWidth || 300);
        const naturalHeight = Math.max(1, img.naturalHeight || 200);
        const isNativePdfFormat = /^data:image\/(png|jpe?g);base64,/i.test(rawUrl);
        if (isNativePdfFormat) {
          resolve({ dataUrl: rawUrl, naturalWidth, naturalHeight });
          return;
        }
        // Convert WebP / GIF / BMP to lossless PNG for pdf-lib compatibility
        const canvas = document.createElement('canvas');
        canvas.width = naturalWidth;
        canvas.height = naturalHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ dataUrl: rawUrl, naturalWidth, naturalHeight });
          return;
        }
        ctx.drawImage(img, 0, 0, naturalWidth, naturalHeight);
        resolve({
          dataUrl: canvas.toDataURL('image/png'),
          naturalWidth,
          naturalHeight,
        });
      };
      img.onerror = () => reject(new Error('Invalid image format'));
      img.src = rawUrl;
    };
    reader.readAsDataURL(blob);
  });
}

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

  const [toolTab, setToolTab] = useState<'insert' | 'annotate' | 'page'>('insert');
  const [tool, setTool] = useState<EditorToolMode>('text');
  const [formSubKind, setFormSubKind] = useState<
    'form-text' | 'form-checkbox' | 'form-dropdown'
  >('form-text');
  const [shapeKind, setShapeKind] = useState<ShapeKind>('rect');
  const [activeColor, setActiveColor] = useState('#0F172A');
  const [strokeWidth, setStrokeWidth] = useState(2.2);
  const [pendingImage, setPendingImage] = useState<PreparedImageAsset | null>(null);
  const [pendingSignatureUrl, setPendingSignatureUrl] = useState<string | null>(null);
  const [signatureModalOpen, setSignatureModalOpen] = useState(false);
  const [keepAspect, setKeepAspect] = useState(true);

  // Page-tab interactive state (Move, Append, Crop)
  const [pageActionPanel, setPageActionPanel] = useState<'move' | 'append' | null>(null);
  const [moveTargetPage, setMoveTargetPage] = useState(1);
  const [appendSourceFileId, setAppendSourceFileId] = useState('');
  const [pendingCropRect, setPendingCropRect] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const [pageBusy, setPageBusy] = useState(false);

  const [pageNumber, setPageNumber] = useState(1);
  const [zoom, setZoom] = useState(1.0);
  const [canvasBox, setCanvasBox] = useState({ width: 595, height: 842 });
  const [annotations, setAnnotations] = useState<PdfEditorAnnotation[]>([]);
  const [redoStack, setRedoStack] = useState<PdfEditorAnnotation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Interactive drawing / dragging / resizing states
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
    width: number;
    height: number;
  } | null>(null);
  const [resizingItem, setResizingItem] = useState<{
    id: string;
    corner: ResizeCorner;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
    lockAspect: boolean;
    pixelAspect: number;
  } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const lastCursorRef = useRef<NormalizedPoint>({ x: 0.5, y: 0.45 });
  const pendingNextPageRef = useRef<number | null>(null);

  // Reset annotations when switching active file (preserve page number on in-place page ops)
  useEffect(() => {
    if (pendingNextPageRef.current !== null) {
      const target = Math.max(
        1,
        Math.min(activeFile?.pageCount ?? 1, pendingNextPageRef.current)
      );
      pendingNextPageRef.current = null;
      setPageNumber(target);
    } else {
      setPageNumber(1);
    }
    setAnnotations([]);
    setRedoStack([]);
    setSelectedId(null);
    setEditingId(null);
    setPendingCropRect(null);
  }, [activeFile?.id, activeFile?.updatedAt, activeFile?.pageCount]);

  // Keep page-tab move target and append source synced
  useEffect(() => {
    setMoveTargetPage(pageNumber);
  }, [pageNumber]);

  useEffect(() => {
    const others = files.filter((f) => f.id !== activeFile?.id);
    if (others.length > 0 && !others.some((f) => f.id === appendSourceFileId)) {
      setAppendSourceFileId(others[0].id);
    } else if (others.length === 0) {
      setAppendSourceFileId('');
    }
  }, [files, activeFile?.id, appendSourceFileId]);

  // Exit inline editing and crop preview cleanly when switching tool or page
  useEffect(() => {
    setEditingId(null);
    if (tool !== 'crop') {
      setPendingCropRect(null);
    }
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

  const pageWhiteouts = useMemo(
    () => pageAnnotations.filter((a) => a.type === 'whiteout'),
    [pageAnnotations]
  );

  const selectedAnnotation = useMemo(
    () => annotations.find((a) => a.id === selectedId) ?? null,
    [annotations, selectedId]
  );

  const findWhiteoutAtPoint = (pt: NormalizedPoint) => {
    // Search top-most (latest) whiteout containing point
    for (let i = pageWhiteouts.length - 1; i >= 0; i -= 1) {
      const wo = pageWhiteouts[i];
      if (
        pt.x >= wo.x &&
        pt.x <= wo.x + wo.width &&
        pt.y >= wo.y &&
        pt.y <= wo.y + wo.height
      ) {
        return wo;
      }
    }
    return null;
  };

  const findBestWhiteoutForImage = (imgAnn: PdfEditorAnnotation) => {
    if (pageWhiteouts.length === 0) return null;
    const cx = imgAnn.x + imgAnn.width / 2;
    const cy = imgAnn.y + imgAnn.height / 2;
    const containing = findWhiteoutAtPoint({ x: cx, y: cy });
    if (containing) return containing;
    // Otherwise pick whiteout with largest overlap or nearest center
    let best = pageWhiteouts[pageWhiteouts.length - 1];
    let bestDist = Number.POSITIVE_INFINITY;
    for (const wo of pageWhiteouts) {
      const wcx = wo.x + wo.width / 2;
      const wcy = wo.y + wo.height / 2;
      const d = Math.hypot(wcx - cx, wcy - cy);
      if (d < bestDist) {
        bestDist = d;
        best = wo;
      }
    }
    return best;
  };

  // Global Ctrl+V / Cmd+V clipboard image paste — auto-fits cleanly over selected/hovered/latest whiteout
  useEffect(() => {
    const handlePaste = async (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const items = e.clipboardData?.items;
      let imageBlob: Blob | null = null;
      if (items) {
        for (let i = 0; i < items.length; i += 1) {
          if (items[i].type.startsWith('image/')) {
            imageBlob = items[i].getAsFile();
            if (imageBlob) break;
          }
        }
      }
      if (!imageBlob && e.clipboardData?.files?.length) {
        for (let i = 0; i < e.clipboardData.files.length; i += 1) {
          if (e.clipboardData.files[i].type.startsWith('image/')) {
            imageBlob = e.clipboardData.files[i];
            break;
          }
        }
      }
      if (!imageBlob) return;

      e.preventDefault();
      try {
        const asset = await loadImageBlobWithMetrics(imageBlob);
        setPendingImage(asset);

        const cursor = lastCursorRef.current;
        const selectedWhiteout =
          selectedAnnotation?.type === 'whiteout' &&
          selectedAnnotation.pageNumber === pageNumber
            ? selectedAnnotation
            : null;
        const hoveredWhiteout = findWhiteoutAtPoint(cursor);
        const fallbackWhiteout =
          pageWhiteouts.length > 0
            ? pageWhiteouts[pageWhiteouts.length - 1]
            : null;
        const targetWhiteout =
          selectedWhiteout ?? hoveredWhiteout ?? fallbackWhiteout;

        const placement = computeNormalizedImagePlacement({
          anchorX: cursor.x,
          anchorY: cursor.y,
          naturalWidth: asset.naturalWidth,
          naturalHeight: asset.naturalHeight,
          pageWidth: canvasBox.width,
          pageHeight: canvasBox.height,
          targetWhiteout,
        });

        const id = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const created: PdfEditorAnnotation = {
          id,
          pageNumber,
          type: 'image',
          x: placement.x,
          y: placement.y,
          width: placement.width,
          height: placement.height,
          imageDataUrl: asset.dataUrl,
          naturalWidth: asset.naturalWidth,
          naturalHeight: asset.naturalHeight,
        };
        setAnnotations((prev) => [...prev, created]);
        setRedoStack([]);
        setSelectedId(id);
        setTool('select');
        onNotify('success', t(locale, 'editorImagePasted'));
      } catch {
        // Ignore non-decodable clipboard image payloads gracefully
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [
    canvasBox.height,
    canvasBox.width,
    locale,
    onNotify,
    pageNumber,
    pageWhiteouts,
    selectedAnnotation,
  ]);

  // Arrow-key micro-nudging & Delete/Backspace shortcut for selected image / whiteout / shapes
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!selectedAnnotation) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        removeAnnotation(selectedAnnotation.id);
        return;
      }

      const step = e.shiftKey ? 0.0015 : 0.005;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        updateAnnotation(selectedAnnotation.id, {
          x: Math.max(0, selectedAnnotation.x - step),
        });
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        updateAnnotation(selectedAnnotation.id, {
          x: Math.min(1 - selectedAnnotation.width, selectedAnnotation.x + step),
        });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        updateAnnotation(selectedAnnotation.id, {
          y: Math.max(0, selectedAnnotation.y - step),
        });
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        updateAnnotation(selectedAnnotation.id, {
          y: Math.min(1 - selectedAnnotation.height, selectedAnnotation.y + step),
        });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedAnnotation]);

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

    if (
      tool === 'whiteout' ||
      tool === 'highlight' ||
      tool === 'shape' ||
      tool === 'strikeout' ||
      tool === 'underline' ||
      tool === 'crop'
    ) {
      setDraftRect({ startX: pt.x, startY: pt.y, curX: pt.x, curY: pt.y });
      return;
    }

    if (tool === 'image') {
      if (!pendingImage) {
        imageInputRef.current?.click();
        return;
      }
      // Allow both click-to-fit (auto-snaps inside clicked whiteout) and drag-to-size
      setDraftRect({ startX: pt.x, startY: pt.y, curX: pt.x, curY: pt.y });
      return;
    }

    // Instant placement tools: text, insert-caret, signature, link, form fields, sticky note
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
    } else if (tool === 'insert-caret') {
      created = {
        id,
        pageNumber,
        type: 'insert-caret',
        x: Math.min(0.68, pt.x),
        y: Math.min(0.92, pt.y),
        width: 0.28,
        height: 0.042,
        text: '',
        fontSize: 12,
        color: HIGHLIGHT_COLORS.includes(activeColor) ? '#C83228' : activeColor,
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
        x: Math.max(0, Math.min(0.75, pt.x - 0.125)),
        y: Math.max(0, Math.min(0.91, pt.y - 0.042)),
        width: 0.25,
        height: 0.085,
        imageDataUrl: pendingSignatureUrl,
        naturalWidth: 480,
        naturalHeight: 150,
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
        created.type === 'insert-caret' ||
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
    lastCursorRef.current = pt;

    if (resizingItem) {
      const minW = 0.04;
      const minH = 0.025;
      const { id, corner, origX, origY, origW, origH, lockAspect, pixelAspect } =
        resizingItem;
      const rightEdge = origX + origW;
      const bottomEdge = origY + origH;

      let nextX = origX;
      let nextY = origY;
      let nextW = origW;
      let nextH = origH;

      if (corner === 'se') {
        nextW = Math.max(minW, Math.min(1 - origX, pt.x - origX));
        nextH = Math.max(minH, Math.min(1 - origY, pt.y - origY));
      } else if (corner === 'sw') {
        nextX = Math.max(0, Math.min(rightEdge - minW, pt.x));
        nextW = rightEdge - nextX;
        nextH = Math.max(minH, Math.min(1 - origY, pt.y - origY));
      } else if (corner === 'ne') {
        nextW = Math.max(minW, Math.min(1 - origX, pt.x - origX));
        nextY = Math.max(0, Math.min(bottomEdge - minH, pt.y));
        nextH = bottomEdge - nextY;
      } else {
        // nw
        nextX = Math.max(0, Math.min(rightEdge - minW, pt.x));
        nextW = rightEdge - nextX;
        nextY = Math.max(0, Math.min(bottomEdge - minH, pt.y));
        nextH = bottomEdge - nextY;
      }

      if (lockAspect && pixelAspect > 0) {
        const pageRatio = canvasBox.width / Math.max(1, canvasBox.height);
        const targetH = (nextW * pageRatio) / pixelAspect;
        const clampedH = Math.max(minH, Math.min(0.95, targetH));
        const clampedW = (clampedH * pixelAspect) / pageRatio;
        nextW = clampedW;
        nextH = clampedH;
        if (corner === 'nw' || corner === 'sw') {
          nextX = Math.max(0, rightEdge - nextW);
        }
        if (corner === 'nw' || corner === 'ne') {
          nextY = Math.max(0, bottomEdge - nextH);
        }
      }

      // Final page boundary clamp
      nextX = Math.max(0, Math.min(1 - minW, nextX));
      nextY = Math.max(0, Math.min(1 - minH, nextY));
      nextW = Math.min(1 - nextX, nextW);
      nextH = Math.min(1 - nextY, nextH);

      updateAnnotation(id, {
        x: nextX,
        y: nextY,
        width: nextW,
        height: nextH,
      });
      return;
    }

    if (draggingItem) {
      updateAnnotation(draggingItem.id, {
        x: Math.min(
          Math.max(0, 1 - draggingItem.width),
          Math.max(0, pt.x - draggingItem.offsetX)
        ),
        y: Math.min(
          Math.max(0, 1 - draggingItem.height),
          Math.max(0, pt.y - draggingItem.offsetY)
        ),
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
    if (resizingItem) {
      setResizingItem(null);
      return;
    }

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
        setRedoStack([]);
        setSelectedId(id);
      }
      setDraftFreehand(null);
      return;
    }

    if (draftRect) {
      const dx = Math.abs(draftRect.curX - draftRect.startX);
      const dy = Math.abs(draftRect.curY - draftRect.startY);
      const id = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      if (tool === 'image' && pendingImage) {
        const isDragBox = dx >= 0.025 || dy >= 0.025;
        const clickWhiteout = !isDragBox
          ? findWhiteoutAtPoint({ x: draftRect.startX, y: draftRect.startY })
          : null;
        const draggedTarget = isDragBox
          ? {
              x: Math.min(draftRect.startX, draftRect.curX),
              y: Math.min(draftRect.startY, draftRect.curY),
              width: Math.max(0.06, dx),
              height: Math.max(0.04, dy),
            }
          : clickWhiteout;

        const placement = computeNormalizedImagePlacement({
          anchorX: draftRect.startX,
          anchorY: draftRect.startY,
          naturalWidth: pendingImage.naturalWidth,
          naturalHeight: pendingImage.naturalHeight,
          pageWidth: canvasBox.width,
          pageHeight: canvasBox.height,
          targetWhiteout: draggedTarget,
        });

        const createdImg: PdfEditorAnnotation = {
          id,
          pageNumber,
          type: 'image',
          x: placement.x,
          y: placement.y,
          width: placement.width,
          height: placement.height,
          imageDataUrl: pendingImage.dataUrl,
          naturalWidth: pendingImage.naturalWidth,
          naturalHeight: pendingImage.naturalHeight,
        };
        setAnnotations((prev) => [...prev, createdImg]);
        setRedoStack([]);
        setSelectedId(id);
        setTool('select');
        setDraftRect(null);
        return;
      }

      if (tool === 'crop') {
        const cropX = Math.max(0, Math.min(0.9, Math.min(draftRect.startX, draftRect.curX)));
        const cropY = Math.max(0, Math.min(0.9, Math.min(draftRect.startY, draftRect.curY)));
        const cropW = Math.min(1 - cropX, Math.max(0.1, dx));
        const cropH = Math.min(1 - cropY, Math.max(0.1, dy));
        setPendingCropRect({
          x: cropX,
          y: cropY,
          width: cropW,
          height: cropH,
        });
        setDraftRect(null);
        return;
      }

      const x = Math.min(draftRect.startX, draftRect.curX);
      const y = Math.min(draftRect.startY, draftRect.curY);
      const width = Math.max(0.08, dx);
      const height =
        tool === 'strikeout' || tool === 'underline'
          ? Math.max(0.022, dy)
          : Math.max(0.035, dy);

      const safeInkColor = HIGHLIGHT_COLORS.includes(activeColor)
        ? tool === 'underline'
          ? '#1D4ED8'
          : '#C83228'
        : activeColor;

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
          : tool === 'strikeout'
          ? {
              id,
              pageNumber,
              type: 'strikeout',
              x,
              y,
              width,
              height,
              color: safeInkColor,
              strokeWidth,
            }
          : tool === 'underline'
          ? {
              id,
              pageNumber,
              type: 'underline',
              x,
              y,
              width,
              height,
              color: safeInkColor,
              strokeWidth,
            }
          : {
              id,
              pageNumber,
              type: 'shape',
              x,
              y,
              width,
              height,
              color: safeInkColor,
              strokeWidth,
              shapeKind,
            };

      setAnnotations((prev) => [...prev, created]);
      setRedoStack([]);
      setSelectedId(id);
      setDraftRect(null);
    }
  };

  const handleImageFileSelected = async (file: File | undefined) => {
    if (!file) return;
    try {
      const asset = await loadImageBlobWithMetrics(file);
      setPendingImage(asset);
      setTool('image');
    } catch {
      // Ignore unreadable files cleanly
    }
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

  const handlePageMutate = async (action: SinglePageMutation) => {
    if (!activeFile || pageBusy) return;
    if (action.kind === 'delete' && activeFile.pageCount <= 1) {
      onNotify('error', t(locale, 'pageDeleteSingleError'));
      return;
    }
    setPageBusy(true);
    try {
      const result = await mutateSinglePdfPage(activeFile.bytes, pageNumber, action);
      pendingNextPageRef.current = result.nextPageNumber;
      await onReplaceFileBytes(activeFile.id, result.bytes, result.pageCount);
      setPageActionPanel(null);
      onNotify('success', t(locale, 'pageActionSuccess', { name: activeFile.name }));
    } catch {
      onNotify('error', t(locale, 'pageDeleteSingleError'));
    } finally {
      setPageBusy(false);
    }
  };

  const handlePageAppend = async (sourceFileId?: string) => {
    if (!activeFile || pageBusy) return;
    setPageBusy(true);
    try {
      const sourceFile = sourceFileId
        ? files.find((f) => f.id === sourceFileId)
        : undefined;
      const result = await appendBlankOrDocumentToPdf(
        activeFile.bytes,
        sourceFile?.bytes
      );
      pendingNextPageRef.current = activeFile.pageCount + 1;
      await onReplaceFileBytes(activeFile.id, result.bytes, result.pageCount);
      setPageActionPanel(null);
      onNotify('success', t(locale, 'pageActionSuccess', { name: activeFile.name }));
    } finally {
      setPageBusy(false);
    }
  };

  const handleApplyCrop = async () => {
    if (!activeFile || !pendingCropRect || pageBusy) return;
    setPageBusy(true);
    try {
      const result = await cropSinglePdfPageByRect(
        activeFile.bytes,
        pageNumber,
        pendingCropRect
      );
      pendingNextPageRef.current = pageNumber;
      await onReplaceFileBytes(activeFile.id, result.bytes, result.pageCount);
      setPendingCropRect(null);
      setTool('select');
      onNotify('success', t(locale, 'pageActionSuccess', { name: activeFile.name }));
    } finally {
      setPageBusy(false);
    }
  };

  const handlePrint = () => {
    window.print();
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

  const isFormToolActive =
    tool === 'form-text' || tool === 'form-checkbox' || tool === 'form-dropdown';

  return (
    <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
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
          <h1 className="text-[24px] sm:text-[28px] font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {t(locale, 'editorTitle')}
          </h1>
          <p className="text-[14px] text-slate-600 dark:text-slate-400 max-w-2xl">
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
            className="pl-3 pr-7 py-2 text-[13.5px] font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-[#C83228] focus:outline-none max-w-[260px]"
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
            className="p-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          >
            <Printer className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onDownloadFile(activeFile)}
            aria-label={t(locale, 'actionDownload')}
            title={t(locale, 'actionDownload')}
            className="p-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => handleCommit(true)}
            disabled={saving || annotations.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 text-slate-800 dark:text-slate-200 text-[13px] font-medium whitespace-nowrap"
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
        {/* Left Toolbox (PDFescape Insert + Annotate + Page grids) */}
        <aside className="xl:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div
            role="tablist"
            className="grid grid-cols-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50"
          >
            <button
              type="button"
              role="tab"
              data-testid="editor-tab-insert"
              aria-selected={toolTab === 'insert'}
              onClick={() => {
                setToolTab('insert');
                setPageActionPanel(null);
                if (tool === 'crop') setTool('select');
              }}
              className={`py-2.5 text-[12.5px] font-semibold transition-colors whitespace-nowrap ${
                toolTab === 'insert'
                  ? 'bg-white dark:bg-slate-900 text-[#C83228] dark:text-red-400 border-b-2 border-[#C83228]'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {t(locale, 'editorTabInsert')}
            </button>
            <button
              type="button"
              role="tab"
              data-testid="editor-tab-annotate"
              aria-selected={toolTab === 'annotate'}
              onClick={() => {
                setToolTab('annotate');
                setPageActionPanel(null);
                if (tool === 'crop') setTool('select');
              }}
              className={`py-2.5 text-[12.5px] font-semibold transition-colors whitespace-nowrap ${
                toolTab === 'annotate'
                  ? 'bg-white dark:bg-slate-900 text-[#C83228] dark:text-red-400 border-b-2 border-[#C83228]'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {t(locale, 'editorTabAnnotate')}
            </button>
            <button
              type="button"
              role="tab"
              data-testid="editor-tab-page"
              aria-selected={toolTab === 'page'}
              onClick={() => setToolTab('page')}
              className={`py-2.5 text-[12.5px] font-semibold transition-colors whitespace-nowrap ${
                toolTab === 'page'
                  ? 'bg-white dark:bg-slate-900 text-[#C83228] dark:text-red-400 border-b-2 border-[#C83228]'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {t(locale, 'editorTabPage')}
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
                  ? 'border-[#C83228] bg-[#FDF2F2] dark:bg-red-950/35 text-[#C83228] dark:text-red-400'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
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
                      ? 'border-[#C83228] bg-[#FDF2F2] dark:bg-red-950/35 text-[#C83228] dark:text-red-400'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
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
                      ? 'border-[#C83228] bg-[#FDF2F2] dark:bg-red-950/35 text-[#C83228] dark:text-red-400'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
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
                      ? 'border-[#C83228] bg-[#FDF2F2] dark:bg-red-950/35 text-[#C83228] dark:text-red-400'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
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
                      ? 'border-[#C83228] bg-[#FDF2F2] dark:bg-red-950/35 text-[#C83228] dark:text-red-400'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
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
                      ? 'border-[#C83228] bg-[#FDF2F2] dark:bg-red-950/35 text-[#C83228] dark:text-red-400'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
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
                      ? 'border-[#C83228] bg-[#FDF2F2] dark:bg-red-950/35 text-[#C83228] dark:text-red-400'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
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
                      ? 'border-[#C83228] bg-[#FDF2F2] dark:bg-red-950/35 text-[#C83228] dark:text-red-400'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <FileSignature className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t(locale, 'toolSignature')}</span>
                </button>
              </div>
            ) : toolTab === 'annotate' ? (
              <div className="grid grid-cols-2 gap-1.5" data-testid="editor-annotate-grid">
                <button
                  type="button"
                  data-testid="editor-tool-note"
                  onClick={() => setTool('note')}
                  aria-pressed={tool === 'note'}
                  className={`flex items-center gap-1.5 px-2 py-2.5 rounded-md border text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                    tool === 'note'
                      ? 'border-[#C83228] bg-[#FDF2F2] dark:bg-red-950/35 text-[#C83228] dark:text-red-400'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <StickyNote className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t(locale, 'toolNote')}</span>
                </button>

                <button
                  type="button"
                  data-testid="editor-tool-highlight"
                  onClick={() => {
                    setTool('highlight');
                    setActiveColor('#FDE047');
                  }}
                  aria-pressed={tool === 'highlight'}
                  className={`flex items-center gap-1.5 px-2 py-2.5 rounded-md border text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                    tool === 'highlight'
                      ? 'border-[#C83228] bg-[#FDF2F2] dark:bg-red-950/35 text-[#C83228] dark:text-red-400'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Highlighter className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t(locale, 'toolHighlight')}</span>
                </button>

                <button
                  type="button"
                  data-testid="editor-tool-insert-caret"
                  onClick={() => {
                    setTool('insert-caret');
                    if (HIGHLIGHT_COLORS.includes(activeColor)) {
                      setActiveColor('#C83228');
                    }
                  }}
                  aria-pressed={tool === 'insert-caret'}
                  className={`flex items-center gap-1.5 px-2 py-2.5 rounded-md border text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                    tool === 'insert-caret'
                      ? 'border-[#C83228] bg-[#FDF2F2] dark:bg-red-950/35 text-[#C83228] dark:text-red-400'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <TextCursorInput className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t(locale, 'toolInsertCaret')}</span>
                </button>

                <button
                  type="button"
                  data-testid="editor-tool-strikeout"
                  onClick={() => {
                    setTool('strikeout');
                    setActiveColor('#C83228');
                  }}
                  aria-pressed={tool === 'strikeout'}
                  className={`flex items-center gap-1.5 px-2 py-2.5 rounded-md border text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                    tool === 'strikeout'
                      ? 'border-[#C83228] bg-[#FDF2F2] dark:bg-red-950/35 text-[#C83228] dark:text-red-400'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Strikethrough className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t(locale, 'toolStrikeout')}</span>
                </button>

                <button
                  type="button"
                  data-testid="editor-tool-underline"
                  onClick={() => {
                    setTool('underline');
                    setActiveColor('#1D4ED8');
                  }}
                  aria-pressed={tool === 'underline'}
                  className={`flex items-center gap-1.5 px-2 py-2.5 rounded-md border text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                    tool === 'underline'
                      ? 'border-[#C83228] bg-[#FDF2F2] dark:bg-red-950/35 text-[#C83228] dark:text-red-400'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Underline className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t(locale, 'toolUnderline')}</span>
                </button>

                <button
                  type="button"
                  data-testid="editor-tool-shape"
                  onClick={() => {
                    setTool('shape');
                    if (HIGHLIGHT_COLORS.includes(activeColor)) {
                      setActiveColor('#C83228');
                    }
                  }}
                  aria-pressed={tool === 'shape'}
                  className={`flex items-center gap-1.5 px-2 py-2.5 rounded-md border text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                    tool === 'shape'
                      ? 'border-[#C83228] bg-[#FDF2F2] dark:bg-red-950/35 text-[#C83228] dark:text-red-400'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Square className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t(locale, 'toolShape')}</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-1.5" data-testid="editor-page-grid">
                  <button
                    type="button"
                    data-testid="editor-page-move"
                    disabled={pageBusy || activeFile.pageCount <= 1}
                    onClick={() => {
                      if (tool === 'crop') setTool('select');
                      setPageActionPanel((p) => (p === 'move' ? null : 'move'));
                    }}
                    aria-pressed={pageActionPanel === 'move'}
                    className={`flex items-center gap-1.5 px-2 py-2.5 rounded-md border text-[12.5px] font-medium transition-colors whitespace-nowrap disabled:opacity-45 ${
                      pageActionPanel === 'move'
                        ? 'border-[#C83228] bg-[#FDF2F2] dark:bg-red-950/35 text-[#C83228] dark:text-red-400'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <MoveVertical className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{t(locale, 'toolPageMove')}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="editor-page-delete"
                    disabled={pageBusy || activeFile.pageCount <= 1}
                    onClick={() => handlePageMutate({ kind: 'delete' })}
                    className="flex items-center gap-1.5 px-2 py-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-red-300 hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-[#C83228] dark:hover:text-red-400 disabled:opacity-45 text-[12.5px] font-medium transition-colors whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{t(locale, 'toolPageDelete')}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="editor-page-rotate-left"
                    disabled={pageBusy}
                    onClick={() => handlePageMutate({ kind: 'rotate-left' })}
                    className="flex items-center gap-1.5 px-2 py-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 text-[12.5px] font-medium transition-colors whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{t(locale, 'toolPageRotateLeft')}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="editor-page-rotate-right"
                    disabled={pageBusy}
                    onClick={() => handlePageMutate({ kind: 'rotate-right' })}
                    className="flex items-center gap-1.5 px-2 py-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 text-[12.5px] font-medium transition-colors whitespace-nowrap"
                  >
                    <RotateCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{t(locale, 'toolPageRotateRight')}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="editor-page-append"
                    disabled={pageBusy}
                    onClick={() => {
                      if (tool === 'crop') setTool('select');
                      setPageActionPanel((p) => (p === 'append' ? null : 'append'));
                    }}
                    aria-pressed={pageActionPanel === 'append'}
                    className={`flex items-center gap-1.5 px-2 py-2.5 rounded-md border text-[12.5px] font-medium transition-colors whitespace-nowrap disabled:opacity-45 ${
                      pageActionPanel === 'append'
                        ? 'border-[#C83228] bg-[#FDF2F2] dark:bg-red-950/35 text-[#C83228] dark:text-red-400'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <FilePlus2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{t(locale, 'toolPageAppend')}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="editor-page-crop"
                    disabled={pageBusy}
                    onClick={() => {
                      setPageActionPanel(null);
                      setTool(tool === 'crop' ? 'select' : 'crop');
                    }}
                    aria-pressed={tool === 'crop'}
                    className={`flex items-center gap-1.5 px-2 py-2.5 rounded-md border text-[12.5px] font-medium transition-colors whitespace-nowrap disabled:opacity-45 ${
                      tool === 'crop'
                        ? 'border-[#C83228] bg-[#FDF2F2] dark:bg-red-950/35 text-[#C83228] dark:text-red-400'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Crop className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{t(locale, 'toolPageCrop')}</span>
                  </button>
                </div>

                {/* Contextual Move panel */}
                {pageActionPanel === 'move' && (
                  <div
                    data-testid="page-move-panel"
                    className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2"
                  >
                    <label
                      htmlFor="page-move-target-select"
                      className="block text-[12px] font-medium text-slate-700 dark:text-slate-300"
                    >
                      {t(locale, 'pageMoveTarget', { current: pageNumber })}
                    </label>
                    <select
                      id="page-move-target-select"
                      value={moveTargetPage}
                      onChange={(e) => setMoveTargetPage(Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 text-[13px] font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-[#C83228] focus:outline-none"
                    >
                      {Array.from({ length: activeFile.pageCount }, (_, i) => i + 1).map(
                        (pos) => (
                          <option key={pos} value={pos}>
                            #{pos}
                          </option>
                        )
                      )}
                    </select>
                    <button
                      type="button"
                      data-testid="page-move-apply-btn"
                      disabled={pageBusy || moveTargetPage === pageNumber}
                      onClick={() =>
                        handlePageMutate({
                          kind: 'move',
                          targetPageNumber: moveTargetPage,
                        })
                      }
                      className="w-full px-3 py-1.5 rounded-md bg-[#C83228] hover:bg-[#A8251C] disabled:opacity-45 text-white text-[12.5px] font-medium whitespace-nowrap"
                    >
                      {t(locale, 'pageMoveApply')}
                    </button>
                  </div>
                )}

                {/* Contextual Append panel */}
                {pageActionPanel === 'append' && (
                  <div
                    data-testid="page-append-panel"
                    className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2.5"
                  >
                    <button
                      type="button"
                      data-testid="page-append-blank-btn"
                      disabled={pageBusy}
                      onClick={() => handlePageAppend()}
                      className="w-full px-3 py-2 rounded-md bg-[#C83228] hover:bg-[#A8251C] disabled:opacity-45 text-white text-[12.5px] font-medium whitespace-nowrap"
                    >
                      {t(locale, 'pageAppendBlank')}
                    </button>

                    {files.filter((f) => f.id !== activeFile.id).length > 0 && (
                      <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                        <label
                          htmlFor="page-append-source-select"
                          className="block text-[12px] font-medium text-slate-700 dark:text-slate-300"
                        >
                          {t(locale, 'pageAppendFromLib')}
                        </label>
                        <select
                          id="page-append-source-select"
                          value={appendSourceFileId}
                          onChange={(e) => setAppendSourceFileId(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-[12.5px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-[#C83228] focus:outline-none"
                        >
                          {files
                            .filter((f) => f.id !== activeFile.id)
                            .map((f) => (
                              <option key={f.id} value={f.id}>
                                {f.name} ({f.pageCount}p)
                              </option>
                            ))}
                        </select>
                        <button
                          type="button"
                          data-testid="page-append-lib-btn"
                          disabled={pageBusy || !appendSourceFileId}
                          onClick={() => handlePageAppend(appendSourceFileId)}
                          className="w-full px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 text-slate-800 dark:text-slate-200 text-[12.5px] font-medium whitespace-nowrap"
                        >
                          {t(locale, 'pageAppendApply')}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Contextual Crop panel */}
                {tool === 'crop' && (
                  <div
                    data-testid="page-crop-panel"
                    className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2"
                  >
                    <p className="text-[12px] text-slate-600 dark:text-slate-400 leading-snug">
                      {t(locale, 'pageCropHint')}
                    </p>
                    {pendingCropRect && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          data-testid="page-crop-apply-btn"
                          disabled={pageBusy}
                          onClick={handleApplyCrop}
                          className="flex-1 px-2.5 py-1.5 rounded-md bg-[#C83228] hover:bg-[#A8251C] disabled:opacity-45 text-white text-[12.5px] font-medium whitespace-nowrap"
                        >
                          {t(locale, 'pageCropApply')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingCropRect(null)}
                          className="px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-[12.5px] font-medium whitespace-nowrap"
                        >
                          {t(locale, 'pageCropClear')}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Contextual sub-options for Image / Form Field / Shape */}
            {tool === 'image' && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  className="w-full px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-[12.5px] font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap"
                >
                  {t(locale, 'editorUploadImageBtn')}
                </button>
                {pendingImage ? (
                  <p className="text-[12px] text-emerald-700 dark:text-emerald-400 leading-snug">
                    {t(locale, 'editorImageReady')}
                  </p>
                ) : (
                  <p className="text-[11.5px] text-slate-500 dark:text-slate-400 leading-snug">
                    {t(locale, 'editorImagePasteHint')}
                  </p>
                )}
              </div>
            )}

            {tool === 'signature' && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <button
                  type="button"
                  onClick={() => setSignatureModalOpen(true)}
                  className="w-full px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-[12.5px] font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap"
                >
                  {t(locale, 'signaturePadTitle')}
                </button>
                {pendingSignatureUrl && (
                  <p className="text-[12px] text-emerald-700 dark:text-emerald-400 leading-snug">
                    {t(locale, 'signatureReadyHint')}
                  </p>
                )}
              </div>
            )}

            {isFormToolActive && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                <p className="text-[12px] font-medium text-slate-500 dark:text-slate-400">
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
                          ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-700'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {tool === 'shape' && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShapeKind('rect')}
                  className={`flex-1 py-1.5 px-2 rounded text-[12px] font-medium ${
                    shapeKind === 'rect'
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {t(locale, 'shapeRect')}
                </button>
                <button
                  type="button"
                  onClick={() => setShapeKind('ellipse')}
                  className={`flex-1 py-1.5 px-2 rounded text-[12px] font-medium ${
                    shapeKind === 'ellipse'
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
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
              tool === 'highlight' ||
              tool === 'insert-caret' ||
              tool === 'strikeout' ||
              tool === 'underline') && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <p className="text-[12px] font-medium text-slate-500 dark:text-slate-400">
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
                            : 'border-slate-300 dark:border-slate-700'
                        }`}
                      />
                    )
                  )}
                </div>
              </div>
            )}

            {tool !== 'crop' && (
              <p className="text-[12px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-200 dark:border-slate-800 leading-snug">
                {tool === 'select'
                  ? t(locale, 'editorHintSelect')
                  : t(locale, 'editorHintClick')}
              </p>
            )}
          </div>
        </aside>

        {/* Center: Interactive PDF Canvas Surface */}
        <section className="xl:col-span-6 space-y-3">
          {/* Canvas toolbar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
                disabled={pageNumber <= 1}
                aria-label={t(locale, 'viewerPrevPage')}
                className="p-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 disabled:opacity-35"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <span className="text-[12.5px] font-mono tabular-nums text-slate-700 dark:text-slate-300 px-1.5">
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
                className="p-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 disabled:opacity-35"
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
                className="p-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
              >
                <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <span className="text-[12px] font-mono tabular-nums text-slate-600 dark:text-slate-400 w-10 text-center">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() =>
                  setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))
                }
                aria-label={t(locale, 'viewerZoomIn')}
                className="p-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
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
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-35 text-[12px] font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap"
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
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-35 text-[12px] font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap"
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
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-35 text-[12px] font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap"
              >
                {t(locale, 'editorClearPage')}
              </button>
            </div>
          </div>

          {/* Interactive stage */}
          <div className="bg-[#EAECEF] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-5 overflow-auto min-h-[600px] flex justify-center items-start">
            <div
              className="relative bg-white shadow-md border border-slate-300 dark:border-slate-700 select-none"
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
                      width: ann.width,
                      height: ann.height,
                    });
                  };

                  const startResize = (
                    corner: ResizeCorner,
                    e: ReactMouseEvent,
                    lockAspect: boolean
                  ) => {
                    e.stopPropagation();
                    e.preventDefault();
                    setSelectedId(ann.id);
                    const natAspect =
                      ann.naturalWidth && ann.naturalHeight
                        ? ann.naturalWidth / ann.naturalHeight
                        : (ann.width * canvasBox.width) /
                          Math.max(1, ann.height * canvasBox.height);
                    setResizingItem({
                      id: ann.id,
                      corner,
                      origX: ann.x,
                      origY: ann.y,
                      origW: ann.width,
                      origH: ann.height,
                      lockAspect,
                      pixelAspect: natAspect,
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
                            : 'border border-dashed border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {isSel && isSelectMode && (
                          <>
                            {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
                              <span
                                key={corner}
                                data-testid={`whiteout-resize-${corner}`}
                                onMouseDown={(e) => startResize(corner, e, false)}
                                className={`absolute w-2.5 h-2.5 bg-white border-2 border-[#C83228] rounded-[2px] z-30 ${
                                  corner === 'nw'
                                    ? '-top-1.5 -left-1.5 cursor-nwse-resize'
                                    : corner === 'ne'
                                    ? '-top-1.5 -right-1.5 cursor-nesw-resize'
                                    : corner === 'sw'
                                    ? '-bottom-1.5 -left-1.5 cursor-nesw-resize'
                                    : '-bottom-1.5 -right-1.5 cursor-nwse-resize'
                                }`}
                              />
                            ))}
                          </>
                        )}
                      </div>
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

                  if (ann.type === 'strikeout') {
                    return (
                      <div
                        key={ann.id}
                        data-testid="editor-item-strikeout"
                        onMouseDown={isSelectMode ? startDrag : undefined}
                        style={boxStyle}
                        className={`absolute flex items-center z-[9] ${
                          isSelectMode ? 'pointer-events-auto cursor-move' : 'pointer-events-none'
                        } ${isSel ? 'ring-1 ring-[#C83228] bg-red-50/20' : ''}`}
                      >
                        <span
                          className="block w-full rounded-full"
                          style={{
                            height: `${Math.max(2, ann.strokeWidth ?? 2)}px`,
                            backgroundColor: ann.color ?? '#C83228',
                          }}
                        />
                      </div>
                    );
                  }

                  if (ann.type === 'underline') {
                    return (
                      <div
                        key={ann.id}
                        data-testid="editor-item-underline"
                        onMouseDown={isSelectMode ? startDrag : undefined}
                        style={boxStyle}
                        className={`absolute flex items-end z-[9] ${
                          isSelectMode ? 'pointer-events-auto cursor-move' : 'pointer-events-none'
                        } ${isSel ? 'ring-1 ring-[#C83228] bg-blue-50/20' : ''}`}
                      >
                        <span
                          className="block w-full rounded-full"
                          style={{
                            height: `${Math.max(2, ann.strokeWidth ?? 2)}px`,
                            backgroundColor: ann.color ?? '#1D4ED8',
                          }}
                        />
                      </div>
                    );
                  }

                  if (ann.type === 'insert-caret') {
                    const caretPlaceholder =
                      locale === 'pt-BR'
                        ? 'Texto inserido...'
                        : locale === 'ko-KO'
                        ? '삽입할 텍스트...'
                        : 'Insert text...';
                    return (
                      <div
                        key={ann.id}
                        data-testid="editor-item-insert-caret"
                        style={{
                          left: `${ann.x * 100}%`,
                          top: `${ann.y * 100}%`,
                          width: `${ann.width * 100}%`,
                        }}
                        className={`absolute flex items-center gap-1 rounded-[2px] px-1 py-0.5 bg-white/90 border ${
                          isSel
                            ? 'ring-2 ring-[#C83228] border-[#C83228] z-20'
                            : 'border-dashed border-red-300 z-10'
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
                              <span>{t(locale, 'toolInsertCaret')}</span>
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
                        <span
                          onMouseDown={startDrag}
                          style={{ color: ann.color ?? '#C83228' }}
                          className="font-mono font-bold text-[14px] leading-none cursor-move select-none shrink-0"
                          aria-hidden="true"
                        >
                          ^
                        </span>
                        <input
                          type="text"
                          data-testid="editor-inline-insert-caret"
                          aria-label={t(locale, 'toolInsertCaret')}
                          autoFocus={editingId === ann.id}
                          value={ann.text ?? ''}
                          placeholder={caretPlaceholder}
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
                          style={{
                            color: ann.color ?? '#C83228',
                            fontSize: `${Math.round((ann.fontSize ?? 12) * zoom)}px`,
                          }}
                          className="w-full bg-transparent font-semibold leading-snug focus:outline-none placeholder:text-slate-400 dark:placeholder:text-slate-500 cursor-text"
                        />
                      </div>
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
                            ? 'ring-2 ring-[#C83228] bg-white/90 dark:bg-slate-900/90 rounded-[2px] z-20'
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
                          className="block w-full bg-transparent px-1.5 py-0.5 leading-snug resize-none overflow-hidden focus:outline-none placeholder:text-slate-400 dark:placeholder:text-slate-500 cursor-text"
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
                          <Move className="w-2.5 h-2.5 text-amber-900 dark:text-amber-200" aria-hidden="true" />
                          {isSel && (
                            <button
                              type="button"
                              onMouseDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                removeAnnotation(ann.id);
                              }}
                              aria-label={t(locale, 'editorDeleteItem')}
                              className="text-amber-950 hover:text-[#C83228] dark:hover:text-red-400"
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
                        className={`absolute cursor-move overflow-visible ${
                          isSel
                            ? 'ring-2 ring-[#C83228] z-20'
                            : 'hover:ring-1 hover:ring-slate-400 z-10'
                        }`}
                      >
                        {isSel && (
                          <div className="absolute -top-6 left-0 flex items-center gap-1 bg-[#C83228] text-white rounded-t px-1.5 py-0.5 text-[10.5px] font-medium select-none shadow-xs whitespace-nowrap">
                            <span
                              onMouseDown={startDrag}
                              title={t(locale, 'toolSelect')}
                              className="inline-flex items-center gap-1 cursor-move pr-1"
                            >
                              <Move className="w-3 h-3" aria-hidden="true" />
                              <span>{t(locale, 'toolImage')}</span>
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

                        <div className="w-full h-full overflow-hidden">
                          <img
                            src={ann.imageDataUrl}
                            alt={t(locale, 'toolImage')}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain pointer-events-none select-none"
                          />
                        </div>

                        {isSel && (
                          <>
                            {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
                              <span
                                key={corner}
                                data-testid={`resize-handle-${corner}`}
                                onMouseDown={(e) =>
                                  startResize(corner, e, keepAspect && !e.shiftKey)
                                }
                                className={`absolute w-3 h-3 bg-white border-2 border-[#C83228] rounded-[2px] shadow-xs z-30 ${
                                  corner === 'nw'
                                    ? '-top-1.5 -left-1.5 cursor-nwse-resize'
                                    : corner === 'ne'
                                    ? '-top-1.5 -right-1.5 cursor-nesw-resize'
                                    : corner === 'sw'
                                    ? '-bottom-1.5 -left-1.5 cursor-nesw-resize'
                                    : '-bottom-1.5 -right-1.5 cursor-nwse-resize'
                                }`}
                              />
                            ))}
                          </>
                        )}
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
                          isSel ? 'ring-2 ring-[#C83228] z-20' : 'z-10'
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
                          className="w-full h-full bg-transparent px-2 text-[11.5px] font-mono text-slate-800 dark:text-slate-200 placeholder:text-slate-500 focus:outline-none cursor-text"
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
                          isSel ? 'ring-2 ring-[#C83228] z-20' : 'z-10'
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
                          isSel ? 'ring-2 ring-[#C83228] z-20' : 'z-10'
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

                {/* Interactive crop selection marquee */}
                {tool === 'crop' && pendingCropRect && (
                  <div className="absolute inset-0 overflow-hidden pointer-events-none z-25">
                    <div
                      data-testid="editor-crop-marquee"
                      style={{
                        left: `${pendingCropRect.x * 100}%`,
                        top: `${pendingCropRect.y * 100}%`,
                        width: `${pendingCropRect.width * 100}%`,
                        height: `${pendingCropRect.height * 100}%`,
                        boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.38)',
                      }}
                      className="absolute border-2 border-dashed border-[#C83228] bg-transparent"
                    />
                  </div>
                )}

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
                        ? 'bg-white dark:bg-slate-900 border border-dashed border-[#C83228]'
                        : tool === 'highlight'
                        ? 'bg-yellow-300/45 border border-amber-400'
                        : tool === 'strikeout'
                        ? 'bg-red-100/35 border border-dashed border-[#C83228] flex items-center'
                        : tool === 'underline'
                        ? 'bg-blue-100/25 border-b-2 border-[#1D4ED8]'
                        : tool === 'crop'
                        ? 'bg-red-50/15 border-2 border-dashed border-[#C83228]'
                        : tool === 'image'
                        ? 'bg-red-50/35 border-2 border-dashed border-[#C83228]'
                        : 'border-2 border-[#C83228]'
                    }`}
                  >
                    {tool === 'strikeout' && (
                      <span className="block w-full h-[2px] bg-[#C83228]" />
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Right Column: Selected Element Inspector */}
        <aside className="xl:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 space-y-0.5">
            <h2 className="text-[14.5px] font-semibold text-slate-900 dark:text-slate-100">
              {t(locale, 'editorInspectorTitle')}
            </h2>
            {annotations.length > 0 && (
              <p
                data-testid="editor-pending-count"
                className="text-[12px] font-mono tabular-nums text-[#C83228] dark:text-red-400"
              >
                {t(locale, 'editorPendingCount', { count: annotations.length })}
              </p>
            )}
          </div>

          <div className="p-4 space-y-4">
            {!selectedAnnotation ? (
              <p className="text-[13px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {t(locale, 'editorNoSelection')}
              </p>
            ) : (
              <>
                {(selectedAnnotation.type === 'text' ||
                  selectedAnnotation.type === 'note' ||
                  selectedAnnotation.type === 'insert-caret') && (
                  <div className="space-y-3">
                    <div>
                      <label
                        htmlFor="inspector-text"
                        className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1"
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
                        className="w-full px-2.5 py-1.5 text-[13px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-[#C83228] focus:outline-none"
                      />
                    </div>

                    {(selectedAnnotation.type === 'text' ||
                      selectedAnnotation.type === 'insert-caret') && (
                      <>
                        {selectedAnnotation.type === 'text' && (
                          <div className="grid grid-cols-2 gap-2.5">
                            <div>
                              <label
                                htmlFor="inspector-fontsize"
                                className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1"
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
                                className="w-full px-2.5 py-1.5 text-[13px] font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700"
                              />
                            </div>
                            <div className="flex items-end">
                              <label className="inline-flex items-center gap-2 text-[13px] text-slate-700 dark:text-slate-300 pb-2 cursor-pointer">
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
                        )}

                        <div>
                          <p className="text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1.5">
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
                                    : 'border-slate-300 dark:border-slate-700'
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
                        className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1"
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
                        className="w-full px-2.5 py-1.5 text-[13px] rounded border border-slate-300 dark:border-slate-700"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="inspector-link-url"
                        className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1"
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
                        className="w-full px-2.5 py-1.5 text-[13px] font-mono rounded border border-slate-300 dark:border-slate-700"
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
                        className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1"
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
                        className="w-full px-2.5 py-1.5 text-[13px] font-mono rounded border border-slate-300 dark:border-slate-700"
                      />
                    </div>

                    {selectedAnnotation.type === 'form-text' && (
                      <div>
                        <label
                          htmlFor="inspector-field-default"
                          className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1"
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
                          className="w-full px-2.5 py-1.5 text-[13px] rounded border border-slate-300 dark:border-slate-700"
                        />
                      </div>
                    )}

                    {selectedAnnotation.type === 'form-checkbox' && (
                      <label className="inline-flex items-center gap-2 text-[13px] text-slate-700 dark:text-slate-300 cursor-pointer">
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
                          className="block text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1"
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
                          className="w-full px-2.5 py-1.5 text-[12.5px] rounded border border-slate-300 dark:border-slate-700"
                        />
                      </div>
                    )}
                  </div>
                )}

                {(selectedAnnotation.type === 'freehand' ||
                  selectedAnnotation.type === 'shape' ||
                  selectedAnnotation.type === 'strikeout' ||
                  selectedAnnotation.type === 'underline') && (
                  <div className="space-y-3">
                    <div>
                      <label
                        htmlFor="inspector-stroke"
                        className="flex items-center justify-between text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                      >
                        <span>{t(locale, 'editorStrokeWidth')}</span>
                        <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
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
                    <div>
                      <p className="text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1.5">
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
                                : 'border-slate-300 dark:border-slate-700'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {selectedAnnotation.type === 'image' && (
                  <div className="space-y-3" data-testid="inspector-image-controls">
                    <div>
                      <label
                        htmlFor="inspector-img-width"
                        className="flex items-center justify-between text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                      >
                        <span>{t(locale, 'editorImageWidth')}</span>
                        <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {Math.round(selectedAnnotation.width * 100)}%
                        </span>
                      </label>
                      <input
                        id="inspector-img-width"
                        type="range"
                        min={5}
                        max={95}
                        step={1}
                        value={Math.round(selectedAnnotation.width * 100)}
                        onChange={(e) => {
                          const nextW = Math.min(
                            1 - selectedAnnotation.x,
                            Number(e.target.value) / 100
                          );
                          if (keepAspect) {
                            const natAspect =
                              selectedAnnotation.naturalWidth &&
                              selectedAnnotation.naturalHeight
                                ? selectedAnnotation.naturalWidth /
                                  selectedAnnotation.naturalHeight
                                : (selectedAnnotation.width * canvasBox.width) /
                                  Math.max(
                                    1,
                                    selectedAnnotation.height * canvasBox.height
                                  );
                            const pageRatio =
                              canvasBox.width / Math.max(1, canvasBox.height);
                            const nextH = Math.min(
                              1 - selectedAnnotation.y,
                              Math.max(0.03, (nextW * pageRatio) / natAspect)
                            );
                            updateAnnotation(selectedAnnotation.id, {
                              width: nextW,
                              height: nextH,
                            });
                          } else {
                            updateAnnotation(selectedAnnotation.id, { width: nextW });
                          }
                        }}
                        className="w-full accent-[#C83228]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="inspector-img-height"
                        className="flex items-center justify-between text-[12px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                      >
                        <span>{t(locale, 'editorImageHeight')}</span>
                        <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {Math.round(selectedAnnotation.height * 100)}%
                        </span>
                      </label>
                      <input
                        id="inspector-img-height"
                        type="range"
                        min={3}
                        max={95}
                        step={1}
                        value={Math.round(selectedAnnotation.height * 100)}
                        onChange={(e) => {
                          const nextH = Math.min(
                            1 - selectedAnnotation.y,
                            Number(e.target.value) / 100
                          );
                          if (keepAspect) {
                            const natAspect =
                              selectedAnnotation.naturalWidth &&
                              selectedAnnotation.naturalHeight
                                ? selectedAnnotation.naturalWidth /
                                  selectedAnnotation.naturalHeight
                                : (selectedAnnotation.width * canvasBox.width) /
                                  Math.max(
                                    1,
                                    selectedAnnotation.height * canvasBox.height
                                  );
                            const pageRatio =
                              canvasBox.width / Math.max(1, canvasBox.height);
                            const nextW = Math.min(
                              1 - selectedAnnotation.x,
                              Math.max(0.04, (nextH * natAspect) / pageRatio)
                            );
                            updateAnnotation(selectedAnnotation.id, {
                              width: nextW,
                              height: nextH,
                            });
                          } else {
                            updateAnnotation(selectedAnnotation.id, { height: nextH });
                          }
                        }}
                        className="w-full accent-[#C83228]"
                      />
                    </div>

                    <label className="inline-flex items-center gap-2 text-[12.5px] text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={keepAspect}
                        onChange={(e) => setKeepAspect(e.target.checked)}
                        className="w-4 h-4 accent-[#C83228]"
                      />
                      <span>{t(locale, 'editorKeepAspect')}</span>
                    </label>

                    {pageWhiteouts.length > 0 && (
                      <button
                        type="button"
                        data-testid="inspector-fit-whiteout-btn"
                        onClick={() => {
                          const targetWo = findBestWhiteoutForImage(selectedAnnotation);
                          if (!targetWo) return;
                          const placement = computeNormalizedImagePlacement({
                            anchorX: targetWo.x + targetWo.width / 2,
                            anchorY: targetWo.y + targetWo.height / 2,
                            naturalWidth:
                              selectedAnnotation.naturalWidth ??
                              Math.round(selectedAnnotation.width * canvasBox.width),
                            naturalHeight:
                              selectedAnnotation.naturalHeight ??
                              Math.round(selectedAnnotation.height * canvasBox.height),
                            pageWidth: canvasBox.width,
                            pageHeight: canvasBox.height,
                            targetWhiteout: targetWo,
                          });
                          updateAnnotation(selectedAnnotation.id, placement);
                        }}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-[12.5px] font-medium whitespace-nowrap"
                      >
                        <Maximize2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{t(locale, 'editorImageFitWhiteout')}</span>
                      </button>
                    )}
                  </div>
                )}

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => removeAnnotation(selectedAnnotation.id)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-950/70 text-[#C83228] dark:text-red-400 text-[13px] font-medium whitespace-nowrap"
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
