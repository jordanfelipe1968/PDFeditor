import { useEffect, useState } from 'react';
import {
  BookOpen,
  FileEdit,
  FileText,
  FolderKanban,
  GitCompare,
  Globe,
  History,
  Keyboard,
  Layers,
  ScanText,
  X,
} from 'lucide-react';
import type { Locale } from '../types/pdf';
import { SUPPORTED_LOCALES, t } from '../i18n/translations';

interface AboutModalProps {
  locale: Locale;
  onChangeLocale: (locale: Locale) => void;
  onClose: () => void;
}

interface GuideSection {
  id: string;
  icon: 'editor' | 'files' | 'docx' | 'compare';
  title: string;
  summary: string;
  bullets: string[];
}

interface ChangelogRelease {
  version: string;
  label: string;
  highlights: string[];
}

interface ShortcutItem {
  keys: string;
  desc: string;
}

const GUIDE_CONTENT: Record<
  Locale,
  {
    sections: GuideSection[];
    shortcutsTitle: string;
    shortcuts: ShortcutItem[];
    privacyBadge: string;
  }
> = {
  'pt-BR': {
    privacyBadge: 'Processamento 100% local — seus documentos nunca saem do seu navegador.',
    sections: [
      {
        id: 'editor',
        icon: 'editor',
        title: 'Editor de PDF (Inserir, Anotar e Página)',
        summary:
          'Edite documentos visualmente com três abas de ferramentas organizadas no painel lateral.',
        bullets: [
          'Inserir: adicione texto editável inline, whiteout para cobrir conteúdo, imagens (ou cole direto com Ctrl+V), desenho livre, links, campos de formulário e assinaturas reutilizáveis.',
          'Anotar: aplique notas adesivas, destaque (marca-texto), marcador de inserção (T^), tachado, sublinhado e retângulos/elipses.',
          'Página: mova a página atual para outra posição, exclua, gire à esquerda/direita, anexe páginas em branco ou outro PDF da biblioteca e recorte visualmente arrastando a área desejada.',
        ],
      },
      {
        id: 'files',
        icon: 'files',
        title: 'Painel de Arquivos, Mesclar e Organizar',
        summary:
          'Centralize seus PDFs em pastas personalizadas, favoritos e ações em lote com persistência local.',
        bullets: [
          'Importe vários PDFs do dispositivo, crie documentos em branco ou abra diretamente por URL.',
          'Mescle múltiplos arquivos definindo intervalos exatos de páginas (ex.: 1-3, 5) e reorganize ou extraia páginas rapidamente.',
        ],
      },
      {
        id: 'docx',
        icon: 'docx',
        title: 'Conversão DOCX ↔ PDF e OCR',
        summary:
          'Transforme PDFs em documentos Word editáveis ou reconheça texto de páginas escaneadas.',
        bullets: [
          'Converta PDF para .docx, importe arquivos .docx para edição rápida de conteúdo e exporte novamente como PDF.',
          'Execute OCR em Português, Inglês ou Coreano para copiar texto, enviar ao editor DOCX ou gerar PDF pesquisável.',
        ],
      },
      {
        id: 'compare',
        icon: 'compare',
        title: 'Comparar, Impressão / Exportação e Leitor',
        summary:
          'Revise diferenças entre versões, prepare arquivos para impressão profissional e leia com conforto.',
        bullets: [
          'Compare dois PDFs lado a lado, com sobreposição visual de diferenças ou destaque de texto.',
          'Crie livretos (Booklet), páginas N-Up, recorte por margens, achate formulários e exporte páginas como PNG, JPG, Markdown ou HTML.',
          'Use o leitor multi-abas com busca de texto, visualização em 1 página, 2 páginas, rolagem contínua e Modo Noturno.',
        ],
      },
    ],
    shortcutsTitle: 'Atalhos e dicas rápidas do editor',
    shortcuts: [
      {
        keys: 'Ctrl + V',
        desc: 'Cola imagem da área de transferência ajustada automaticamente sobre um whiteout.',
      },
      {
        keys: 'Setas / Shift + Setas',
        desc: 'Move o elemento selecionado com ajuste fino de precisão na página.',
      },
      {
        keys: 'Delete / Backspace',
        desc: 'Remove imediatamente o elemento selecionado no canvas.',
      },
      {
        keys: 'Escape',
        desc: 'Finaliza a edição inline de texto ou fecha janelas abertas.',
      },
    ],
  },
  'en-US': {
    privacyBadge: '100% browser-local processing — your documents never leave your device.',
    sections: [
      {
        id: 'editor',
        icon: 'editor',
        title: 'PDF Editor (Insert, Annotate & Page)',
        summary:
          'Edit PDFs directly on the page canvas using three focused tool tabs on the left sidebar.',
        bullets: [
          'Insert: place inline editable text, whiteout masks, images (or paste directly via Ctrl+V), freehand ink, links, fillable form fields, and reusable signatures.',
          'Annotate: add sticky notes, highlights, editorial insert carets (T^), strikeout lines, underlines, and rectangles/ellipses.',
          'Page: move the current page to a new position, delete pages, rotate left/right, append blank pages or another library PDF, and crop visually by dragging a marquee.',
        ],
      },
      {
        id: 'files',
        icon: 'files',
        title: 'File Manager, Merge & Organize',
        summary:
          'Manage local PDFs with custom folders, starred items, search, and batch operations.',
        bullets: [
          'Import multiple PDFs from disk, create blank documents, or fetch PDFs directly from a URL.',
          'Merge multiple documents with custom page ranges (e.g., 1-3, 5) and reorder, rotate, split, or extract pages.',
        ],
      },
      {
        id: 'docx',
        icon: 'docx',
        title: 'DOCX ↔ PDF Conversion & OCR',
        summary:
          'Convert between PDF and Word (.docx) or extract text from scanned pages.',
        bullets: [
          'Export PDFs to editable .docx, import .docx files to revise content, and export cleanly back to PDF.',
          'Run multi-language OCR (Portuguese, English, Korean) to copy text, send to the DOCX editor, or create searchable PDFs.',
        ],
      },
      {
        id: 'compare',
        icon: 'compare',
        title: 'Compare, Print / Export & Multi-Tab Reader',
        summary:
          'Inspect document revisions, prepare print layouts, and read comfortably across multiple tabs.',
        bullets: [
          'Compare two PDFs side by side, via pixel overlay diff, or via inline text diff.',
          'Build Booklet and N-Up layouts, trim page margins, flatten form fields, and export to PNG, JPG, Markdown, or HTML.',
          'Read multiple PDFs in tabs with full-text search, single/double/continuous layouts, and Night Mode.',
        ],
      },
    ],
    shortcutsTitle: 'Editor shortcuts & quick tips',
    shortcuts: [
      {
        keys: 'Ctrl + V',
        desc: 'Paste an image from clipboard, automatically fitted over the active whiteout.',
      },
      {
        keys: 'Arrows / Shift + Arrows',
        desc: 'Micro-nudge the selected element with pixel-level alignment.',
      },
      {
        keys: 'Delete / Backspace',
        desc: 'Immediately remove the currently selected overlay item.',
      },
      {
        keys: 'Escape',
        desc: 'Finish inline text editing or close active dialogs.',
      },
    ],
  },
  'ko-KO': {
    privacyBadge: '100% 브라우저 로컬 처리 — 문서가 외부 서버로 전송되지 않습니다.',
    sections: [
      {
        id: 'editor',
        icon: 'editor',
        title: 'PDF 편집기 (삽입, 주석 및 페이지)',
        summary:
          '좌측 도구 패널의 3개 탭으로 페이지 위에서 바로 문서를 편집할 수 있습니다.',
        bullets: [
          '삽입: 인라인 텍스트, 화이트아웃, 이미지(또는 Ctrl+V 붙여넣기), 자유 그리기, 링크, 입력 양식 필드, 재사용 가능한 서명을 배치합니다.',
          '주석: 스티커 메모, 형광펜, 삽입 기호(T^), 취소선, 밑줄, 사각형/타원 도형을 추가합니다.',
          '페이지: 현재 페이지 이동, 삭제, 좌/우 회전, 빈 페이지 또는 라이브러리 PDF 추가, 드래그 영역 자르기를 지원합니다.',
        ],
      },
      {
        id: 'files',
        icon: 'files',
        title: '파일 관리자, 병합 및 페이지 구성',
        summary:
          '폴더 분류, 즐겨찾기, 검색, 일괄 작업으로 모든 PDF 문서를 깔끔하게 관리합니다.',
        bullets: [
          '기기에서 여러 PDF를 가져오거나 빈 PDF 생성, URL로 바로 불러오기가 가능합니다.',
          '페이지 범위(예: 1-3, 5)를 지정해 문서를 병합하고 페이지 순서 변경·분할·추출을 수행합니다.',
        ],
      },
      {
        id: 'docx',
        icon: 'docx',
        title: 'DOCX ↔ PDF 변환 및 OCR',
        summary:
          'PDF와 Word(.docx) 간 양방향 변환과 스캔 문서 텍스트 인식을 제공합니다.',
        bullets: [
          'PDF를 편집 가능한 .docx로 변환하거나 .docx 파일을 불러와 수정한 뒤 PDF로 내보냅니다.',
          '포르투갈어·영어·한국어 OCR로 텍스트를 추출하거나 검색 가능한 PDF를 생성합니다.',
        ],
      },
      {
        id: 'compare',
        icon: 'compare',
        title: '비교, 인쇄/내보내기 및 멀티탭 리더',
        summary:
          '문서 버전 차이를 확인하고 인쇄 레이아웃 제작 및 야간 모드 읽기를 지원합니다.',
        bullets: [
          '두 PDF를 나란히 보기, 오버레이 픽셀 비교, 텍스트 차이 비교 모드로 대조합니다.',
          '소책자(Booklet), N-Up 모아찍기, 여백 자르기, 양식 병합, PNG/JPG/MD/HTML 내보내기를 제공합니다.',
          '멀티탭 리더에서 1페이지/2페이지/연속 보기, 텍스트 검색, 야간 모드를 활용할 수 있습니다.',
        ],
      },
    ],
    shortcutsTitle: '편집기 단축키 및 빠른 팁',
    shortcuts: [
      {
        keys: 'Ctrl + V',
        desc: '클립보드 이미지를 화이트아웃 영역에 맞춰 자동으로 붙여넣습니다.',
      },
      {
        keys: '방향키 / Shift + 방향키',
        desc: '선택한 요소를 미세하게 이동하여 정밀하게 정렬합니다.',
      },
      {
        keys: 'Delete / Backspace',
        desc: '선택된 편집 요소를 즉시 삭제합니다.',
      },
      {
        keys: 'Escape',
        desc: '인라인 텍스트 편집을 종료하거나 열린 대화상자를 닫습니다.',
      },
    ],
  },
};

const CHANGELOG_DATA: Record<Locale, ChangelogRelease[]> = {
  'pt-BR': [
    {
      version: 'v1.5.0',
      label: 'Anotações completas, Aba Página e Guia Integrado',
      highlights: [
        'Aba Anotar expandida em grade 2×3: Nota Adesiva, Destaque, Inserir (T^), Tachado, Sublinhado e Retângulo/Forma.',
        'Nova aba Página no Editor de PDF: Mover, Excluir, Girar Esq., Girar Dir., Anexar (página em branco ou PDF da biblioteca) e Recortar por seleção visual.',
        'Botão Sobre com Guia de Funcionamento e Histórico de Versões em 3 idiomas, além da assinatura no rodapé.',
      ],
    },
    {
      version: 'v1.4.0',
      label: 'Colagem e ajuste de imagens sobre Whiteout',
      highlights: [
        'Suporte nativo a Ctrl+V com conversão automática de WebP/screenshots para PNG e ajuste centralizado sobre whiteout.',
        'Alças de redimensionamento nos 4 cantos com trava de proporção (WYSIWYG), ajuste fino pelas setas do teclado e botão "Ajustar ao whiteout".',
      ],
    },
    {
      version: 'v1.3.0',
      label: 'Comparar PDFs, Impressão Profissional, Assinaturas e Leitor Multi-Abas',
      highlights: [
        'Estúdio Comparar PDFs (lado a lado, sobreposição visual e comparação de texto).',
        'Impressão e Exportação: Livreto (Booklet), N-Up, Recorte por margens, PNG/JPG/Markdown/HTML e Achatar Formulários.',
        'Assinaturas reutilizáveis (desenho ou texto), Refazer (Redo), importação por URL e Leitor com abas, busca de texto e Modo Noturno.',
      ],
    },
    {
      version: 'v1.2.0',
      label: 'Edição inline aprimorada e camadas sobre Whiteout',
      highlights: [
        'Caixas de texto, notas e campos editáveis diretamente no canvas com foco automático ao clicar.',
        'Correção de camadas permitindo escrever texto e posicionar itens perfeitamente acima de máscaras Whiteout.',
      ],
    },
    {
      version: 'v1.1.0',
      label: 'Editor Visual de PDF, Conversão DOCX e OCR',
      highlights: [
        'Adicionado Editor de PDF interativo com texto, whiteout, imagem, desenho livre, links e campos de formulário.',
        'Adicionados módulos DOCX ↔ PDF e estúdio de OCR com geração de PDF pesquisável.',
      ],
    },
    {
      version: 'v1.0.0',
      label: 'Lançamento inicial do PDFCraft Studio',
      highlights: [
        'Painel de controle de arquivos com pastas, favoritos, busca, mesclagem de PDFs, organizador de páginas, carimbo/metadados e leitor.',
        'Interface 100% local com suporte completo a Português (PT-BR), Inglês (EN-US) e Coreano (KO-KO).',
      ],
    },
  ],
  'en-US': [
    {
      version: 'v1.5.0',
      label: 'Complete Annotate Grid, Page Tab & Built-in Guide',
      highlights: [
        'Expanded 2×3 Annotate grid: Sticky Note, Highlight, Insert (T^), Strikeout, Underline, and Rectangle/Shape.',
        'New Page tab inside PDF Editor: Move, Delete, Rotate Left, Rotate Right, Append (blank page or library PDF), and interactive drag-to-Crop.',
        'Added About dialog with localized User Guide and Version History plus footer attribution.',
      ],
    },
    {
      version: 'v1.4.0',
      label: 'Precision Image Pasting & Fitting over Whiteout',
      highlights: [
        'Added Ctrl+V clipboard image paste with WebP-to-PNG normalization and automatic centering over whiteout masks.',
        'Added 4-corner resize handles with aspect-ratio lock (WYSIWYG commit), arrow-key micro-nudging, and "Fit to whiteout" inspector control.',
      ],
    },
    {
      version: 'v1.3.0',
      label: 'PDF Comparison, Print/Export Suite, Signatures & Multi-Tab Reader',
      highlights: [
        'Added Compare PDFs studio (side-by-side, pixel overlay diff, and text diff).',
        'Added Booklet & N-Up imposition, margin crop, PNG/JPG/Markdown/HTML export, and Form Flattening.',
        'Added reusable Signatures pad, Redo stack, URL import, and Multi-Tab Reader with text search & Night Mode.',
      ],
    },
    {
      version: 'v1.2.0',
      label: 'Inline Canvas Editing & Whiteout Layering',
      highlights: [
        'Enabled direct click-to-type inline editing for text boxes, sticky notes, and form fields.',
        'Fixed layer ordering so text and overlays edit cleanly on top of whiteout masks.',
      ],
    },
    {
      version: 'v1.1.0',
      label: 'Interactive PDF Editor, DOCX Studio & OCR',
      highlights: [
        'Introduced interactive PDF Editor with text, whiteout, image, freehand, links, and fillable AcroForm fields.',
        'Added bidirectional DOCX ↔ PDF workflow and Tesseract OCR studio with searchable PDF output.',
      ],
    },
    {
      version: 'v1.0.0',
      label: 'Initial PDFCraft Studio Release',
      highlights: [
        'Launched browser-local File Manager with folders, favorites, Merge Studio, Page Organizer, Stamp/Metadata, and Reader.',
        'Full trilingual UI across Portuguese (PT-BR), English (EN-US), and Korean (KO-KO).',
      ],
    },
  ],
  'ko-KO': [
    {
      version: 'v1.5.0',
      label: '주석 6종, 페이지 탭 및 내장 가이드 추가',
      highlights: [
        '주석 탭 2×3 도구 구성: 스티커 메모, 형광펜, 삽입(T^), 취소선, 밑줄, 사각형/도형.',
        'PDF 편집기 내 페이지 탭 신설: 이동, 삭제, 왼쪽/오른쪽 회전, 빈 페이지 또는 PDF 추가, 드래그 영역 자르기.',
        '3개 국어 사용 가이드와 버전 기록을 담은 정보(About) 창 및 하단 제작자 워터마크 추가.',
      ],
    },
    {
      version: 'v1.4.0',
      label: '화이트아웃 위 이미지 붙여넣기 및 정밀 배치 개선',
      highlights: [
        'Ctrl+V 클립보드 이미지 붙여넣기(WebP→PNG 자동 변환) 및 화이트아웃 자동 중앙 맞춤 지원.',
        '4모서리 크기 조절 핸들, 비율 유지 잠금, 방향키 미세 이동 및 "화이트아웃에 맞추기" 기능 추가.',
      ],
    },
    {
      version: 'v1.3.0',
      label: 'PDF 비교, 인쇄/내보내기, 서명 및 멀티탭 리더',
      highlights: [
        '두 PDF를 나란히·오버레이·텍스트로 대조하는 비교 스튜디오 추가.',
        '소책자(Booklet), N-Up, 여백 자르기, PNG/JPG/MD/HTML 내보내기, 양식 병합 추가.',
        '재사용 가능한 서명 패드, 다시 실행(Redo), URL 불러오기, 멀티탭·야간 모드·텍스트 검색 리더 지원.',
      ],
    },
    {
      version: 'v1.2.0',
      label: '인라인 편집 및 화이트아웃 레이어 개선',
      highlights: [
        '캔버스 위 텍스트 상자·메모·입력 필드를 클릭 즉시 직접 입력하도록 개선.',
        '화이트아웃 영역 위에서도 텍스트와 요소를 매끄럽게 편집할 수 있도록 레이어 구조 수정.',
      ],
    },
    {
      version: 'v1.1.0',
      label: '대화형 PDF 편집기, DOCX 변환 및 OCR 추가',
      highlights: [
        '텍스트, 화이트아웃, 이미지, 자유 그리기, 링크, 양식 필드를 갖춘 PDF 편집기 출시.',
        'DOCX ↔ PDF 양방향 워크플로우 및 검색 가능한 PDF 생성 OCR 스튜디오 추가.',
      ],
    },
    {
      version: 'v1.0.0',
      label: 'PDFCraft Studio 최초 출시',
      highlights: [
        '폴더·즐겨찾기 파일 관리 대시보드, PDF 병합, 페이지 구성, 스탬프/메타데이터, 리더 제공.',
        '포르투갈어(PT-BR)·영어(EN-US)·한국어(KO-KO) 3개 언어 완벽 지원.',
      ],
    },
  ],
};

function renderSectionIcon(kind: GuideSection['icon']) {
  switch (kind) {
    case 'editor':
      return <FileEdit className="w-4 h-4 text-[#C83228] dark:text-red-400" aria-hidden="true" />;
    case 'files':
      return <FolderKanban className="w-4 h-4 text-[#C83228] dark:text-red-400" aria-hidden="true" />;
    case 'docx':
      return <ScanText className="w-4 h-4 text-[#C83228] dark:text-red-400" aria-hidden="true" />;
    case 'compare':
      return <GitCompare className="w-4 h-4 text-[#C83228] dark:text-red-400" aria-hidden="true" />;
  }
}

export function AboutModal({
  locale,
  onChangeLocale,
  onClose,
}: AboutModalProps) {
  const [activeTab, setActiveTab] = useState<'guide' | 'changelog'>('guide');

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  const guide = GUIDE_CONTENT[locale];
  const releases = CHANGELOG_DATA[locale];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-modal-title"
        data-testid="about-modal"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[86vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4 bg-white dark:bg-slate-900">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-md bg-[#C83228] text-white flex items-center justify-center font-display font-bold text-[14px] tracking-tight shrink-0 mt-0.5">
              PC
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2
                  id="about-modal-title"
                  className="text-[18px] font-bold text-slate-900 dark:text-slate-100 tracking-tight"
                >
                  {t(locale, 'aboutTitle')}
                </h2>
                <span className="font-mono text-[11.5px] font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800">
                  v1.5.0
                </span>
              </div>
              <p className="text-[13px] text-slate-600 dark:text-slate-400 mt-0.5 leading-snug">
                {t(locale, 'aboutSubtitle')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t(locale, 'aboutClose')}
            className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Tab Bar + Guide Language Switcher */}
        <div className="px-6 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" className="flex items-center gap-6">
            <button
              type="button"
              role="tab"
              data-testid="about-tab-guide"
              aria-selected={activeTab === 'guide'}
              onClick={() => setActiveTab('guide')}
              className={`inline-flex items-center gap-2 py-3 text-[13.5px] font-semibold border-b-2 whitespace-nowrap ${
                activeTab === 'guide'
                  ? 'border-[#C83228] text-[#C83228] dark:text-red-400'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <BookOpen className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t(locale, 'aboutTabGuide')}</span>
            </button>

            <button
              type="button"
              role="tab"
              data-testid="about-tab-changelog"
              aria-selected={activeTab === 'changelog'}
              onClick={() => setActiveTab('changelog')}
              className={`inline-flex items-center gap-2 py-3 text-[13.5px] font-semibold border-b-2 whitespace-nowrap ${
                activeTab === 'changelog'
                  ? 'border-[#C83228] text-[#C83228] dark:text-red-400'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <History className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t(locale, 'aboutTabChangelog')}</span>
            </button>
          </div>

          <div
            role="group"
            aria-label={t(locale, 'languageLabel')}
            data-testid="about-locale-switcher"
            className="inline-flex items-center gap-1 py-1.5"
          >
            <Globe className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 mr-1 shrink-0" aria-hidden="true" />
            <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-0.5">
              {SUPPORTED_LOCALES.map((opt) => {
                const isActive = locale === opt.code;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    data-testid={`about-locale-${opt.code}`}
                    aria-pressed={isActive}
                    aria-label={`${opt.shortLabel} — ${opt.nativeName}`}
                    onClick={() => onChangeLocale(opt.code)}
                    className={`px-2 py-1 rounded text-[11.5px] font-mono font-semibold whitespace-nowrap ${
                      isActive
                        ? 'bg-[#C83228] text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {opt.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5 bg-[#F8F9FA] dark:bg-slate-950">
          {activeTab === 'guide' ? (
            <div className="space-y-4" data-testid="about-guide-panel">
              <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 flex items-center gap-2.5 text-[13px] text-slate-700 dark:text-slate-300">
                <Layers className="w-4 h-4 text-[#C83228] dark:text-red-400 shrink-0" aria-hidden="true" />
                <span>{guide.privacyBadge}</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {guide.sections.map((section) => (
                  <article
                    key={section.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2.5"
                  >
                    <div className="flex items-center gap-2">
                      {renderSectionIcon(section.icon)}
                      <h3 className="text-[14px] font-semibold text-slate-900 dark:text-slate-100">
                        {section.title}
                      </h3>
                    </div>
                    <p className="text-[12.5px] text-slate-600 dark:text-slate-400 leading-relaxed">
                      {section.summary}
                    </p>
                    <ul className="space-y-1.5 text-[12.5px] text-slate-700 dark:text-slate-300 leading-relaxed list-disc pl-4">
                      {section.bullets.map((bullet, idx) => (
                        <li key={idx}>{bullet}</li>
                      ))}
                    </ul>
                  </article>
                ))}
              </div>

              {/* Shortcuts panel */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <Keyboard className="w-4 h-4 text-[#C83228] dark:text-red-400" aria-hidden="true" />
                  <h3 className="text-[14px] font-semibold text-slate-900 dark:text-slate-100">
                    {guide.shortcutsTitle}
                  </h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {guide.shortcuts.map((item) => (
                    <div
                      key={item.keys}
                      className="flex items-start gap-2.5 p-2.5 rounded-md bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800"
                    >
                      <kbd className="font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0">
                        {item.keys}
                      </kbd>
                      <span className="text-[12px] text-slate-600 dark:text-slate-400 leading-snug">
                        {item.desc}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3" data-testid="about-changelog-panel">
              {releases.map((release, index) => (
                <article
                  key={release.version}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2"
                >
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`font-mono text-[12px] font-bold px-2 py-0.5 rounded ${
                          index === 0
                            ? 'bg-[#C83228] text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        {release.version}
                      </span>
                      <h3 className="text-[14px] font-semibold text-slate-900 dark:text-slate-100">
                        {release.label}
                      </h3>
                    </div>
                    <FileText
                      className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 shrink-0"
                      aria-hidden="true"
                    />
                  </div>
                  <ul className="space-y-1.5 text-[12.5px] text-slate-700 dark:text-slate-300 leading-relaxed list-disc pl-5">
                    {release.highlights.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4">
          <span className="text-[12px] font-medium text-slate-500 dark:text-slate-400">
            PDFCraft Studio · {t(locale, 'footerWatermark')}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-md bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white text-white dark:text-slate-900 text-[13px] font-medium transition-colors whitespace-nowrap shrink-0"
          >
            {t(locale, 'aboutClose')}
          </button>
        </div>
      </div>
    </div>
  );
}
