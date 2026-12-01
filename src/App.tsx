/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import type {
  EditableRichDoc,
  Locale,
  ManagedPdfFile,
  MergeSourceItem,
  OperationNotice,
  PdfFolder,
  PdfMetadataInfo,
  WorkspaceView,
} from './types/pdf';
import { getFolderDisplayName, getHtmlLang, t } from './i18n/translations';
import { computeFolderCounts } from './lib/fileManager';
import {
  createBlankPdf,
  ensurePdfExtension,
  inspectPdfBytes,
} from './lib/pdfEngine';
import {
  SYSTEM_FOLDERS,
  downloadPdfFile,
  loadInitialWorkspace,
  loadSavedLocale,
  loadSavedTheme,
  persistFile,
  persistFolder,
  removePersistedFile,
  removePersistedFolder,
  saveLocale,
  saveTheme,
} from './lib/storage';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { FileDashboard } from './components/FileDashboard';
import { MergeStudio } from './components/MergeStudio';
import { PageOrganizer } from './components/PageOrganizer';
import { StampMetadataTool } from './components/StampMetadataTool';
import { PdfViewer } from './components/PdfViewer';
import { PdfEditorStudio } from './components/PdfEditorStudio';
import { DocxStudio } from './components/DocxStudio';
import { OcrStudio } from './components/OcrStudio';
import { CompareStudio } from './components/CompareStudio';
import { LayoutExportStudio } from './components/LayoutExportStudio';
import { AboutModal } from './components/AboutModal';

export default function App() {
  const [locale, setLocale] = useState<Locale>(() => loadSavedLocale());
  const [darkMode, setDarkMode] = useState<boolean>(() => loadSavedTheme() === 'dark');
  const [activeView, setActiveView] = useState<WorkspaceView>('dashboard');
  const [activeFolder, setActiveFolder] = useState<string>('all');
  const [files, setFiles] = useState<ManagedPdfFile[]>([]);
  const [folders, setFolders] = useState<PdfFolder[]>(SYSTEM_FOLDERS);
  const [activeFileId, setActiveFileId] = useState<string | null>(null);
  const [mergeQueue, setMergeQueue] = useState<MergeSourceItem[]>([]);
  const [docDraft, setDocDraft] = useState<EditableRichDoc>({
    title: 'PDFCraft_Document',
    author: '',
    content: '',
  });
  const [loading, setLoading] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [notice, setNotice] = useState<OperationNotice | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const notify = useCallback(
    (tone: OperationNotice['tone'], message: string) => {
      if (noticeTimerRef.current) {
        window.clearTimeout(noticeTimerRef.current);
      }
      setNotice({ id: `${Date.now()}`, tone, message });
      noticeTimerRef.current = window.setTimeout(() => {
        setNotice(null);
      }, 5000);
    },
    []
  );

  useEffect(() => {
    document.documentElement.lang = getHtmlLang(locale);
    saveLocale(locale);
  }, [locale]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    saveTheme(darkMode ? 'dark' : 'light');
  }, [darkMode]);

  useEffect(() => {
    let active = true;
    loadInitialWorkspace().then((data) => {
      if (!active) return;
      setFiles(data.files);
      setFolders(data.folders);
      if (data.files.length > 0) {
        setActiveFileId(data.files[0].id);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const folderCounts = useMemo(() => computeFolderCounts(files), [files]);

  const activeFile = useMemo(
    () => files.find((f) => f.id === activeFileId) ?? files[0] ?? null,
    [files, activeFileId]
  );

  const handleImportFiles = useCallback(
    async (incoming: FileList | File[]) => {
      const list = Array.from(incoming);
      if (list.length === 0) return;

      const targetFolder =
        activeFolder !== 'all' && activeFolder !== 'starred'
          ? activeFolder
          : 'general';

      let importedCount = 0;
      const newRecords: ManagedPdfFile[] = [];

      for (const rawFile of list) {
        try {
          const buffer = await rawFile.arrayBuffer();
          const bytes = new Uint8Array(buffer);
          const inspected = await inspectPdfBytes(bytes);
          const now = Date.now();
          const record: ManagedPdfFile = {
            id: `pdf-${now}-${Math.random().toString(36).slice(2, 7)}`,
            name: ensurePdfExtension(rawFile.name),
            folderId: targetFolder,
            size: bytes.byteLength,
            pageCount: inspected.pageCount,
            createdAt: now,
            updatedAt: now,
            starred: false,
            bytes,
            metadata: inspected.metadata,
          };
          await persistFile(record);
          newRecords.push(record);
          importedCount += 1;
        } catch {
          notify('error', t(locale, 'fileImportError', { name: rawFile.name }));
        }
      }

      if (newRecords.length > 0) {
        setFiles((prev) => [...newRecords, ...prev]);
        setActiveFileId(newRecords[0].id);
        notify('success', t(locale, 'fileImported', { count: importedCount }));
      }
    },
    [activeFolder, locale, notify]
  );

  const handleImportFromUrl = useCallback(
    async (rawUrl: string) => {
      try {
        const parsed = new URL(rawUrl.trim());
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          notify('error', t(locale, 'importUrlError'));
          return;
        }
        const response = await fetch(parsed.href);
        if (!response.ok) {
          notify('error', t(locale, 'importUrlError'));
          return;
        }
        const buffer = await response.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const inspected = await inspectPdfBytes(bytes);
        const now = Date.now();
        const rawPathName = parsed.pathname.split('/').filter(Boolean).pop() || 'Remote_Document.pdf';
        const targetFolder =
          activeFolder !== 'all' && activeFolder !== 'starred'
            ? activeFolder
            : 'general';

        const record: ManagedPdfFile = {
          id: `pdf-${now}-${Math.random().toString(36).slice(2, 7)}`,
          name: ensurePdfExtension(decodeURIComponent(rawPathName)),
          folderId: targetFolder,
          size: bytes.byteLength,
          pageCount: inspected.pageCount,
          createdAt: now,
          updatedAt: now,
          starred: false,
          bytes,
          metadata: inspected.metadata,
        };
        await persistFile(record);
        setFiles((prev) => [record, ...prev]);
        setActiveFileId(record.id);
        notify('success', t(locale, 'fileImported', { count: 1 }));
      } catch {
        notify('error', t(locale, 'importUrlError'));
      }
    },
    [activeFolder, locale, notify]
  );

  const handleCreateBlankPdf = useCallback(async () => {
    const now = Date.now();
    const num = files.length + 1;
    const baseTitle = `Untitled_Document_${num}`;
    const bytes = await createBlankPdf(baseTitle);
    const inspected = await inspectPdfBytes(bytes);
    const targetFolder =
      activeFolder !== 'all' && activeFolder !== 'starred'
        ? activeFolder
        : 'general';

    const record: ManagedPdfFile = {
      id: `pdf-${now}-${Math.random().toString(36).slice(2, 6)}`,
      name: `${baseTitle}.pdf`,
      folderId: targetFolder,
      size: bytes.byteLength,
      pageCount: inspected.pageCount,
      createdAt: now,
      updatedAt: now,
      starred: false,
      bytes,
      metadata: inspected.metadata,
    };

    await persistFile(record);
    setFiles((prev) => [record, ...prev]);
    setActiveFileId(record.id);
    notify('success', t(locale, 'blankPdfCreated', { name: record.name }));
  }, [activeFolder, files.length, locale, notify]);

  const handleCreateFolder = useCallback(
    async (name: string) => {
      const folder: PdfFolder = {
        id: `folder-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        createdAt: Date.now(),
      };
      await persistFolder(folder);
      setFolders((prev) => [...prev, folder]);
      setActiveFolder(folder.id);
      setActiveView('dashboard');
      notify('success', t(locale, 'folderCreated', { name: folder.name }));
    },
    [locale, notify]
  );

  const handleDeleteFolder = useCallback(
    async (folderId: string) => {
      const target = folders.find((f) => f.id === folderId);
      if (!target || target.isSystem) return;

      await removePersistedFolder(folderId);
      setFolders((prev) => prev.filter((f) => f.id !== folderId));

      const affected = files.filter((f) => f.folderId === folderId);
      if (affected.length > 0) {
        const updatedFiles = files.map((f) =>
          f.folderId === folderId ? { ...f, folderId: 'general' } : f
        );
        setFiles(updatedFiles);
        for (const item of affected) {
          await persistFile({ ...item, folderId: 'general' });
        }
      }

      if (activeFolder === folderId) {
        setActiveFolder('all');
      }
      notify('info', t(locale, 'folderDeleted', { name: target.name }));
    },
    [activeFolder, files, folders, locale, notify]
  );

  const handleRenameFile = useCallback(
    async (fileId: string, newName: string) => {
      const normalized = ensurePdfExtension(newName);
      const existing = files.find((f) => f.id === fileId);
      if (!existing) return;
      const updated: ManagedPdfFile = {
        ...existing,
        name: normalized,
        updatedAt: Date.now(),
      };
      await persistFile(updated);
      setFiles((prev) => prev.map((f) => (f.id === fileId ? updated : f)));
      notify('success', t(locale, 'fileRenamed', { name: normalized }));
    },
    [files, locale, notify]
  );

  const handleDuplicateFile = useCallback(
    async (fileId: string) => {
      const source = files.find((f) => f.id === fileId);
      if (!source) return;
      const now = Date.now();
      const base = source.name.replace(/\.pdf$/i, '');
      const copyBytes = new Uint8Array(source.bytes.byteLength);
      copyBytes.set(source.bytes);

      const copyRecord: ManagedPdfFile = {
        ...source,
        id: `pdf-${now}-${Math.random().toString(36).slice(2, 6)}`,
        name: `${base}_copy.pdf`,
        createdAt: now,
        updatedAt: now,
        bytes: copyBytes,
      };
      await persistFile(copyRecord);
      setFiles((prev) => [copyRecord, ...prev]);
      notify('success', t(locale, 'fileDuplicated', { name: copyRecord.name }));
    },
    [files, locale, notify]
  );

  const handleDeleteFiles = useCallback(
    async (fileIds: string[]) => {
      const idSet = new Set(fileIds);
      for (const id of fileIds) {
        await removePersistedFile(id);
      }
      setFiles((prev) => prev.filter((f) => !idSet.has(f.id)));
      setMergeQueue((prev) => prev.filter((item) => !idSet.has(item.fileId)));
      if (activeFileId && idSet.has(activeFileId)) {
        setActiveFileId(null);
      }
      notify(
        'info',
        fileIds.length === 1
          ? t(locale, 'fileDeleted')
          : t(locale, 'filesDeleted', { count: fileIds.length })
      );
    },
    [activeFileId, locale, notify]
  );

  const handleMoveFiles = useCallback(
    async (fileIds: string[], targetFolderId: string) => {
      const idSet = new Set(fileIds);
      const folder = folders.find((f) => f.id === targetFolderId);
      if (!folder) return;

      const updatedList: ManagedPdfFile[] = [];
      for (const file of files) {
        if (idSet.has(file.id)) {
          const next = { ...file, folderId: targetFolderId, updatedAt: Date.now() };
          await persistFile(next);
          updatedList.push(next);
        } else {
          updatedList.push(file);
        }
      }
      setFiles(updatedList);
      notify(
        'success',
        t(locale, 'filesMoved', {
          count: fileIds.length,
          folder: getFolderDisplayName(folder, locale),
        })
      );
    },
    [files, folders, locale, notify]
  );

  const handleToggleStar = useCallback(
    async (fileId: string) => {
      const target = files.find((f) => f.id === fileId);
      if (!target) return;
      const updated = { ...target, starred: !target.starred };
      await persistFile(updated);
      setFiles((prev) => prev.map((f) => (f.id === fileId ? updated : f)));
    },
    [files]
  );

  const handleDownloadFiles = useCallback(
    (fileIds: string[]) => {
      const idSet = new Set(fileIds);
      files
        .filter((f) => idSet.has(f.id))
        .forEach((file) => downloadPdfFile(file.bytes, file.name));
    },
    [files]
  );

  const handleSendToMerge = useCallback((fileIds: string[]) => {
    const now = Date.now();
    const items: MergeSourceItem[] = fileIds.map((fileId, index) => ({
      entryId: `${fileId}-${now}-${index}`,
      fileId,
      pageRange: '',
    }));
    setMergeQueue(items);
    setActiveView('merge');
  }, []);

  const handleCreateDerivedFile = useCallback(
    async (
      bytes: Uint8Array,
      name: string,
      folderId: string,
      pageCount: number,
      metadataOverride?: PdfMetadataInfo
    ): Promise<ManagedPdfFile> => {
      const inspected = metadataOverride
        ? { pageCount, metadata: metadataOverride }
        : await inspectPdfBytes(bytes);
      const now = Date.now();
      const record: ManagedPdfFile = {
        id: `pdf-${now}-${Math.random().toString(36).slice(2, 7)}`,
        name: ensurePdfExtension(name),
        folderId,
        size: bytes.byteLength,
        pageCount: inspected.pageCount,
        createdAt: now,
        updatedAt: now,
        starred: false,
        bytes,
        metadata: inspected.metadata,
      };
      await persistFile(record);
      setFiles((prev) => [record, ...prev]);
      return record;
    },
    []
  );

  const handleReplaceFileBytes = useCallback(
    async (
      fileId: string,
      bytes: Uint8Array,
      pageCount: number,
      metadataOverride?: PdfMetadataInfo
    ) => {
      const target = files.find((f) => f.id === fileId);
      if (!target) return;
      const updated: ManagedPdfFile = {
        ...target,
        bytes,
        size: bytes.byteLength,
        pageCount,
        updatedAt: Date.now(),
        metadata: metadataOverride ?? target.metadata,
      };
      await persistFile(updated);
      setFiles((prev) => prev.map((f) => (f.id === fileId ? updated : f)));
    },
    [files]
  );

  const triggerFilePicker = () => {
    fileInputRef.current?.click();
  };

  return (
    <div className="min-h-screen flex bg-[#F8F9FA] dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors duration-150">
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        className="hidden"
        aria-hidden="true"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleImportFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />

      <Sidebar
        locale={locale}
        onChangeLocale={setLocale}
        darkMode={darkMode}
        onChangeDarkMode={setDarkMode}
        activeView={activeView}
        onSelectView={setActiveView}
        folders={folders}
        activeFolder={activeFolder}
        onSelectFolder={setActiveFolder}
        folderCounts={folderCounts}
        onCreateFolder={handleCreateFolder}
        onDeleteFolder={handleDeleteFolder}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar
          locale={locale}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((prev) => !prev)}
          activeView={activeView}
          activeFolder={activeFolder}
          folders={folders}
          activeFileName={
            activeView === 'editor' ||
            activeView === 'organize' ||
            activeView === 'ocr' ||
            activeView === 'export' ||
            activeView === 'stamp' ||
            activeView === 'viewer'
              ? activeFile?.name
              : undefined
          }
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onTriggerImport={triggerFilePicker}
          onOpenAbout={() => setAboutOpen(true)}
        />

        {/* Operation Feedback Notice */}
        {notice && (
          <div className="max-w-[1220px] w-full mx-auto px-4 sm:px-6 lg:px-8 pt-4">
            <div
              role="status"
              data-testid="operation-notice"
              className={`rounded-md border px-4 py-2.5 flex items-center justify-between gap-3 text-[13.5px] ${
                notice.tone === 'success'
                  ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200'
                  : notice.tone === 'error'
                  ? 'border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/60 text-red-900 dark:text-red-200'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                {notice.tone === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                ) : notice.tone === 'error' ? (
                  <AlertCircle className="w-4 h-4 text-[#C83228] dark:text-red-400 shrink-0" aria-hidden="true" />
                ) : (
                  <Info className="w-4 h-4 text-slate-600 dark:text-slate-400 shrink-0" aria-hidden="true" />
                )}
                <span className="truncate">{notice.message}</span>
              </span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label={t(locale, 'dismissNotice')}
                className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        <main className="flex-1 min-w-0">
          {loading ? (
            <div className="max-w-[1220px] mx-auto px-4 sm:px-6 lg:px-8 py-16 text-center text-[14px] text-slate-500 dark:text-slate-400">
              {t(locale, 'loadingWorkspace')}
            </div>
          ) : activeView === 'dashboard' ? (
            <FileDashboard
              locale={locale}
              files={files}
              folders={folders}
              activeFolder={activeFolder}
              onSelectFolder={setActiveFolder}
              onImportFiles={handleImportFiles}
              onImportFromUrl={handleImportFromUrl}
              onCreateBlankPdf={handleCreateBlankPdf}
              onTriggerImport={triggerFilePicker}
              onOpenViewer={(id) => {
                setActiveFileId(id);
                setActiveView('viewer');
              }}
              onOpenEditor={(id) => {
                setActiveFileId(id);
                setActiveView('editor');
              }}
              onOpenOrganizer={(id) => {
                setActiveFileId(id);
                setActiveView('organize');
              }}
              onRenameFile={handleRenameFile}
              onDuplicateFile={handleDuplicateFile}
              onDeleteFiles={handleDeleteFiles}
              onMoveFiles={handleMoveFiles}
              onToggleStar={handleToggleStar}
              onDownloadFiles={handleDownloadFiles}
              onSendToMerge={handleSendToMerge}
            />
          ) : activeView === 'editor' ? (
            <PdfEditorStudio
              locale={locale}
              files={files}
              activeFileId={activeFile?.id ?? null}
              onSelectFile={setActiveFileId}
              onReplaceFileBytes={(id, bytes, pages) =>
                handleReplaceFileBytes(id, bytes, pages)
              }
              onCreateEditedCopy={(bytes, name, folderId, pages) =>
                handleCreateDerivedFile(bytes, name, folderId, pages)
              }
              onDownloadFile={(file) => downloadPdfFile(file.bytes, file.name)}
              onNotify={notify}
            />
          ) : activeView === 'merge' ? (
            <MergeStudio
              locale={locale}
              files={files}
              folders={folders}
              queue={mergeQueue}
              onChangeQueue={setMergeQueue}
              onMergedCreated={(bytes, name, folderId, pageCount) =>
                handleCreateDerivedFile(bytes, name, folderId, pageCount)
              }
              onDownloadFile={(file) => downloadPdfFile(file.bytes, file.name)}
              onNotify={notify}
            />
          ) : activeView === 'organize' ? (
            <PageOrganizer
              locale={locale}
              files={files}
              activeFileId={activeFile?.id ?? null}
              onSelectFile={setActiveFileId}
              onReplaceFileBytes={(id, bytes, pages) =>
                handleReplaceFileBytes(id, bytes, pages)
              }
              onCreateDerivedFile={(bytes, name, folderId, pages) =>
                handleCreateDerivedFile(bytes, name, folderId, pages)
              }
              onNotify={notify}
            />
          ) : activeView === 'docx' ? (
            <DocxStudio
              locale={locale}
              files={files}
              folders={folders}
              docDraft={docDraft}
              onChangeDocDraft={setDocDraft}
              onExportPdfToLibrary={(bytes, name, folderId, pages) =>
                handleCreateDerivedFile(bytes, name, folderId, pages)
              }
              onNotify={notify}
            />
          ) : activeView === 'ocr' ? (
            <OcrStudio
              locale={locale}
              files={files}
              activeFileId={activeFile?.id ?? null}
              onSelectFile={setActiveFileId}
              onSendToDocx={(draft) => {
                setDocDraft(draft);
                setActiveView('docx');
              }}
              onSaveSearchablePdf={(bytes, name, folderId, pages) =>
                handleCreateDerivedFile(bytes, name, folderId, pages)
              }
              onNotify={notify}
            />
          ) : activeView === 'compare' ? (
            <CompareStudio locale={locale} files={files} />
          ) : activeView === 'export' ? (
            <LayoutExportStudio
              locale={locale}
              files={files}
              activeFileId={activeFile?.id ?? null}
              onSelectFile={setActiveFileId}
              onCreateDerivedFile={(bytes, name, folderId, pages) =>
                handleCreateDerivedFile(bytes, name, folderId, pages)
              }
              onNotify={notify}
            />
          ) : activeView === 'stamp' ? (
            <StampMetadataTool
              locale={locale}
              files={files}
              activeFileId={activeFile?.id ?? null}
              onSelectFile={setActiveFileId}
              onReplaceStamped={(id, bytes, pages, meta) =>
                handleReplaceFileBytes(id, bytes, pages, meta)
              }
              onCreateStampedCopy={(bytes, name, folderId, pages, meta) =>
                handleCreateDerivedFile(bytes, name, folderId, pages, meta)
              }
              onNotify={notify}
            />
          ) : (
            <PdfViewer
              locale={locale}
              darkMode={darkMode}
              onToggleDarkMode={() => setDarkMode((prev) => !prev)}
              files={files}
              folders={folders}
              activeFileId={activeFile?.id ?? null}
              onSelectFile={setActiveFileId}
              onOpenEditor={(id) => {
                setActiveFileId(id);
                setActiveView('editor');
              }}
              onOpenOrganizer={(id) => {
                setActiveFileId(id);
                setActiveView('organize');
              }}
              onOpenStamp={(id) => {
                setActiveFileId(id);
                setActiveView('stamp');
              }}
              onDownloadFile={(file) => downloadPdfFile(file.bytes, file.name)}
            />
          )}
        </main>

        <footer
          data-testid="app-footer-watermark"
          className="mt-auto border-t border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 px-4 sm:px-6 lg:px-8 py-3 flex flex-wrap items-center justify-between gap-2 text-[12px] text-slate-500 dark:text-slate-400"
        >
          <span className="font-mono text-[11.5px] text-slate-400 dark:text-slate-500">
            PDFCraft Studio · v1.5.0
          </span>
          <span className="font-medium tracking-wide text-slate-500/90 dark:text-slate-400 select-none">
            {t(locale, 'footerWatermark')}
          </span>
          <button
            type="button"
            onClick={() => setAboutOpen(true)}
            className="text-slate-600 dark:text-slate-300 hover:text-[#C83228] dark:hover:text-red-400 font-medium transition-colors whitespace-nowrap"
          >
            {t(locale, 'aboutBtn')}
          </button>
        </footer>
      </div>

      {aboutOpen && (
        <AboutModal
          locale={locale}
          onChangeLocale={setLocale}
          onClose={() => setAboutOpen(false)}
        />
      )}
    </div>
  );
}
