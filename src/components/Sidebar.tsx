import { useState, type FormEvent } from 'react';
import {
  BookOpen,
  Columns2,
  FileStack,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  LayoutGrid,
  Moon,
  PenTool,
  Printer,
  ScanText,
  Scissors,
  Stamp,
  Star,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type { Locale, PdfFolder, WorkspaceView } from '../types/pdf';
import {
  SUPPORTED_LOCALES,
  getFolderDisplayName,
  t,
} from '../i18n/translations';

interface SidebarProps {
  locale: Locale;
  onChangeLocale: (locale: Locale) => void;
  darkMode: boolean;
  onChangeDarkMode: (dark: boolean) => void;
  activeView: WorkspaceView;
  onSelectView: (view: WorkspaceView) => void;
  folders: PdfFolder[];
  activeFolder: string;
  onSelectFolder: (folderId: string) => void;
  folderCounts: Record<string, number>;
  onCreateFolder: (name: string) => void;
  onDeleteFolder: (folderId: string) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  locale,
  onChangeLocale,
  darkMode,
  onChangeDarkMode,
  activeView,
  onSelectView,
  folders,
  activeFolder,
  onSelectFolder,
  folderCounts,
  onCreateFolder,
  onDeleteFolder,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [folderName, setFolderName] = useState('');

  const handleSubmitFolder = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = folderName.trim();
    if (!trimmed) return;
    onCreateFolder(trimmed);
    setFolderName('');
    setCreatingFolder(false);
  };

  const navItems: Array<{
    id: WorkspaceView;
    label: string;
    icon: typeof LayoutGrid;
  }> = [
    { id: 'dashboard', label: t(locale, 'navDashboard'), icon: LayoutGrid },
    { id: 'editor', label: t(locale, 'navEditor'), icon: PenTool },
    { id: 'merge', label: t(locale, 'navMerge'), icon: FileStack },
    { id: 'organize', label: t(locale, 'navOrganize'), icon: Scissors },
    { id: 'docx', label: t(locale, 'navDocx'), icon: FileText },
    { id: 'ocr', label: t(locale, 'navOcr'), icon: ScanText },
    { id: 'compare', label: t(locale, 'navCompare'), icon: Columns2 },
    { id: 'export', label: t(locale, 'navExport'), icon: Printer },
    { id: 'stamp', label: t(locale, 'navStamp'), icon: Stamp },
    { id: 'viewer', label: t(locale, 'navViewer'), icon: BookOpen },
  ];

  const selectFolderAndNavigate = (folderId: string) => {
    onSelectFolder(folderId);
    onSelectView('dashboard');
    onCloseMobile();
  };

  const railContent = (
    <div className="flex flex-col h-full bg-[#F2F4F7] dark:bg-slate-900 border-r border-slate-200/90 dark:border-slate-800 text-slate-800 dark:text-slate-200">
      {/* Brand header */}
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800 shrink-0">
        <button
          type="button"
          onClick={() => {
            onSelectView('dashboard');
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 rounded-md"
        >
          <span
            className="w-7 h-7 rounded-md bg-[#C83228] text-white flex items-center justify-center font-display font-bold text-xs tracking-tight"
            aria-hidden="true"
          >
            PC
          </span>
          <span className="font-display font-bold text-[17px] tracking-tight text-slate-900 dark:text-slate-100">
            {t(locale, 'appName')}
          </span>
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label={t(locale, 'cancel')}
          className="lg:hidden p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-800"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Scrollable nav sections */}
      <div className="flex-1 overflow-y-auto px-3 py-5 space-y-6">
        {/* Primary tools */}
        <nav aria-label={t(locale, 'navWorkspace')}>
          <p className="px-2.5 mb-2 text-[12px] font-medium text-slate-500 dark:text-slate-400">
            {t(locale, 'navWorkspace')}
          </p>
          <ul className="space-y-0.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeView === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectView(item.id);
                      onCloseMobile();
                    }}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-[14px] font-medium transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-white dark:bg-slate-800 text-[#C83228] dark:text-red-400 border border-slate-200/90 dark:border-slate-700'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100 border border-transparent'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? 'text-[#C83228] dark:text-red-400' : 'text-slate-500 dark:text-slate-400'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        {/* Folders tree */}
        <nav aria-label={t(locale, 'navFolders')}>
          <div className="px-2.5 mb-2 flex items-center justify-between">
            <p className="text-[12px] font-medium text-slate-500 dark:text-slate-400">
              {t(locale, 'navFolders')}
            </p>
            <button
              type="button"
              onClick={() => setCreatingFolder((prev) => !prev)}
              aria-label={t(locale, 'newFolder')}
              title={t(locale, 'newFolder')}
              className="p-1 rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
            >
              <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {creatingFolder && (
            <form
              onSubmit={handleSubmitFolder}
              className="mb-2 p-2 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-2"
            >
              <input
                type="text"
                value={folderName}
                onChange={(e) => setFolderName(e.target.value)}
                placeholder={t(locale, 'folderNamePlaceholder')}
                aria-label={t(locale, 'folderNamePlaceholder')}
                autoFocus
                maxLength={32}
                className="w-full px-2.5 py-1.5 text-[13px] rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#C83228] focus:outline-none"
              />
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setCreatingFolder(false);
                    setFolderName('');
                  }}
                  className="px-2.5 py-1 text-[12px] font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded"
                >
                  {t(locale, 'cancel')}
                </button>
                <button
                  type="submit"
                  className="px-2.5 py-1 text-[12px] font-medium text-white bg-[#C83228] hover:bg-[#A8251C] rounded whitespace-nowrap"
                >
                  {t(locale, 'createFolder')}
                </button>
              </div>
            </form>
          )}

          <ul className="space-y-0.5">
            <li>
              <button
                type="button"
                onClick={() => selectFolderAndNavigate('all')}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-[13.5px] transition-colors ${
                  activeView === 'dashboard' && activeFolder === 'all'
                    ? 'bg-slate-200/75 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/50 dark:hover:bg-slate-800/70'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <FolderOpen className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t(locale, 'allFiles')}</span>
                </span>
                <span className="text-[12px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                  {folderCounts.all ?? 0}
                </span>
              </button>
            </li>

            <li>
              <button
                type="button"
                onClick={() => selectFolderAndNavigate('starred')}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-[13.5px] transition-colors ${
                  activeView === 'dashboard' && activeFolder === 'starred'
                    ? 'bg-slate-200/75 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/50 dark:hover:bg-slate-800/70'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Star className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t(locale, 'starredFiles')}</span>
                </span>
                <span className="text-[12px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                  {folderCounts.starred ?? 0}
                </span>
              </button>
            </li>

            <li className="pt-1.5 mt-1.5 border-t border-slate-200/80 dark:border-slate-800" aria-hidden="true" />

            {folders.map((folder) => {
              const label = getFolderDisplayName(folder, locale);
              const isSelected = activeView === 'dashboard' && activeFolder === folder.id;
              return (
                <li key={folder.id} className="group flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => selectFolderAndNavigate(folder.id)}
                    className={`flex-1 min-w-0 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-[13.5px] transition-colors ${
                      isSelected
                        ? 'bg-slate-200/75 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/50 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Folder className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
                      <span className="truncate">{label}</span>
                    </span>
                    <span className="text-[12px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                      {folderCounts[folder.id] ?? 0}
                    </span>
                  </button>
                  {!folder.isSystem && (
                    <button
                      type="button"
                      onClick={() => onDeleteFolder(folder.id)}
                      aria-label={`${t(locale, 'deleteFolder')} ${label}`}
                      title={t(locale, 'deleteFolder')}
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded text-slate-400 hover:text-[#C83228] dark:hover:text-red-400 transition-opacity"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </nav>
      </div>

      {/* Theme switcher, trilingual switcher & privacy note */}
      <div className="p-4 border-t border-slate-200/80 dark:border-slate-800 space-y-3 shrink-0">
        <div>
          <p className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400 mb-1.5">
            {t(locale, 'themeLabel')}
          </p>
          <div
            role="group"
            aria-label={t(locale, 'themeLabel')}
            className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800"
          >
            <button
              type="button"
              data-testid="sidebar-theme-light"
              onClick={() => onChangeDarkMode(false)}
              aria-pressed={!darkMode}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 text-[11.5px] font-medium rounded-md transition-colors whitespace-nowrap ${
                !darkMode
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sun className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t(locale, 'themeLight')}</span>
            </button>
            <button
              type="button"
              data-testid="sidebar-theme-dark"
              onClick={() => onChangeDarkMode(true)}
              aria-pressed={darkMode}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 text-[11.5px] font-medium rounded-md transition-colors whitespace-nowrap ${
                darkMode
                  ? 'bg-slate-950 text-amber-300 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Moon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t(locale, 'themeDark')}</span>
            </button>
          </div>
        </div>

        <div>
          <p className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400 mb-1.5">
            {t(locale, 'languageLabel')}
          </p>
          <div
            role="group"
            aria-label={t(locale, 'languageLabel')}
            className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800"
          >
            {SUPPORTED_LOCALES.map((loc) => {
              const active = locale === loc.code;
              return (
                <button
                  key={loc.code}
                  type="button"
                  onClick={() => onChangeLocale(loc.code)}
                  aria-pressed={active}
                  aria-label={`${loc.shortLabel} — ${loc.nativeName}`}
                  title={loc.nativeName}
                  className={`py-1.5 px-1 text-[11.5px] font-mono font-medium rounded-md transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {loc.shortLabel}
                </button>
              );
            })}
          </div>
        </div>
        <p className="text-[11.5px] text-slate-500 dark:text-slate-400 leading-snug">
          {t(locale, 'privacyNote')}
        </p>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop rail */}
      <aside className="hidden lg:block w-[256px] shrink-0 h-screen sticky top-0">
        {railContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-[272px] max-w-[85vw] h-full z-10 shadow-xl">
            {railContent}
          </aside>
        </div>
      )}
    </>
  );
}
