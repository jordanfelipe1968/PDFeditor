export type Locale = 'pt-BR' | 'en-US' | 'ko-KO';

export type WorkspaceView =
  | 'dashboard'
  | 'merge'
  | 'organize'
  | 'stamp'
  | 'viewer';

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
