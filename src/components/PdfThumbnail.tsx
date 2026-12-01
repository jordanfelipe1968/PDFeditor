import { useEffect, useState } from 'react';
import { FileText } from 'lucide-react';
import { renderPdfPageToDataUrl } from '../lib/pdfRenderer';

interface PdfThumbnailProps {
  fileId: string;
  updatedAt: number;
  bytes: Uint8Array;
  pageNumber?: number; // 1-based
  rotationDelta?: number;
  targetWidth?: number;
  alt: string;
  className?: string;
}

export function PdfThumbnail({
  fileId,
  updatedAt,
  bytes,
  pageNumber = 1,
  rotationDelta = 0,
  targetWidth = 220,
  alt,
  className = '',
}: PdfThumbnailProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    const cacheKey = `${fileId}:${updatedAt}:p${pageNumber}:w${targetWidth}`;

    renderPdfPageToDataUrl(bytes, pageNumber, targetWidth, cacheKey)
      .then((res) => {
        if (active) {
          setDataUrl(res.dataUrl);
        }
      })
      .catch(() => {
        if (active) {
          setFailed(true);
        }
      });

    return () => {
      active = false;
    };
  }, [fileId, updatedAt, bytes, pageNumber, targetWidth]);

  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-800 text-slate-400 dark:text-slate-500 ${className}`}
      >
        <FileText className="w-6 h-6 mb-1" aria-hidden="true" />
        <span className="text-[11px] font-mono tabular-nums">P.{pageNumber}</span>
      </div>
    );
  }

  if (!dataUrl) {
    return (
      <div
        className={`animate-pulse bg-slate-100 dark:bg-slate-800 ${className}`}
        aria-hidden="true"
      />
    );
  }

  return (
    <div className={`overflow-hidden bg-white flex items-center justify-center ${className}`}>
      <img
        src={dataUrl}
        alt={alt}
        referrerPolicy="no-referrer"
        style={
          rotationDelta % 360 !== 0
            ? { transform: `rotate(${rotationDelta}deg)` }
            : undefined
        }
        className="w-full h-full object-contain transition-transform duration-150"
      />
    </div>
  );
}
