"use client";

import { useToast } from "@/app/components/ToastProvider";
import { cn } from "@/app/lib/cn";
import {
  initialsFromFullName,
  type Point,
  rasterizeTypedSignature,
  rasterizeUploadedSignature,
  smoothStrokeAverage,
} from "@/app/lib/signatureRaster";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import { Caveat, Dancing_Script, Great_Vibes } from "next/font/google";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

const caveatFont = Caveat({ subsets: ["latin"], weight: ["400", "700"] });
const dancingFont = Dancing_Script({
  subsets: ["latin"],
  weight: ["400", "700"],
});
const greatVibesFont = Great_Vibes({
  subsets: ["latin"],
  weight: ["400"],
});

type FontKey = "caveat" | "dancing" | "great";
type PenType = "ballpoint" | "fountain" | "marker";
type DrawStroke = {
  points: Point[];
  penType: PenType;
  thickness: number;
};

const FONT_OPTS: {
  key: FontKey;
  label: string;
  cssFamily: () => string;
  className: string;
}[] = [
  {
    key: "caveat",
    label: "Caveat",
    cssFamily: () => caveatFont.style.fontFamily,
    className: caveatFont.className,
  },
  {
    key: "dancing",
    label: "Dancing Script",
    cssFamily: () => dancingFont.style.fontFamily,
    className: dancingFont.className,
  },
  {
    key: "great",
    label: "Great Vibes",
    cssFamily: () => greatVibesFont.style.fontFamily,
    className: greatVibesFont.className,
  },
];

const PEN_OPTS: {
  key: PenType;
  label: string;
  description: string;
  stroke: string;
  alpha: number;
  lineBoost: number;
}[] = [
  {
    key: "ballpoint",
    label: "Ballpoint",
    description: "Clean, thin, and crisp",
    stroke: "#111827",
    alpha: 0.95,
    lineBoost: 0,
  },
  {
    key: "fountain",
    label: "Fountain",
    description: "Smooth, slightly softer ink",
    stroke: "#0f172a",
    alpha: 0.9,
    lineBoost: 0.75,
  },
  {
    key: "marker",
    label: "Marker",
    description: "Bolder and more visible",
    stroke: "#111111",
    alpha: 1,
    lineBoost: 1.75,
  },
];

function drawStroke(
  ctx: CanvasRenderingContext2D,
  pts: Point[],
  pen: (typeof PEN_OPTS)[number],
  thickness: number,
): void {
  if (pts.length < 2) return;
  ctx.strokeStyle = pen.stroke;
  ctx.globalAlpha = pen.alpha;
  ctx.lineWidth = thickness + pen.lineBoost;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(pts[0]!.x, pts[0]!.y);
  if (pts.length === 2) {
    ctx.lineTo(pts[1]!.x, pts[1]!.y);
    ctx.stroke();
    return;
  }
  for (let i = 1; i < pts.length - 2; i++) {
    const xc = (pts[i]!.x + pts[i + 1]!.x) / 2;
    const yc = (pts[i]!.y + pts[i + 1]!.y) / 2;
    ctx.quadraticCurveTo(pts[i]!.x, pts[i]!.y, xc, yc);
  }
  ctx.quadraticCurveTo(
    pts[pts.length - 2]!.x,
    pts[pts.length - 2]!.y,
    pts[pts.length - 1]!.x,
    pts[pts.length - 1]!.y,
  );
  ctx.stroke();
}

export type SignatureInputResult = {
  dataUrl: string;
  confirmedName: string;
  mode: "draw" | "type" | "upload";
  fontFamily?: string;
  fromSavedLibrary?: boolean;
};

export type SignatureInputProps = {
  open: boolean;
  onClose: () => void;
  onComplete: (result: SignatureInputResult) => void;
  title?: string;
  signingUx?: "default" | "mobile";
  typedPlaceholder?: string;
  fieldMode?: "signature" | "initial";
  recipientEmail: string;
  signingToken: string;
};

export function SignatureInput({
  open,
  onClose,
  onComplete,
  title = "Draw your signature",
  signingUx = "default",
  typedPlaceholder = "Your full legal name",
  fieldMode = "signature",
  recipientEmail: _recipientEmail,
  signingToken,
}: SignatureInputProps) {
  const toast = useToast();
  const mobile = signingUx === "mobile";

  const fieldBucket = fieldMode === "initial" ? "initial" : "signature";

  const savedList = useQuery(
    api.savedSignatures.listSavedSignaturesForSigner,
    open
      ? { token: signingToken, fieldType: fieldBucket, limit: 6 }
      : "skip",
  );

  const acknowledgeConsent = useMutation(
    api.documents.acknowledgeSignatureConsent,
  );
  const touchSaved = useMutation(api.savedSignatures.touchSavedSignature);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokesRef = useRef<DrawStroke[]>([]);
  const currentRef = useRef<Point[]>([]);
  const currentStrokeMetaRef = useRef<{ penType: PenType; thickness: number } | null>(null);
  const drawingRef = useRef(false);
  const boardRef = useRef<HTMLDivElement>(null);

  const [tab, setTab] = useState<"draw" | "type" | "upload">("type");
  const [thickness, setThickness] = useState(3);
  const [penType, setPenType] = useState<PenType>("fountain");
  const [typedText, setTypedText] = useState("");
  const [fontKey, setFontKey] = useState<FontKey>("caveat");
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadDataUrl, setUploadDataUrl] = useState<string | null>(null);

  const [consent, setConsent] = useState(true);
  const [confirmedName, setConfirmedName] = useState("");

  const [pickedSavedId, setPickedSavedId] =
    useState<Id<"savedSignatures"> | null>(null);
  const [pickedSavedUrl, setPickedSavedUrl] = useState<string | null>(null);

  const [portraitNarrow, setPortraitNarrow] = useState(false);
  const [applyBusy, setApplyBusy] = useState(false);
  /** Canvas strokes don’t trigger re-renders — track ink for Apply enabled state. */
  const [hasDrawInk, setHasDrawInk] = useState(false);

  const fontMeta = useMemo(
    () => FONT_OPTS.find((f) => f.key === fontKey) ?? FONT_OPTS[0]!,
    [fontKey],
  );

  const displayTypedLine = useMemo(() => {
    const raw = typedText.trim();
    if (!raw) return "";
    return fieldMode === "initial" ? initialsFromFullName(raw) : raw;
  }, [typedText, fieldMode]);

  useEffect(() => {
    if (!open) return;
    if (tab === "type") {
      setConfirmedName(typedText.trim());
    }
  }, [typedText, tab, open]);

  useEffect(() => {
    if (!open || !mobile) return;
    const sync = () => {
      const narrow =
        typeof window !== "undefined" &&
        window.innerHeight > window.innerWidth &&
        (boardRef.current?.clientWidth ?? 400) < 300;
      setPortraitNarrow(narrow);
    };
    sync();
    window.addEventListener("resize", sync);
    const el = boardRef.current;
    const ro = el ? new ResizeObserver(sync) : null;
    if (el) ro?.observe(el);
    return () => {
      window.removeEventListener("resize", sync);
      ro?.disconnect();
    };
  }, [open, mobile, tab]);

  useEffect(() => {
    if (!open) {
      strokesRef.current = [];
      currentRef.current = [];
      currentStrokeMetaRef.current = null;
      drawingRef.current = false;
      setTab("type");
      setThickness(3);
      setPenType("fountain");
      setTypedText("");
      setFontKey("caveat");
      setUploadDataUrl(null);
      setConsent(true);
      setConfirmedName("");
      setPickedSavedId(null);
      setPickedSavedUrl(null);
      setApplyBusy(false);
      setHasDrawInk(false);
    }
  }, [open]);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    for (const stroke of strokesRef.current) {
      const pen = PEN_OPTS.find((opt) => opt.key === stroke.penType) ?? PEN_OPTS[1]!;
      drawStroke(ctx, stroke.points, pen, stroke.thickness);
    }
    const activePen =
      currentStrokeMetaRef.current ??
      ({ penType, thickness } as { penType: PenType; thickness: number });
    const activeOpt =
      PEN_OPTS.find((opt) => opt.key === activePen.penType) ?? PEN_OPTS[1]!;
    drawStroke(ctx, currentRef.current, activeOpt, activePen.thickness);
    ctx.globalAlpha = 1;
  }, [penType, thickness]);

  useEffect(() => {
    if (!open || tab !== "draw") return;

    const resize = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      redraw();
    };

    resize();
    const ro = new ResizeObserver(resize);
    const parent = canvasRef.current?.parentElement;
    if (parent) ro.observe(parent);
    window.addEventListener("resize", resize);

    return () => {
      ro.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, [open, redraw, tab]);

  useEffect(() => {
    if (!open || tab !== "draw") return;
    redraw();
  }, [open, penType, redraw, tab, thickness]);

  const pushPoint = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      currentRef.current.push({
        x: clientX - rect.left,
        y: clientY - rect.top,
      });
      redraw();
    },
    [redraw],
  );

  const endStroke = useCallback(() => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    if (currentRef.current.length > 0) {
      const smoothed =
        currentRef.current.length >= 3
          ? smoothStrokeAverage(currentRef.current, 2)
          : [...currentRef.current];
      const meta =
        currentStrokeMetaRef.current ?? { penType, thickness };
      strokesRef.current.push({
        points: smoothed,
        penType: meta.penType,
        thickness: meta.thickness,
      });
      currentRef.current = [];
      currentStrokeMetaRef.current = null;
      setHasDrawInk(true);
      redraw();
    }
  }, [penType, redraw, thickness]);

  const onPointerDown = (e: React.PointerEvent) => {
    if (!open || tab !== "draw") return;
    e.preventDefault();
    drawingRef.current = true;
    currentRef.current = [];
    currentStrokeMetaRef.current = { penType, thickness };
    canvasRef.current?.setPointerCapture(e.pointerId);
    pushPoint(e.clientX, e.clientY);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drawingRef.current || tab !== "draw") return;
    e.preventDefault();
    pushPoint(e.clientX, e.clientY);
  };

  const clearDrawing = () => {
    strokesRef.current = [];
    currentRef.current = [];
    currentStrokeMetaRef.current = null;
    setHasDrawInk(false);
    redraw();
  };

  const savedThumbRows = useMemo(
    () => (savedList ?? []).slice(0, 3),
    [savedList],
  );

  const applySignature = async () => {
    if (!consent || !confirmedName.trim()) {
      toast.error("Confirm consent and type your full legal name.");
      return;
    }
    setApplyBusy(true);
    try {
      await acknowledgeConsent({ token: signingToken });

      let dataUrl = "";
      let mode: SignatureInputResult["mode"] = "draw";
      let fontFamily: string | undefined;
      let fromSavedLibrary = false;

      if (pickedSavedId && pickedSavedUrl) {
        await touchSaved({ token: signingToken, id: pickedSavedId });
        dataUrl = pickedSavedUrl;
        mode =
          (savedList ?? []).find((s) => s._id === pickedSavedId)?.mode ?? "draw";
        fontFamily = (savedList ?? []).find((s) => s._id === pickedSavedId)
          ?.fontFamily;
        fromSavedLibrary = true;
      } else if (tab === "draw") {
        endStroke();
        if (strokesRef.current.length === 0) {
          toast.error("Draw something first.");
          setApplyBusy(false);
          return;
        }
        redraw();
        const canvas = canvasRef.current;
        if (!canvas) return;
        dataUrl = canvas.toDataURL("image/png");
        mode = "draw";
      } else if (tab === "type") {
        const line = displayTypedLine.trim();
        if (line.length < 1) {
          toast.error("Enter your name for the typed signature.");
          setApplyBusy(false);
          return;
        }
        await document.fonts.ready;
        await document.fonts.load(`700 52px ${fontMeta.cssFamily()}`);
        dataUrl = await rasterizeTypedSignature({
          text: line,
          fontFamilyCss: fontMeta.cssFamily(),
        });
        mode = "type";
        fontFamily = fontMeta.label;
      } else {
        if (!uploadDataUrl) {
          toast.error("Choose an image file.");
          setApplyBusy(false);
          return;
        }
        dataUrl = uploadDataUrl;
        mode = "upload";
      }

      if (!dataUrl.startsWith("data:image/png")) {
        toast.error("Could not build signature image.");
        setApplyBusy(false);
        return;
      }

      onComplete({
        dataUrl,
        confirmedName: confirmedName.trim(),
        mode,
        fontFamily,
        fromSavedLibrary,
      });
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save consent.");
    } finally {
      setApplyBusy(false);
    }
  };

  const pickSaved = (row: {
    _id: Id<"savedSignatures">;
    dataUrl: string;
  }) => {
    setPickedSavedId(row._id);
    setPickedSavedUrl(row.dataUrl);
    setTab("draw");
  };

  const clearSavedPick = () => {
    setPickedSavedId(null);
    setPickedSavedUrl(null);
  };

  const onUploadPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadBusy(true);
    setUploadDataUrl(null);
    try {
      const url = await rasterizeUploadedSignature(file);
      setUploadDataUrl(url);
      setTab("upload");
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      if (code === "file_too_large") toast.error("Image must be 5MB or smaller.");
      else if (code === "dimensions_too_large")
        toast.error("Image dimensions must be at most 4000×4000.");
      else toast.error("Could not load that image.");
    } finally {
      setUploadBusy(false);
    }
  };

  if (!open) return null;

  const shellClass = mobile
    ? "fixed inset-0 z-[70] flex flex-col bg-white pb-[max(0.5rem,env(safe-area-inset-bottom))]"
    : "fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4";

  const canvasMinClass =
    fieldMode === "initial"
      ? mobile
        ? "min-h-[min(28vh,200px)] flex-1"
        : "h-[140px]"
      : mobile
        ? "min-h-[min(40vh,280px)] flex-1"
        : "h-[220px]";

  const blockSavedView = Boolean(pickedSavedId && pickedSavedUrl);

  return (
    <div
      className={shellClass}
      onClick={mobile ? undefined : onClose}
      role="presentation"
    >
      <div
        className={
          mobile
            ? "flex min-h-0 flex-1 flex-col"
            : "w-full max-w-lg rounded-xl border border-neutral-200 bg-white p-4 shadow-xl"
        }
        onClick={(ev) => ev.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sig-input-title"
      >
        {mobile ? (
          <div className="flex shrink-0 items-center justify-between border-b border-neutral-200 px-2 py-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
            <h2
              id="sig-input-title"
              className="flex-1 truncate px-2 text-center text-lg font-semibold text-neutral-900"
            >
              {title}
            </h2>
            <button
              type="button"
              className="min-h-[44px] min-w-[44px] rounded-full text-2xl leading-none text-neutral-600 hover:bg-neutral-100"
              aria-label="Close"
              onClick={onClose}
            >
              ✕
            </button>
          </div>
        ) : (
          <h2
            id="sig-input-title"
            className="text-lg font-semibold text-neutral-900"
          >
            {title}
          </h2>
        )}

        {!mobile ? (
          <p className="mt-1 text-sm text-neutral-600">
            Draw, type, or upload — output is a PNG for your signed PDF.
          </p>
        ) : null}

        {mobile && portraitNarrow ? (
          <p className="shrink-0 bg-amber-50 px-4 py-2 text-center text-xs text-amber-950">
            Rotate to landscape for more room — or type/upload instead.
          </p>
        ) : null}

        <div
          className={cn(
            "flex min-h-0 flex-1 flex-col",
            mobile ? "px-3 pb-2 pt-2" : "mt-3 max-h-[min(85vh,720px)]",
          )}
        >
          <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-3 text-sm dark:border-zinc-700 dark:bg-zinc-900">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 rounded border-neutral-300 text-blue-600"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            <span className="leading-6 text-neutral-700 dark:text-zinc-300">
              I agree that my electronic signature is the legal equivalent of my
              handwritten signature on this document.
            </span>
          </label>

          {!blockSavedView && savedThumbRows.length > 0 ? (
            <div className="mt-3 space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                Saved {fieldMode === "initial" ? "initials" : "signatures"}
              </p>
              <div className="flex flex-wrap gap-2">
                {savedThumbRows.map((s) => (
                  <div
                    key={s._id}
                    className="flex flex-col items-center gap-1 rounded-lg border border-neutral-200 p-2 dark:border-zinc-700"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={s.dataUrl}
                      alt=""
                      className="h-12 max-w-[120px] object-contain"
                    />
                    <button
                      type="button"
                      className="text-[11px] font-semibold text-blue-700 hover:underline"
                      onClick={() => pickSaved(s)}
                    >
                      Use this
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {blockSavedView ? (
            <div className="mt-4 flex flex-col items-center gap-3 rounded-xl border border-neutral-200 bg-white p-4 dark:border-zinc-800">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={pickedSavedUrl ?? ""}
                alt="Selected signature"
                className="max-h-40 max-w-full object-contain"
              />
              <button
                type="button"
                className="text-sm font-medium text-blue-700 hover:underline"
                onClick={clearSavedPick}
              >
                Choose another method
              </button>
            </div>
          ) : (
            <>
              <div className="mt-1 flex rounded-lg bg-neutral-100 p-1 dark:bg-zinc-800">
                {(["type", "draw", "upload"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    className={cn(
                      "min-h-[40px] flex-1 rounded-md text-xs font-semibold capitalize",
                      tab === t
                        ? "bg-white text-neutral-900 shadow-sm dark:bg-zinc-950 dark:text-zinc-100"
                        : "text-neutral-600 dark:text-zinc-400",
                    )}
                    onClick={() => setTab(t)}
                  >
                    {t}
                  </button>
                ))}
              </div>

              <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
                {tab === "draw" ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-3 text-xs text-neutral-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
                      <span className="font-semibold uppercase tracking-wide text-neutral-500">
                        Pen
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {PEN_OPTS.map((pen) => (
                          <button
                            key={pen.key}
                            type="button"
                            className={cn(
                              "rounded-full border px-3 py-1.5 text-left",
                              penType === pen.key
                                ? "border-blue-600 bg-blue-50 text-blue-900"
                                : "border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-900",
                            )}
                            onClick={() => setPenType(pen.key)}
                          >
                            <span className="block text-[11px] font-semibold">
                              {pen.label}
                            </span>
                            <span className="block text-[10px] text-neutral-500 dark:text-zinc-400">
                              {pen.description}
                            </span>
                          </button>
                        ))}
                      </div>
                      <div className="ml-0 flex min-w-[180px] flex-1 items-center gap-3 sm:ml-auto">
                        <label htmlFor="stroke-w" className="font-semibold uppercase tracking-wide text-neutral-500">
                          Thickness
                        </label>
                        <input
                          id="stroke-w"
                          type="range"
                          min={1}
                          max={8}
                          step={1}
                          value={thickness}
                          onChange={(e) =>
                            setThickness(Number(e.target.value) || 3)
                          }
                          className="flex-1"
                        />
                        <span className="tabular-nums text-neutral-700 dark:text-zinc-200">
                          {thickness}px
                        </span>
                      </div>
                    </div>
                    <div
                      ref={boardRef}
                      className={cn(
                        "overflow-hidden rounded-xl border border-neutral-200 bg-white",
                        canvasMinClass,
                      )}
                    >
                      <canvas
                        ref={canvasRef}
                        className={cn(
                          "block w-full cursor-crosshair touch-none",
                          canvasMinClass,
                        )}
                        onPointerDown={onPointerDown}
                        onPointerMove={onPointerMove}
                        onPointerUp={endStroke}
                        onPointerLeave={endStroke}
                        onPointerCancel={endStroke}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={clearDrawing}
                      className="text-sm font-medium text-neutral-700 hover:underline"
                    >
                      Clear
                    </button>
                  </div>
                ) : null}

                {tab === "type" ? (
                  <div className="space-y-3 rounded-xl border border-neutral-200 bg-white p-4 dark:border-zinc-700 dark:bg-zinc-950">
                    <span className="text-xs font-medium uppercase tracking-wide text-neutral-500">
                      {fieldMode === "initial"
                        ? "Type your full name (initials will render)"
                        : "Type your full name"}
                    </span>
                    <input
                      type="text"
                      value={typedText}
                      onChange={(e) => setTypedText(e.target.value)}
                      placeholder={typedPlaceholder}
                      className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-lg text-neutral-900 outline-none ring-blue-500 focus:ring-2 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                      autoComplete="name"
                    />
                    <div className="flex flex-wrap gap-2">
                      {FONT_OPTS.map((f) => (
                        <button
                          key={f.key}
                          type="button"
                          onClick={() => setFontKey(f.key)}
                          className={cn(
                            "rounded-full border px-3 py-1 text-xs font-semibold",
                            fontKey === f.key
                              ? "border-blue-600 bg-blue-50 text-blue-900"
                              : "border-neutral-200 bg-white text-neutral-700",
                          )}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                    <div className="rounded-lg border border-dashed border-neutral-200 bg-neutral-50 px-3 py-6 text-center dark:border-zinc-700 dark:bg-zinc-900">
                      <span
                        className={cn(
                          "text-3xl text-neutral-900 dark:text-zinc-100",
                          fontMeta.className,
                        )}
                      >
                        {displayTypedLine || "Preview"}
                      </span>
                    </div>
                  </div>
                ) : null}

                {tab === "upload" ? (
                  <div className="space-y-3 rounded-xl border border-neutral-200 bg-white p-4 dark:border-zinc-700">
                    <label className="block">
                      <span className="mb-2 block text-xs font-medium uppercase text-neutral-500">
                        PNG or JPG (max 5MB)
                      </span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/jpg"
                        className="text-sm"
                        disabled={uploadBusy}
                        onChange={(ev) => void onUploadPick(ev)}
                      />
                    </label>
                    {uploadBusy ? (
                      <p className="text-xs text-neutral-500">Processing…</p>
                    ) : null}
                    {uploadDataUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={uploadDataUrl}
                        alt="Upload preview"
                        className="mx-auto max-h-36 object-contain"
                      />
                    ) : null}
                  </div>
                ) : null}
              </div>
            </>
          )}

          <label className="mt-4 block text-sm font-medium text-neutral-800 dark:text-zinc-200">
            Type your full legal name to confirm
            <input
              type="text"
              value={confirmedName}
              onChange={(e) => setConfirmedName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none ring-blue-500 focus:ring-2 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
              placeholder="Full legal name"
              autoComplete="name"
            />
          </label>

          <p className="mt-3 rounded-lg bg-neutral-50 px-3 py-2 text-xs leading-relaxed text-neutral-600 dark:bg-zinc-900 dark:text-zinc-400">
            By applying this, you agree it is the legal equivalent of your
            handwritten signature on this document.
          </p>

          <div
            className={cn(
              "mt-4 flex shrink-0 gap-2 border-t border-neutral-100 pt-3 dark:border-zinc-800",
              mobile ? "pb-[max(0.25rem,env(keyboard-inset-height,0px))]" : "",
            )}
          >
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] flex-1 rounded-lg border border-neutral-300 py-2 text-sm font-medium text-neutral-800 hover:bg-neutral-50 dark:border-zinc-600 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={
                !consent ||
                !confirmedName.trim() ||
                applyBusy ||
                (!blockSavedView &&
                  tab === "draw" &&
                  !hasDrawInk) ||
                (!blockSavedView &&
                  tab === "type" &&
                  !displayTypedLine.trim()) ||
                (!blockSavedView && tab === "upload" && !uploadDataUrl)
              }
              onClick={() => void applySignature()}
              className="min-h-[44px] flex-[1.2] rounded-lg bg-blue-600 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {applyBusy ? "Applying…" : "Apply signature"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
