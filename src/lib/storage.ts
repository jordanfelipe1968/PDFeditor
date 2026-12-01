import type { Locale, ManagedPdfFile, PdfFolder } from '../types/pdf';
import { createSeedPdf, inspectPdfBytes } from './pdfEngine';

const DB_NAME = 'pdfcraft_studio_db';
const DB_VERSION = 1;
const STORE_FILES = 'files';
const STORE_FOLDERS = 'folders';
const STORE_META = 'meta';
const LOCALE_STORAGE_KEY = 'pdfcraft_locale';
const THEME_STORAGE_KEY = 'pdfcraft_theme';

export type ThemeMode = 'light' | 'dark';

export const SYSTEM_FOLDERS: PdfFolder[] = [
  { id: 'general', name: 'General', isSystem: true, createdAt: 1 },
  { id: 'reports', name: 'Reports', isSystem: true, createdAt: 2 },
  { id: 'contracts', name: 'Contracts', isSystem: true, createdAt: 3 },
  { id: 'merged', name: 'Merged', isSystem: true, createdAt: 4 },
];

export function loadSavedLocale(): Locale {
  try {
    const raw = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (raw === 'pt-BR' || raw === 'en-US' || raw === 'ko-KO') {
      return raw;
    }
  } catch {
    // Ignore storage restriction
  }
  return 'pt-BR';
}

export function saveLocale(locale: Locale): void {
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Ignore storage restriction
  }
}

export function loadSavedTheme(): ThemeMode {
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'dark' || raw === 'light') {
      return raw;
    }
  } catch {
    // Ignore storage restriction
  }
  return 'light';
}

export function saveTheme(theme: ThemeMode): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage restriction
  }
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_FILES)) {
        db.createObjectStore(STORE_FILES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_FOLDERS)) {
        db.createObjectStore(STORE_FOLDERS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(storeName: string, key: string): Promise<T | undefined> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut<T>(storeName: string, value: T): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDelete(storeName: string, key: string): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

interface StoredPdfRecord extends Omit<ManagedPdfFile, 'bytes'> {
  bytes: ArrayBuffer;
}

function toStoredRecord(file: ManagedPdfFile): StoredPdfRecord {
  const copy = new Uint8Array(file.bytes.byteLength);
  copy.set(file.bytes);
  return {
    ...file,
    bytes: copy.buffer,
  };
}

function fromStoredRecord(record: StoredPdfRecord): ManagedPdfFile {
  return {
    ...record,
    bytes: new Uint8Array(record.bytes),
  };
}

async function buildInitialSeedFiles(): Promise<ManagedPdfFile[]> {
  const now = Date.now();
  const seeds: Array<{
    id: string;
    name: string;
    folderId: string;
    starred: boolean;
    offsetMs: number;
    spec: Parameters<typeof createSeedPdf>[0];
  }> = [
    {
      id: 'seed-q4-financial',
      name: 'Q4_Financial_Summary.pdf',
      folderId: 'reports',
      starred: true,
      offsetMs: 1000 * 60 * 60 * 3,
      spec: {
        title: 'Q4 Financial Summary 2026',
        subtitle: 'Consolidated Operating Performance & Margin Review',
        author: 'Helena Duarte',
        subject: 'Quarterly Financial Report',
        keywords: 'finance, q4, revenue, margins',
        accentHex: [0.78, 0.2, 0.16],
        pages: [
          {
            heading: 'Executive Revenue Overview',
            summary: 'Annual recurring revenue closed Q4 with disciplined operating leverage across enterprise and mid-market cohorts.',
            bullets: [
              'Gross margin expanded by 340 bps year-over-year to 78.4%',
              'Net dollar retention stabilized at 118% across multi-year agreements',
              'Operating cash flow reached $4.8M with zero external debt draw',
            ],
            metricLabel: 'Quarterly Revenue',
            metricValue: '$14.2M (+24.8% YoY)',
          },
          {
            heading: 'Regional Performance Split',
            summary: 'Balanced regional expansion led by Latin America, North America, and Asia-Pacific partner channels.',
            bullets: [
              'Americas contributed 61% of total billings with 19-day median close cycle',
              'APAC enterprise adoption grew 42% following Korean localization launch',
              'Direct self-serve upgrades accounted for 29% of net new ARR',
            ],
            metricLabel: 'Enterprise Accounts',
            metricValue: '418 Active Teams',
          },
          {
            heading: '2027 Capital Allocation',
            summary: 'Capital deployment prioritizes local-first document infrastructure, security audits, and customer engineering.',
            bullets: [
              '45% allocated to core rendering and document engine engineering',
              '30% dedicated to regional customer onboarding and compliance',
              '25% reserved as strategic liquidity buffer',
            ],
            metricLabel: 'Target Operating Margin',
            metricValue: '22.5% FY2027',
          },
        ],
      },
    },
    {
      id: 'seed-service-agreement',
      name: 'Master_Service_Agreement_2026.pdf',
      folderId: 'contracts',
      starred: true,
      offsetMs: 1000 * 60 * 60 * 18,
      spec: {
        title: 'Master Service Agreement',
        subtitle: 'Standard Commercial Licensing & Privacy Terms',
        author: 'Marcus Almeida',
        subject: 'Commercial Legal Agreement',
        keywords: 'contract, legal, sla, privacy',
        accentHex: [0.12, 0.25, 0.44],
        pages: [
          {
            heading: 'Scope & Local Privacy Guarantee',
            summary: 'All document processing executes exclusively inside the client runtime without external cloud transmission.',
            bullets: [
              'Zero telemetry collection and zero third-party document storage',
              'Perpetual access to exported ISO-32000 standard PDF artifacts',
              'Quarterly security verification and dependency auditing',
            ],
            metricLabel: 'Agreement Term',
            metricValue: '24 Months (Auto-Review)',
          },
          {
            heading: 'Execution & Signatory Schedule',
            summary: 'Authorized representatives confirm deliverables, milestone acceptance criteria, and notice addresses below.',
            bullets: [
              'Primary legal notices delivered electronically with cryptographic digest',
              'Governing jurisdiction aligned with enterprise procurement addendum',
              'Signature block prepared for dual-party countersignature',
            ],
            metricLabel: 'SLA Uptime Commitment',
            metricValue: '99.95% Guaranteed',
          },
        ],
      },
    },
    {
      id: 'seed-product-roadmap',
      name: 'Product_Architecture_Deck.pdf',
      folderId: 'reports',
      starred: false,
      offsetMs: 1000 * 60 * 60 * 44,
      spec: {
        title: 'PDFCraft Engine Architecture',
        subtitle: 'High-Throughput Document Pipeline & Localization Blueprint',
        author: 'Ji-Hoon Kim',
        subject: 'Technical Architecture',
        keywords: 'architecture, pdf, localization, roadmap',
        accentHex: [0.17, 0.36, 0.31],
        pages: [
          {
            heading: 'Modular Pipeline Overview',
            summary: 'PDFCraft decouples binary PDF stream assembly from canvas rendering for instant responsiveness on large files.',
            bullets: [
              'Zero-copy Uint8Array cloning protects active documents during worker rendering',
              'IndexedDB persistence retains workspace folders across browser sessions',
              'Deterministic page indexing prevents off-by-one extraction defects',
            ],
            metricLabel: 'Engine Latency',
            metricValue: '< 45 ms per Merge',
          },
          {
            heading: 'Trilingual Localization Matrix',
            summary: 'Complete UI parity across Brazilian Portuguese, US English, and Korean with locale-aware numeric formatting.',
            bullets: [
              'Noto Sans KR paired with Plus Jakarta Sans for balanced CJK + Latin rhythm',
              'Verified key parity across pt-BR, en-US, and ko-KO dictionaries',
              'Contextual file size and calendar formatting per active language',
            ],
            metricLabel: 'Supported Locales',
            metricValue: 'PT-BR · EN-US · KO-KO',
          },
          {
            heading: 'Batch File Control Panel',
            summary: 'Multi-select checkboxes unlock single-click batch merge, folder migration, and simultaneous downloads.',
            bullets: [
              'Live search spans document filenames, titles, authors, and keywords',
              'List and thumbnail grid layouts adapt cleanly to desktop and mobile',
              'Non-destructive Copy mode protects source files during stamping',
            ],
            metricLabel: 'Workspace Operations',
            metricValue: 'Merge · Split · Stamp',
          },
          {
            heading: 'Release Verification Checklist',
            summary: 'Every release validates round-trip PDF structure integrity before publishing updates.',
            bullets: [
              'Unit tests confirm page range grammar and rotation angle math',
              'Cross-document metadata preservation checked after reordering',
              'Zero broken streams across multi-step merge and split chains',
            ],
            metricLabel: 'Suite Verification',
            metricValue: '100% Pass Rate',
          },
        ],
      },
    },
    {
      id: 'seed-onboarding',
      name: 'Team_Onboarding_Checklist.pdf',
      folderId: 'general',
      starred: false,
      offsetMs: 1000 * 60 * 60 * 72,
      spec: {
        title: 'Team Onboarding Checklist',
        subtitle: 'First-Week Document Workflow Guide',
        author: 'Sofia Mendes',
        subject: 'Operations Guide',
        keywords: 'onboarding, checklist, handbook',
        accentHex: [0.35, 0.27, 0.48],
        pages: [
          {
            heading: 'Day One Workspace Setup',
            summary: 'Follow these steps to organize your contract folders and prepare weekly reporting bundles.',
            bullets: [
              'Import existing client PDFs directly into Contracts or Reports',
              'Star frequently referenced templates for quick sidebar access',
              'Use Merge Studio to assemble Monday executive briefing packets',
            ],
            metricLabel: 'Estimated Setup',
            metricValue: '5 Minutes',
          },
          {
            heading: 'Stamping & Archival Standards',
            summary: 'Apply consistent page numbering and confidentiality stamps before distributing external packets.',
            bullets: [
              'Enable bottom-right page numbering on multi-document bundles',
              'Populate Author and Subject metadata for clean archive searchability',
              'Export final deliverables and retain originals in your workspace folders',
            ],
            metricLabel: 'Archive Format',
            metricValue: 'PDF 1.7 Standard',
          },
        ],
      },
    },
  ];

  const created: ManagedPdfFile[] = [];
  for (const item of seeds) {
    const bytes = await createSeedPdf(item.spec);
    const inspected = await inspectPdfBytes(bytes);
    created.push({
      id: item.id,
      name: item.name,
      folderId: item.folderId,
      size: bytes.byteLength,
      pageCount: inspected.pageCount,
      createdAt: now - item.offsetMs,
      updatedAt: now - item.offsetMs,
      starred: item.starred,
      bytes,
      metadata: inspected.metadata,
    });
  }
  return created;
}

export async function loadInitialWorkspace(): Promise<{
  files: ManagedPdfFile[];
  folders: PdfFolder[];
}> {
  try {
    const seededFlag = await idbGet<{ key: string; value: boolean }>(STORE_META, 'seeded_v1');
    const storedFolders = await idbGetAll<PdfFolder>(STORE_FOLDERS);
    const folders =
      storedFolders.length > 0
        ? mergeSystemFolders(storedFolders)
        : [...SYSTEM_FOLDERS];

    if (storedFolders.length === 0) {
      for (const folder of folders) {
        await idbPut(STORE_FOLDERS, folder);
      }
    }

    if (!seededFlag?.value) {
      const seedFiles = await buildInitialSeedFiles();
      for (const file of seedFiles) {
        await idbPut(STORE_FILES, toStoredRecord(file));
      }
      await idbPut(STORE_META, { key: 'seeded_v1', value: true });
      return { files: seedFiles, folders };
    }

    const storedFiles = await idbGetAll<StoredPdfRecord>(STORE_FILES);
    const files = storedFiles.map(fromStoredRecord);
    return { files, folders };
  } catch {
    const seedFiles = await buildInitialSeedFiles();
    return { files: seedFiles, folders: [...SYSTEM_FOLDERS] };
  }
}

function mergeSystemFolders(stored: PdfFolder[]): PdfFolder[] {
  const byId = new Map<string, PdfFolder>();
  for (const sys of SYSTEM_FOLDERS) {
    byId.set(sys.id, sys);
  }
  for (const folder of stored) {
    if (!byId.has(folder.id)) {
      byId.set(folder.id, folder);
    }
  }
  return Array.from(byId.values()).sort((a, b) => a.createdAt - b.createdAt);
}

export async function persistFile(file: ManagedPdfFile): Promise<void> {
  try {
    await idbPut(STORE_FILES, toStoredRecord(file));
  } catch {
    // Graceful memory fallback
  }
}

export async function removePersistedFile(id: string): Promise<void> {
  try {
    await idbDelete(STORE_FILES, id);
  } catch {
    // Graceful memory fallback
  }
}

export async function persistFolder(folder: PdfFolder): Promise<void> {
  try {
    await idbPut(STORE_FOLDERS, folder);
  } catch {
    // Graceful memory fallback
  }
}

export async function removePersistedFolder(id: string): Promise<void> {
  try {
    await idbDelete(STORE_FOLDERS, id);
  } catch {
    // Graceful memory fallback
  }
}

export function downloadPdfFile(bytes: Uint8Array, filename: string): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
