import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  RotateCcw,
  RotateCw,
  Save,
  Scissors,
  Trash2,
  Undo2,
} from 'lucide-react';
import type { Locale, ManagedPdfFile, PagePlanItem } from '../types/pdf';
import { formatBytes, t } from '../i18n/translations';
import {
  ensurePdfExtension,
  parsePageRange,
  splitPdfDocument,
  transformPdfPages,
} from '../lib/pdfEngine';
import { PdfThumbnail } from './PdfThumbnail';

interface PageOrganizerProps {
  locale: Locale;
  files: ManagedPdfFile[];
  activeFileId: string | null;
  onSelectFile: (fileId: string) => void;
  onReplaceFileBytes: (
    fileId: string,
    bytes: Uint8Array,
    pageCount: number
  ) => Promise<void>;
  onCreateDerivedFile: (
    bytes: Uint8Array,
    name: string,
    folderId: string,
    pageCount: number
  ) => Promise<ManagedPdfFile>;
  onNotify: (tone: 'success' | 'error' | 'info', message: string) => void;
}

function buildInitialPlan(file: ManagedPdfFile): PagePlanItem[] {
  return Array.from({ length: file.pageCount }, (_, idx) => ({
    planId: `${file.id}-${idx}`,
    sourceIndex: idx,
    rotationDelta: 0,
  }));
}

export function PageOrganizer({
  locale,
  files,
  activeFileId,
  onSelectFile,
  onReplaceFileBytes,
  onCreateDerivedFile,
  onNotify,
}: PageOrganizerProps) {
  const activeFile = useMemo(
    () => files.find((f) => f.id === activeFileId) ?? files[0] ?? null,
    [files, activeFileId]
  );

  const [plan, setPlan] = useState<PagePlanItem[]>(() =>
    activeFile ? buildInitialPlan(activeFile) : []
  );
  const [selectedPlanIds, setSelectedPlanIds] = useState<string[]>([]);
  const [splitRange, setSplitRange] = useState('1-2');
  const [splitOutputName, setSplitOutputName] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (activeFile) {
      setPlan(buildInitialPlan(activeFile));
      setSelectedPlanIds([]);
      const base = activeFile.name.replace(/\.pdf$/i, '');
      setSplitOutputName(`${base}_extract.pdf`);
      setSplitRange(activeFile.pageCount > 1 ? '1-2' : '1');
    } else {
      setPlan([]);
      setSelectedPlanIds([]);
    }
  }, [activeFile?.id, activeFile?.updatedAt]);

  const isDirty = useMemo(() => {
    if (!activeFile) return false;
    if (plan.length !== activeFile.pageCount) return true;
    return plan.some(
      (item, idx) => item.sourceIndex !== idx || item.rotationDelta % 360 !== 0
    );
  }, [activeFile, plan]);

  const rotatePage = (planId: string, delta: number) => {
    setPlan((prev) =>
      prev.map((item) =>
        item.planId === planId
          ? { ...item, rotationDelta: (item.rotationDelta + delta + 360) % 360 }
          : item
      )
    );
  };

  const rotateAllRight = () => {
    setPlan((prev) =>
      prev.map((item) => ({
        ...item,
        rotationDelta: (item.rotationDelta + 90) % 360,
      }))
    );
  };

  const movePage = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= plan.length) return;
    setPlan((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
  };

  const duplicatePage = (index: number) => {
    setPlan((prev) => {
      const copy = [...prev];
      const target = copy[index];
      copy.splice(index + 1, 0, {
        ...target,
        planId: `${target.planId}-dup-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      });
      return copy;
    });
  };

  const removePage = (planId: string) => {
    if (plan.length <= 1) {
      onNotify('error', t(locale, 'organizeErrorEmpty'));
      return;
    }
    setPlan((prev) => prev.filter((item) => item.planId !== planId));
    setSelectedPlanIds((prev) => prev.filter((id) => id !== planId));
  };

  const toggleSelectPage = (planId: string) => {
    setSelectedPlanIds((prev) =>
      prev.includes(planId) ? prev.filter((id) => id !== planId) : [...prev, planId]
    );
  };

  const applySelectedToSplitRange = () => {
    const positions: number[] = [];
    plan.forEach((item, idx) => {
      if (selectedPlanIds.includes(item.planId)) {
        positions.push(idx + 1);
      }
    });
    if (positions.length > 0) {
      setSplitRange(positions.join(', '));
    }
  };

  const handleSave = async (asCopy: boolean) => {
    if (!activeFile) return;
    if (plan.length === 0) {
      onNotify('error', t(locale, 'organizeErrorEmpty'));
      return;
    }
    setBusy(true);
    try {
      const transformed = await transformPdfPages(activeFile.bytes, plan);
      if (asCopy) {
        const base = activeFile.name.replace(/\.pdf$/i, '');
        const copyName = ensurePdfExtension(`${base}_edited`);
        const created = await onCreateDerivedFile(
          transformed.bytes,
          copyName,
          activeFile.folderId,
          transformed.pageCount
        );
        onSelectFile(created.id);
        onNotify('success', t(locale, 'organizeSavedCopy', { name: created.name }));
      } else {
        await onReplaceFileBytes(activeFile.id, transformed.bytes, transformed.pageCount);
        onNotify(
          'success',
          t(locale, 'organizeSaved', {
            name: activeFile.name,
            pages: transformed.pageCount,
          })
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSplitExtract = async () => {
    if (!activeFile) return;
    const parsed = parsePageRange(splitRange, plan.length);
    if (!parsed.valid) {
      onNotify(
        'error',
        t(locale, 'mergeErrorRange', {
          name: activeFile.name,
          max: plan.length,
        })
      );
      return;
    }

    setBusy(true);
    try {
      // First apply current page plan so extraction honors visual order/rotations
      const sourceBytes = isDirty
        ? (await transformPdfPages(activeFile.bytes, plan)).bytes
        : activeFile.bytes;

      const outputName = ensurePdfExtension(
        splitOutputName || `${activeFile.name.replace(/\.pdf$/i, '')}_extract.pdf`
      );
      const extracted = await splitPdfDocument(
        sourceBytes,
        parsed.indices,
        outputName.replace(/\.pdf$/i, '')
      );
      const created = await onCreateDerivedFile(
        extracted.bytes,
        outputName,
        activeFile.folderId,
        extracted.pageCount
      );
      onNotify(
        'success',
        t(locale, 'splitSuccess', {
          name: created.name,
          pages: created.pageCount,
        })
      );
    } finally {
      setBusy(false);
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

  return (
    <div className="max-w-[1220px] mx-auto px-4 sm:px-6 lg:px-8 py-7 space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-[24px] sm:text-[28px] font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {t(locale, 'organizeTitle')}
          </h1>
          <p className="text-[14.5px] text-slate-600 dark:text-slate-400 max-w-2xl">
            {t(locale, 'organizeLead')}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2 shrink-0">
          <label
            htmlFor="organizer-file-select"
            className="text-[12.5px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap"
          >
            {t(locale, 'selectDocumentLabel')}
          </label>
          <select
            id="organizer-file-select"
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

      {/* Action bar for page mutations */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-[13px] text-slate-600 dark:text-slate-400 font-mono tabular-nums">
          <span className="font-sans font-medium text-slate-900 dark:text-slate-100 truncate max-w-[260px]">
            {activeFile.name}
          </span>
          <span aria-hidden="true">·</span>
          <span>{t(locale, 'pagesUnit', { count: plan.length })}</span>
          <span aria-hidden="true">·</span>
          <span>{formatBytes(activeFile.size, locale)}</span>
          {isDirty && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-sans font-medium text-[#C83228] dark:text-red-400">
                {t(locale, 'unsavedChangesNotice', { count: plan.length })}
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={rotateAllRight}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-[13px] font-medium whitespace-nowrap"
          >
            <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t(locale, 'rotateAllRight')}</span>
          </button>

          {isDirty && (
            <button
              type="button"
              onClick={() => setPlan(buildInitialPlan(activeFile))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-[13px] font-medium whitespace-nowrap"
            >
              <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t(locale, 'resetChanges')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => handleSave(true)}
            disabled={busy || !isDirty}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 text-slate-800 dark:text-slate-200 text-[13px] font-medium whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t(locale, 'saveAsCopy')}</span>
          </button>

          <button
            type="button"
            onClick={() => handleSave(false)}
            disabled={busy || !isDirty}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#C83228] hover:bg-[#A8251C] disabled:opacity-45 text-white text-[13px] font-medium whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{busy ? t(locale, 'savingChanges') : t(locale, 'saveChanges')}</span>
          </button>
        </div>
      </div>

      {/* Split & Extract strip */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">
            {t(locale, 'splitSectionTitle')}
          </h2>
          {selectedPlanIds.length > 0 && (
            <button
              type="button"
              onClick={applySelectedToSplitRange}
              className="text-[12.5px] font-medium text-[#C83228] dark:text-red-400 hover:underline whitespace-nowrap"
            >
              {t(locale, 'splitUseSelected', { count: selectedPlanIds.length })}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-4">
            <label
              htmlFor="split-range-input"
              className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              {t(locale, 'splitRangeLabel')}
            </label>
            <input
              id="split-range-input"
              type="text"
              value={splitRange}
              onChange={(e) => setSplitRange(e.target.value)}
              placeholder={t(locale, 'splitRangePlaceholder')}
              className="w-full px-3 py-2 text-[13.5px] font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-[#C83228] focus:outline-none"
            />
          </div>

          <div className="md:col-span-5">
            <label
              htmlFor="split-output-input"
              className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              {t(locale, 'splitOutputName')}
            </label>
            <input
              id="split-output-input"
              type="text"
              value={splitOutputName}
              onChange={(e) => setSplitOutputName(e.target.value)}
              className="w-full px-3 py-2 text-[13.5px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-[#C83228] focus:outline-none"
            />
          </div>

          <div className="md:col-span-3">
            <button
              type="button"
              onClick={handleSplitExtract}
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-50 text-white dark:text-slate-900 text-[13.5px] font-medium whitespace-nowrap"
            >
              <Scissors className="w-4 h-4" aria-hidden="true" />
              <span>{t(locale, 'splitRunAction')}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Visual Page Grid */}
      <div
        data-testid="organizer-page-grid"
        className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5"
      >
        {plan.map((item, idx) => {
          const isSelected = selectedPlanIds.includes(item.planId);
          return (
            <article
              key={item.planId}
              data-testid="organizer-page-card"
              className={`bg-white dark:bg-slate-900 border rounded-lg overflow-hidden flex flex-col transition-colors ${
                isSelected ? 'border-[#C83228]' : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 cursor-pointer text-[13px] font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleSelectPage(item.planId)}
                    aria-label={t(locale, 'selectPage', { num: idx + 1 })}
                    className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 accent-[#C83228]"
                  />
                  <span>{t(locale, 'pageLabel', { num: idx + 1 })}</span>
                </label>

                <span className="text-[11.5px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {t(locale, 'originalPageHint', { num: item.sourceIndex + 1 })}
                  {item.rotationDelta !== 0 ? ` · ${item.rotationDelta}°` : ''}
                </span>
              </div>

              <div className="p-4 bg-slate-100/70 flex items-center justify-center">
                <div className="w-[152px] h-[214px] border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
                  <PdfThumbnail
                    fileId={activeFile.id}
                    updatedAt={activeFile.updatedAt}
                    bytes={activeFile.bytes}
                    pageNumber={item.sourceIndex + 1}
                    rotationDelta={item.rotationDelta}
                    targetWidth={210}
                    alt={t(locale, 'pageLabel', { num: idx + 1 })}
                    className="w-full h-full"
                  />
                </div>
              </div>

              <div className="px-2.5 py-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-1">
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => movePage(idx, -1)}
                    disabled={idx === 0}
                    aria-label={`${t(locale, 'moveLeft')} ${idx + 1}`}
                    title={t(locale, 'moveLeft')}
                    className="p-1.5 rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => movePage(idx, 1)}
                    disabled={idx === plan.length - 1}
                    aria-label={`${t(locale, 'moveRight')} ${idx + 1}`}
                    title={t(locale, 'moveRight')}
                    className="p-1.5 rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30"
                  >
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>

                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => rotatePage(item.planId, -90)}
                    aria-label={`${t(locale, 'rotateLeft')} ${idx + 1}`}
                    title={t(locale, 'rotateLeft')}
                    className="p-1.5 rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => rotatePage(item.planId, 90)}
                    aria-label={`${t(locale, 'rotateRight')} ${idx + 1}`}
                    title={t(locale, 'rotateRight')}
                    className="p-1.5 rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => duplicatePage(idx)}
                    aria-label={`${t(locale, 'duplicatePage')} ${idx + 1}`}
                    title={t(locale, 'duplicatePage')}
                    className="p-1.5 rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removePage(item.planId)}
                    aria-label={`${t(locale, 'removePage')} ${idx + 1}`}
                    title={t(locale, 'removePage')}
                    className="p-1.5 rounded text-slate-500 dark:text-slate-400 hover:text-[#C83228] dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
