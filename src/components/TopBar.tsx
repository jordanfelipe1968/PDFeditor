import { Info, Menu, Upload } from 'lucide-react';
import type { Locale, PdfFolder, WorkspaceView } from '../types/pdf';
import { getFolderDisplayName, t } from '../i18n/translations';

interface TopBarProps {
  locale: Locale;
  activeView: WorkspaceView;
  activeFolder: string;
  folders: PdfFolder[];
  activeFileName?: string;
  onOpenMobileMenu: () => void;
  onTriggerImport: () => void;
  onOpenAbout: () => void;
}

export function TopBar({
  locale,
  activeView,
  activeFolder,
  folders,
  activeFileName,
  onOpenMobileMenu,
  onTriggerImport,
  onOpenAbout,
}: TopBarProps) {
  const viewLabel = (() => {
    switch (activeView) {
      case 'editor':
        return t(locale, 'navEditor');
      case 'merge':
        return t(locale, 'navMerge');
      case 'organize':
        return t(locale, 'navOrganize');
      case 'compare':
        return t(locale, 'navCompare');
      case 'export':
        return t(locale, 'navExport');
      case 'docx':
        return t(locale, 'navDocx');
      case 'ocr':
        return t(locale, 'navOcr');
      case 'stamp':
        return t(locale, 'navStamp');
      case 'viewer':
        return t(locale, 'navViewer');
      case 'dashboard':
      default:
        return t(locale, 'navDashboard');
    }
  })();

  const contextTrail = (() => {
    if (activeView === 'dashboard') {
      if (activeFolder === 'all') return t(locale, 'allFiles');
      if (activeFolder === 'starred') return t(locale, 'starredFiles');
      const found = folders.find((f) => f.id === activeFolder);
      return found ? getFolderDisplayName(found, locale) : null;
    }
    return activeFileName ?? null;
  })();

  return (
    <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-30">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label={t(locale, 'menuToggle')}
          className="lg:hidden p-2 -ml-1 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-100 shrink-0"
        >
          <Menu className="w-5 h-5" aria-hidden="true" />
        </button>

        <nav
          aria-label="Breadcrumb"
          className="flex items-center gap-2 text-[14px] min-w-0"
        >
          <span className="font-display font-semibold text-slate-900 whitespace-nowrap shrink-0">
            {viewLabel}
          </span>
          {contextTrail && (
            <>
              <span className="text-slate-300 select-none" aria-hidden="true">
                /
              </span>
              <span className="text-slate-600 truncate">{contextTrail}</span>
            </>
          )}
        </nav>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          data-testid="open-about-btn"
          onClick={onOpenAbout}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[13.5px] font-medium transition-colors whitespace-nowrap shrink-0"
        >
          <Info className="w-4 h-4 shrink-0 text-slate-500" aria-hidden="true" />
          <span>{t(locale, 'aboutBtn')}</span>
        </button>

        <button
          type="button"
          onClick={onTriggerImport}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#C83228] hover:bg-[#A8251C] text-white text-[13.5px] font-medium transition-colors whitespace-nowrap shrink-0"
        >
          <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{t(locale, 'importPdf')}</span>
        </button>
      </div>
    </header>
  );
}
