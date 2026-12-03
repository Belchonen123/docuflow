"use client";

import { useToast } from "@/app/components/ToastProvider";
import {
  beginRenderPageToCanvas,
  loadPdfDocument,
  type PDFDocumentProxy,
} from "@/app/lib/pdf";
import type { ReactNode } from "react";
import { useCallback, useEffect, useRef, useState } from "react";

type Props = {
  fileUrl: string;
  /** When the PDF is still loading, show this many placeholder pages (e.g. from `document.pageCount`). */
  pageCountHint?: number;
  /** Rendered above each page canvas inside a matching overlay (percent-based positioning). */
  renderPageOverlay?: (pageNumber: number) => ReactNode;
  /** Hide per-page "Page n" labels (mobile uses floating indicator). */
  hidePageLabels?: boolean;
};

function PageCanvas({
  pdf,
  pageNumber,
  renderOverlay,
  onRenderError,
  hidePageLabel,
}: {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  renderOverlay?: (pageNumber: number) => ReactNode;
  onRenderError?: (message: string) => void;
  hidePageLabel?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let cancelled = false;
    let renderTask: Awaited<
      ReturnType<typeof beginRenderPageToCanvas>
    >["renderTask"] | null = null;

    void (async () => {
      try {
        const result = await beginRenderPageToCanvas(pdf, pageNumber, canvas);
        renderTask = result.renderTask;
        const { viewport } = result;
        if (cancelled) {
          renderTask.cancel();
          return;
        }
        await renderTask.promise;
        const rect = canvas.getBoundingClientRect();
        if (rect.height < 2 || rect.width < 2) {
          console.warn("[PDFViewer] Page canvas layout may be collapsed", {
            pageNumber,
            viewportCssPx: { width: viewport.width, height: viewport.height },
            canvasPixelSize: { width: canvas.width, height: canvas.height },
            boundingRect: {
              width: rect.width,
              height: rect.height,
              top: rect.top,
              left: rect.left,
            },
          });
        }
      } catch (e) {
        const err = e as { name?: string };
        if (
          !cancelled &&
          err?.name !== "RenderingCancelledException" &&
          err?.name !== "AbortException"
        ) {
          onRenderError?.(
            err instanceof Error ? err.message : "Could not render PDF page",
          );
        }
      }
    })();

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pdf, pageNumber, onRenderError]);

  return (
    <div className="mb-10" id={`pdf-page-${pageNumber}`}>
      {hidePageLabel ? null : (
        <p className="mb-2 text-sm font-medium text-neutral-600">
          Page {pageNumber}
        </p>
      )}
      <div
        ref={wrapperRef}
        className="relative mx-auto inline-block max-w-full"
      >
        <canvas
          ref={canvasRef}
          className="relative z-0 block max-h-[85vh] max-w-full rounded border border-neutral-200 bg-white shadow-sm [transform:translateZ(0)]"
        />
        {renderOverlay ? (
          <div className="pointer-events-none absolute inset-0 z-10">
            <div className="pointer-events-auto h-full w-full">
              {renderOverlay(pageNumber)}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function LoadingSkeleton({ pageCount }: { pageCount: number }) {
  const n = Math.max(1, Math.min(pageCount, 200));
  return (
    <div className="space-y-10" aria-busy="true" aria-label="Loading PDF pages">
      {Array.from({ length: n }, (_, i) => (
        <div key={i}>
          <div className="mb-2 h-4 w-24 animate-pulse rounded bg-neutral-200" />
          <div className="mx-auto flex max-w-full justify-center">
            <div
              className="flex w-full max-w-3xl animate-pulse rounded border border-neutral-200 bg-neutral-100"
              style={{
                aspectRatio: "8.5 / 11",
                minHeight: "min(85vh, 920px)",
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

export function PDFViewer({
  fileUrl,
  pageCountHint,
  renderPageOverlay,
  hidePageLabels,
}: Props) {
  const toast = useToast();
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const renderErrorReportedRef = useRef(false);

  const reportRenderError = useCallback(
    (message: string) => {
      if (renderErrorReportedRef.current) return;
      renderErrorReportedRef.current = true;
      toast.error(message ?? "Something went wrong");
    },
    [toast],
  );

  useEffect(() => {
    let cancelled = false;
    let loaded: PDFDocumentProxy | null = null;
    setPdf(null);
    setLoadFailed(false);

    void (async () => {
      try {
        loaded = await loadPdfDocument(fileUrl);
        if (cancelled) {
          await loaded.destroy();
          return;
        }
        renderErrorReportedRef.current = false;
        setPdf(loaded);
      } catch (e) {
        if (!cancelled) {
          const raw =
            e instanceof Error ? e.message : String(e);
          toast.error(raw ?? "Something went wrong");
          setLoadFailed(true);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (loaded) {
        void loaded.destroy();
      }
      setPdf(null);
    };
  }, [fileUrl, toast]);

  if (loadFailed) {
    return (
      <p className="rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm text-neutral-700">
        PDF could not be displayed. Details were shown in a notification.
      </p>
    );
  }

  if (!pdf) {
    return (
      <LoadingSkeleton
        pageCount={pageCountHint ?? 1}
      />
    );
  }

  return (
    <div>
      {Array.from({ length: pdf.numPages }, (_, index) => (
        <PageCanvas
          key={index + 1}
          pdf={pdf}
          pageNumber={index + 1}
          renderOverlay={renderPageOverlay}
          onRenderError={reportRenderError}
          hidePageLabel={hidePageLabels}
        />
      ))}
    </div>
  );
}
