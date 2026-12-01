export interface DiffEntry {
  kind: 'same' | 'added' | 'removed';
  text: string;
  lineA?: number;
  lineB?: number;
}

export interface PageDiffReport {
  pageNumber: number;
  entries: DiffEntry[];
  addedCount: number;
  removedCount: number;
  unchangedCount: number;
  hasChanges: boolean;
}

export interface DocumentDiffSummary {
  pages: PageDiffReport[];
  totalPagesCompared: number;
  changedPages: number;
  totalAdded: number;
  totalRemoved: number;
}

function normalizeLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/**
 * Pure Longest Common Subsequence (LCS) line diff between two arrays of lines.
 * Falls back to fast positional diff if either page exceeds 350 lines to stay O(1) ms.
 */
export function diffTextLines(linesA: string[], linesB: string[]): DiffEntry[] {
  const n = linesA.length;
  const m = linesB.length;

  if (n === 0 && m === 0) return [];
  if (n === 0) {
    return linesB.map((text, idx) => ({ kind: 'added', text, lineB: idx + 1 }));
  }
  if (m === 0) {
    return linesA.map((text, idx) => ({ kind: 'removed', text, lineA: idx + 1 }));
  }

  // Guard against extreme DP table size on massive single-page dumps
  if (n * m > 120_000) {
    const out: DiffEntry[] = [];
    const maxLen = Math.max(n, m);
    for (let i = 0; i < maxLen; i += 1) {
      const a = linesA[i];
      const b = linesB[i];
      if (a === b && a !== undefined) {
        out.push({ kind: 'same', text: a, lineA: i + 1, lineB: i + 1 });
      } else {
        if (a !== undefined) out.push({ kind: 'removed', text: a, lineA: i + 1 });
        if (b !== undefined) out.push({ kind: 'added', text: b, lineB: i + 1 });
      }
    }
    return out;
  }

  const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      if (linesA[i] === linesB[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const result: DiffEntry[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (linesA[i] === linesB[j]) {
      result.push({ kind: 'same', text: linesA[i], lineA: i + 1, lineB: j + 1 });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      result.push({ kind: 'removed', text: linesA[i], lineA: i + 1 });
      i += 1;
    } else {
      result.push({ kind: 'added', text: linesB[j], lineB: j + 1 });
      j += 1;
    }
  }

  while (i < n) {
    result.push({ kind: 'removed', text: linesA[i], lineA: i + 1 });
    i += 1;
  }
  while (j < m) {
    result.push({ kind: 'added', text: linesB[j], lineB: j + 1 });
    j += 1;
  }

  return result;
}

/**
 * Compares extracted text arrays of Document A and Document B page-by-page.
 */
export function compareDocumentPages(
  pagesA: ReadonlyArray<string>,
  pagesB: ReadonlyArray<string>
): DocumentDiffSummary {
  const totalPagesCompared = Math.max(pagesA.length, pagesB.length);
  const pages: PageDiffReport[] = [];
  let changedPages = 0;
  let totalAdded = 0;
  let totalRemoved = 0;

  for (let idx = 0; idx < totalPagesCompared; idx += 1) {
    const linesA = normalizeLines(pagesA[idx] ?? '');
    const linesB = normalizeLines(pagesB[idx] ?? '');
    const entries = diffTextLines(linesA, linesB);

    let addedCount = 0;
    let removedCount = 0;
    let unchangedCount = 0;
    for (const entry of entries) {
      if (entry.kind === 'added') addedCount += 1;
      else if (entry.kind === 'removed') removedCount += 1;
      else unchangedCount += 1;
    }

    const hasChanges = addedCount > 0 || removedCount > 0;
    if (hasChanges) changedPages += 1;
    totalAdded += addedCount;
    totalRemoved += removedCount;

    pages.push({
      pageNumber: idx + 1,
      entries,
      addedCount,
      removedCount,
      unchangedCount,
      hasChanges,
    });
  }

  return {
    pages,
    totalPagesCompared,
    changedPages,
    totalAdded,
    totalRemoved,
  };
}
