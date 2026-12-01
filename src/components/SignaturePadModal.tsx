import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { Check, Eraser, PenTool, Trash2, Type, X } from 'lucide-react';
import type { Locale, SavedSignature } from '../types/pdf';
import { t } from '../i18n/translations';

const SIGNATURE_STORAGE_KEY = 'pdfcraft_saved_signatures_v1';

export function loadSavedSignatures(): SavedSignature[] {
  try {
    const raw = window.localStorage.getItem(SIGNATURE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedSignature =>
        typeof item?.id === 'string' && typeof item?.dataUrl === 'string'
    );
  } catch {
    return [];
  }
}

function persistSignatures(list: SavedSignature[]): void {
  try {
    window.localStorage.setItem(SIGNATURE_STORAGE_KEY, JSON.stringify(list.slice(0, 12)));
  } catch {
    // Ignore storage quota issues cleanly
  }
}

interface SignaturePadModalProps {
  locale: Locale;
  onSelectSignature: (dataUrl: string) => void;
  onClose: () => void;
}

export function SignaturePadModal({
  locale,
  onSelectSignature,
  onClose,
}: SignaturePadModalProps) {
  const [mode, setMode] = useState<'draw' | 'type'>('draw');
  const [inkColor, setInkColor] = useState('#0F172A');
  const [typedName, setTypedName] = useState('');
  const [savedList, setSavedList] = useState<SavedSignature[]>(() =>
    loadSavedSignatures()
  );
  const [hasStrokes, setHasStrokes] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = inkColor;
  }, [inkColor, mode]);

  const getCanvasPoint = (e: ReactMouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handleMouseDown = (e: ReactMouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const pt = getCanvasPoint(e);
    drawingRef.current = true;
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    setHasStrokes(true);
  };

  const handleMouseMove = (e: ReactMouseEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const pt = getCanvasPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handleMouseUp = () => {
    drawingRef.current = false;
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasStrokes(false);
    setTypedName('');
  };

  const renderTypedSignatureDataUrl = (text: string): string => {
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 140;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = inkColor;
      ctx.font = 'italic 46px Georgia, "Times New Roman", serif';
      ctx.textBaseline = 'middle';
      ctx.fillText(text.trim(), 18, 74, canvas.width - 36);
    }
    return canvas.toDataURL('image/png');
  };

  const handleSaveAndUse = () => {
    let dataUrl = '';
    let label = '';

    if (mode === 'draw') {
      if (!canvasRef.current || !hasStrokes) return;
      dataUrl = canvasRef.current.toDataURL('image/png');
      label = `${t(locale, 'toolSignature')} ${savedList.length + 1}`;
    } else {
      if (!typedName.trim()) return;
      dataUrl = renderTypedSignatureDataUrl(typedName);
      label = typedName.trim();
    }

    const entry: SavedSignature = {
      id: `sig-${Date.now()}`,
      name: label,
      dataUrl,
      createdAt: Date.now(),
    };
    const next = [entry, ...savedList];
    setSavedList(next);
    persistSignatures(next);
    onSelectSignature(dataUrl);
  };

  const handleRemoveSaved = (id: string) => {
    const next = savedList.filter((item) => item.id !== id);
    setSavedList(next);
    persistSignatures(next);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t(locale, 'signaturePadTitle')}
      data-testid="signature-pad-modal"
      className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-full max-w-lg overflow-hidden shadow-xl">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <h2 className="text-[15.5px] font-semibold text-slate-900 dark:text-slate-100">
            {t(locale, 'signaturePadTitle')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t(locale, 'cancel')}
            className="p-1 rounded text-slate-400 dark:text-slate-500 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Mode tabs & ink swatches */}
          <div className="flex items-center justify-between gap-3">
            <div className="inline-flex items-center p-0.5 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setMode('draw')}
                aria-pressed={mode === 'draw'}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded text-[12.5px] font-medium whitespace-nowrap ${
                  mode === 'draw'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <PenTool className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t(locale, 'signatureDrawTab')}</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('type')}
                aria-pressed={mode === 'type'}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded text-[12.5px] font-medium whitespace-nowrap ${
                  mode === 'type'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Type className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t(locale, 'signatureTypeTab')}</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {['#0F172A', '#1D4ED8', '#C83228'].map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setInkColor(hex)}
                  aria-label={hex}
                  className={`w-5 h-5 rounded-full border ${
                    inkColor === hex
                      ? 'ring-2 ring-offset-1 ring-slate-900 border-white'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>

          {mode === 'draw' ? (
            <div className="border border-slate-300 dark:border-slate-700 rounded-md bg-slate-50/50 overflow-hidden">
              <canvas
                ref={canvasRef}
                data-testid="signature-draw-canvas"
                width={480}
                height={150}
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUp}
                onMouseLeave={handleMouseUp}
                className="w-full h-[150px] block cursor-crosshair bg-white"
              />
            </div>
          ) : (
            <div className="space-y-3">
              <input
                type="text"
                data-testid="signature-type-input"
                value={typedName}
                onChange={(e) => setTypedName(e.target.value)}
                placeholder={t(locale, 'signatureTypePlaceholder')}
                className="w-full px-3 py-2 text-[14px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-[#C83228] focus:outline-none"
              />
              <div
                className="h-[100px] rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/50 flex items-center px-5 overflow-hidden"
                style={{
                  color: inkColor,
                  fontFamily: 'Georgia, "Times New Roman", serif',
                  fontStyle: 'italic',
                  fontSize: '36px',
                }}
              >
                <span className="truncate">{typedName || 'Helena Duarte'}</span>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[13px] font-medium text-slate-700 dark:text-slate-300"
            >
              <Eraser className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t(locale, 'signatureClear')}</span>
            </button>

            <button
              type="button"
              data-testid="signature-save-use-btn"
              onClick={handleSaveAndUse}
              disabled={mode === 'draw' ? !hasStrokes : !typedName.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-[#C83228] hover:bg-[#A8251C] disabled:opacity-45 text-white text-[13px] font-medium whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t(locale, 'signatureSaveUse')}</span>
            </button>
          </div>

          {/* Saved Reusable Signatures */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <p className="text-[12px] font-medium text-slate-600 dark:text-slate-400">
              {t(locale, 'signatureSavedList')}
            </p>
            {savedList.length === 0 ? (
              <p className="text-[12.5px] text-slate-400 dark:text-slate-500">
                {t(locale, 'signatureEmpty')}
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2 max-h-36 overflow-y-auto">
                {savedList.map((sig) => (
                  <div
                    key={sig.id}
                    className="group border border-slate-200 dark:border-slate-800 rounded-md p-2 bg-white dark:bg-slate-900 hover:border-[#C83228] flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectSignature(sig.dataUrl)}
                      className="flex-1 min-w-0 h-10 flex items-center justify-start overflow-hidden"
                      title={sig.name}
                    >
                      <img
                        src={sig.dataUrl}
                        alt={sig.name}
                        className="max-h-9 max-w-full object-contain"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveSaved(sig.id)}
                      aria-label={t(locale, 'actionDelete')}
                      className="p-1 rounded text-slate-400 dark:text-slate-500 hover:text-[#C83228] dark:hover:text-red-400 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
