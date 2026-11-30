import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ExtractedPdfPageText {
  pageNumber: number;
  text: string;
}

/**
 * Extracts embedded text layer from all (or selected) pages of a PDF using pdfjs-dist.
 * Runs 100% locally in the browser in milliseconds.
 */
export async function extractPdfTextPages(
  bytes: Uint8Array,
  pageNumbers?: number[]
): Promise<ExtractedPdfPageText[]> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);

  const loadingTask = pdfjsLib.getDocument({ data: copy });
  const pdf = await loadingTask.promise;

  try {
    const targets =
      pageNumbers && pageNumbers.length > 0
        ? pageNumbers.filter((n) => n >= 1 && n <= pdf.numPages)
        : Array.from({ length: pdf.numPages }, (_, i) => i + 1);

    const results: ExtractedPdfPageText[] = [];
    for (const pageNum of targets) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();

      // Reconstruct readable lines by grouping text items with similar vertical Y position
      const lines: string[] = [];
      let currentLine = '';
      let lastY: number | null = null;

      for (const item of textContent.items) {
        if (!('str' in item)) continue;
        const str = item.str;
        const y = Array.isArray(item.transform) ? Math.round(item.transform[5]) : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 6) {
          if (currentLine.trim()) lines.push(currentLine.trim());
          currentLine = str;
        } else {
          currentLine += currentLine && str && !currentLine.endsWith(' ') && !str.startsWith(' ')
            ? ` ${str}`
            : str;
        }
        if (y !== null) lastY = y;
      }
      if (currentLine.trim()) {
        lines.push(currentLine.trim());
      }

      results.push({
        pageNumber: pageNum,
        text: lines.join('\n'),
      });
    }
    return results;
  } finally {
    await loadingTask.destroy();
  }
}
