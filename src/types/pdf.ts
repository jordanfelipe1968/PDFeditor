export type Locale = 'pt-BR' | 'en-US' | 'ko-KO';

export type WorkspaceView =
  | 'dashboard'
  | 'editor'
  | 'merge'
  | 'organize'
  | 'compare'
  | 'export'
  | 'docx'
  | 'ocr'
  | 'stamp'
  | 'viewer';

export type EditorToolMode =
  | 'select'
  | 'text'
  | 'whiteout'
  | 'image'
  | 'signature'
  | 'freehand'
  | 'link'
  | 'form-text'
  | 'form-checkbox'
  | 'form-dropdown'
  | 'highlight'
  | 'note'
  | 'insert-caret'
  | 'strikeout'
  | 'underline'
  | 'shape'
  | 'crop';

export type ShapeKind = 'rect' | 'ellipse';

export interface NormalizedPoint {
  x: number; // 0..1 relative to page width
  y: number; // 0..1 relative to page height (top-down)
}

export interface PdfEditorAnnotation {
  id: string;
  pageNumber: number; // 1-based
  type:
    | 'text'
    | 'whiteout'
    | 'image'
    | 'freehand'
    | 'link'
    | 'form-text'
    | 'form-checkbox'
    | 'form-dropdown'
    | 'highlight'
    | 'note'
    | 'insert-caret'
    | 'strikeout'
    | 'underline'
    | 'shape';
  x: number; // 0..1 top-left X
  y: number; // 0..1 top-left Y
  width: number; // 0..1
  height: number; // 0..1
  text?: string;
  fontSize?: number;
  bold?: boolean;
  color?: string; // hex #RRGGBB
  strokeWidth?: number;
  points?: NormalizedPoint[]; // for freehand
  imageDataUrl?: string; // data:image/png;base64,... or image/jpeg
  naturalWidth?: number; // original pixel width for aspect-locked resizing
  naturalHeight?: number; // original pixel height for aspect-locked resizing
  url?: string; // for link
  fieldName?: string; // for form fields
  options?: string[]; // for form-dropdown
  checked?: boolean; // for form-checkbox
  shapeKind?: ShapeKind;
}

export type DocPageMarginPreset = 'normal' | 'narrow' | 'wide';

export interface EditableRichDoc {
  title: string;
  author: string;
  content: string; // clean multi-paragraph text fallback (also synced from OCR/txt)
  html?: string; // sanitized WYSIWYG HTML for Word/ONLYOFFICE-style editing
  pageMargins?: DocPageMarginPreset;
  sourceName?: string;
}

export type OcrLanguageCode = 'por' | 'eng' | 'kor';

export type ReaderLayoutMode = 'single' | 'double' | 'continuous';

export interface SavedSignature {
  id: string;
  name: string;
  dataUrl: string;
  createdAt: number;
}

export type SortField = 'updatedAt' | 'name' | 'size' | 'pageCount';
export type SortDirection = 'asc' | 'desc';
export type FileLayoutMode = 'table' | 'grid';

export interface PdfMetadataInfo {
  title: string;
  author: string;
  subject: string;
  keywords: string;
}

export interface ManagedPdfFile {
  id: string;
  name: string;
  folderId: string;
  size: number;
  pageCount: number;
  createdAt: number;
  updatedAt: number;
  starred: boolean;
  bytes: Uint8Array;
  metadata: PdfMetadataInfo;
}

export interface PdfFolder {
  id: string;
  name: string;
  isSystem?: boolean;
  createdAt: number;
}

export interface MergeSourceItem {
  entryId: string;
  fileId: string;
  pageRange: string;
}

export interface PagePlanItem {
  planId: string;
  sourceIndex: number; // 0-based index into original PDF
  rotationDelta: number; // 0, 90, 180, 270
}

export type WatermarkPosition = 'diagonal' | 'header' | 'footer';
export type WatermarkColor = 'crimson' | 'slate' | 'navy';

export interface WatermarkConfig {
  enabled: boolean;
  text: string;
  opacity: number; // 0.08 to 0.6
  fontSize: number; // 18 to 64
  position: WatermarkPosition;
  color: WatermarkColor;
}

export type PageNumberPosition = 'bottom-center' | 'bottom-right' | 'top-right';

export interface PageNumberConfig {
  enabled: boolean;
  position: PageNumberPosition;
  startAt: number;
  prefix: string;
}

export interface OperationNotice {
  id: string;
  tone: 'success' | 'error' | 'info';
  message: string;
}
