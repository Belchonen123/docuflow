"use client";

import { beginRenderPageToCanvas, loadPdfDocument } from "@/app/lib/pdf";
import type { PDFDocumentProxy } from "@/app/lib/pdf";
import { cn } from "@/app/lib/cn";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

type FieldPct = { x: number; y: number; width: number; height: number };

function cropFractions(field: FieldPct, padFrac = 0.3): {
  cx1: number;
  cy1: number;
  cx2: number;
  cy2: number;
} {
  const fx = field.x / 100;
  const fy = field.y / 100;
  const fw = field.width / 100;
  const fh = field.height / 100;
  let cx1 = fx - fw * padFrac;
  let cy1 = fy - fh * padFrac;
  let cx2 = fx + fw + fw * padFrac;
  let cy2 = fy + fh + fh * padFrac;
  cx1 = Math.max(0, cx1);
  cy1 = Math.max(0, cy1);
  cx2 = Math.min(1, cx2);
  cy2 = Math.min(1, cy2);
  if (cx2 <= cx1) cx2 = Math.min(1, cx1 + 0.02);
  if (cy2 <= cy1) cy2 = Math.min(1, cy1 + 0.02);
  return { cx1, cy1, cx2, cy2 };
}

function fieldOverlayPctWithinCrop(
  field: FieldPct,
  crop: { cx1: number; cy1: number; cx2: number; cy2: number },
): { left: number; top: number; width: number; height: number } {
  const fx = field.x / 100;
  const fy = field.y / 100;
  const fw = field.width / 100;
  const fh = field.height / 100;
  const cw = crop.cx2 - crop.cx1;
  const ch = crop.cy2 - crop.cy1;
  return {
    left: ((fx - crop.cx1) / cw) * 100,
    top: ((fy - crop.cy1) / ch) * 100,
    width: (fw / cw) * 100,
    height: (fh / ch) * 100,
  };
}

type Props = {
  pdfUrl: string;
  pageNumber: number;
  field: FieldPct;
  ringClassName: string;
  className?: string;
};

export function SigningPdfCrop({
  pdfUrl,
  pageNumber,
  field,
  ringClassName,
  className,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pageAspect, setPageAspect] = useState(8.5 / 11);
  const [layoutTick, setLayoutTick] = useState(0);

  const crop = useMemo(() => cropFractions(field), [field]);
  const overlay = useMemo(
    () => fieldOverlayPctWithinCrop(field, crop),
    [field, crop],
  );

  useEffect(() => {
    let cancelled = false;
    let loaded: PDFDocumentProxy | null = null;
    setPdf(null);
    setError(null);
    void (async () => {
      try {
        loaded = await loadPdfDocument(pdfUrl);
        if (cancelled) {
          await loaded.destroy();
          return;
        }
        setPdf(loaded);
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Could not load PDF");
        }
      }
    })();
    return () => {
      cancelled = true;
      if (loaded) void loaded.destroy();
      setPdf(null);
    };
  }, [pdfUrl]);

  useEffect(() => {
    if (!pdf || !canvasRef.current) return;
    const canvas = canvasRef.current;
    let cancelled = false;
    let renderTask: Awaited<
      ReturnType<typeof beginRenderPageToCanvas>
    >["renderTask"] | null = null;

    void (async () => {
      try {
        const result = await beginRenderPageToCanvas(
          pdf,
          pageNumber,
          canvas,
          2,
        );
        renderTask = result.renderTask;
        const { viewport } = result;
        setPageAspect(viewport.width / viewport.height);
        if (cancelled) {
          renderTask.cancel();
          return;
        }
        await renderTask.promise;
        setLayoutTick((n) => n + 1);
      } catch {
        /* cancelled */
      }
    })();

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pdf, pageNumber]);

  useLayoutEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    const canvas = canvasRef.current;
    if (!outer || !inner || !canvas || !pdf) return;

    const ow = outer.clientWidth;
    if (ow < 8) return;

    const cw = crop.cx2 - crop.cx1;
    const ch = crop.cy2 - crop.cy1;

    const fullDisplayWidth = ow / cw;
    const fullDisplayHeight = fullDisplayWidth / pageAspect;

    canvas.style.width = `${fullDisplayWidth}px`;
    canvas.style.height = `${fullDisplayHeight}px`;
    canvas.style.display = "block";

    inner.style.width = `${fullDisplayWidth}px`;
    inner.style.height = `${fullDisplayHeight}px`;
    inner.style.transform = `translate(${-crop.cx1 * fullDisplayWidth}px, ${-crop.cy1 * fullDisplayHeight}px)`;

    outer.style.height = `${ch * fullDisplayHeight}px`;
  }, [pdf, pageAspect, crop, pageNumber, layoutTick]);

  useEffect(() => {
    const el = outerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setLayoutTick((n) => n + 1));
    ro.observe(el);
    return () => ro.disconnect();
  }, [pdfUrl, pdf]);

  if (error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
        {error}
      </div>
    );
  }

  return (
    <div className={cn("relative w-full", className)}>
      <div
        ref={outerRef}
        className="relative mx-auto w-full max-w-lg overflow-hidden rounded-xl border border-neutral-200 bg-neutral-100 shadow-inner"
      >
        <div
          ref={innerRef}
          className="absolute left-0 top-0 z-0 will-change-transform"
        >
          <canvas ref={canvasRef} aria-hidden />
        </div>

        <div
          className={cn(
            "pointer-events-none absolute z-10 rounded-md ring-4 ring-offset-2 ring-offset-transparent animate-pulse",
            ringClassName,
          )}
          style={{
            left: `${overlay.left}%`,
            top: `${overlay.top}%`,
            width: `${overlay.width}%`,
            height: `${overlay.height}%`,
          }}
        />
      </div>
    </div>
  );
}
