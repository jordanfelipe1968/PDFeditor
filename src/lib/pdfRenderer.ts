import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

// Cache rendered thumbnail data URLs keyed by `${fileId}:${updatedAt}:${pageIndex}:${width}`
const thumbnailCache = new Map<string, string>();
const MAX_CACHE_ENTRIES = 160;

export async function renderPdfPageToDataUrl(
  bytes: Uint8Array,
  pageNumber1Based: number,
  targetWidth: number,
  cacheKey?: string
): Promise<{ dataUrl: string; width: number; height: number }> {
  if (cacheKey && thumbnailCache.has(cacheKey)) {
    return { dataUrl: thumbnailCache.get(cacheKey)!, width: targetWidth, height: Math.round(targetWidth * 1.414) };
  }

  // Always pass a cloned buffer so pdf.js worker transfer never detaches caller's Uint8Array
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);

  const loadingTask = pdfjsLib.getDocument({ data: copy });
  const pdf = await loadingTask.promise;

  try {
    const safePage = Math.min(Math.max(1, pageNumber1Based), pdf.numPages);
    const page = await pdf.getPage(safePage);
    const baseViewport = page.getViewport({ scale: 1 });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const scale = (targetWidth / baseViewport.width) * dpr;
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);

    await page.render({
      canvas,
      viewport,
      background: '#FFFFFF',
    }).promise;

    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    if (cacheKey) {
      if (thumbnailCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = thumbnailCache.keys().next().value;
        if (oldestKey) thumbnailCache.delete(oldestKey);
      }
      thumbnailCache.set(cacheKey, dataUrl);
    }

    return {
      dataUrl,
      width: Math.round(viewport.width / dpr),
      height: Math.round(viewport.height / dpr),
    };
  } finally {
    await loadingTask.destroy();
  }
}

export async function renderPdfPageToCanvas(
  bytes: Uint8Array,
  pageNumber1Based: number,
  canvas: HTMLCanvasElement,
  scaleFactor: number
): Promise<{ width: number; height: number }> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);

  const loadingTask = pdfjsLib.getDocument({ data: copy });
  const pdf = await loadingTask.promise;

  try {
    const safePage = Math.min(Math.max(1, pageNumber1Based), pdf.numPages);
    const page = await pdf.getPage(safePage);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const viewport = page.getViewport({ scale: scaleFactor * dpr });

    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    canvas.style.width = `${Math.round(viewport.width / dpr)}px`;
    canvas.style.height = `${Math.round(viewport.height / dpr)}px`;

    await page.render({
      canvas,
      viewport,
      background: '#FFFFFF',
    }).promise;

    return {
      width: Math.round(viewport.width / dpr),
      height: Math.round(viewport.height / dpr),
    };
  } finally {
    await loadingTask.destroy();
  }
}
