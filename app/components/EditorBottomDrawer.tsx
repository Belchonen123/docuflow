"use client";

import { cn } from "@/app/lib/cn";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

export type EditorDrawerSnap = "peek" | "half" | "full";

type TabId = "recipients" | "ai";

type Props = {
  recipientsPanel: ReactNode;
  aiPanel: ReactNode;
  className?: string;
};

function snapHeightPx(snap: EditorDrawerSnap, vh: number): number {
  switch (snap) {
    case "peek":
      return 60;
    case "half":
      return Math.max(120, Math.round(vh * 0.5));
    case "full":
      return Math.max(200, Math.round(vh * 0.9));
    default:
      return 60;
  }
}

function nextSnap(s: EditorDrawerSnap): EditorDrawerSnap {
  if (s === "peek") return "half";
  if (s === "half") return "full";
  return "peek";
}

export function EditorBottomDrawer({
  recipientsPanel,
  aiPanel,
  className,
}: Props) {
  const [snap, setSnap] = useState<EditorDrawerSnap>("peek");
  const [tab, setTab] = useState<TabId>("recipients");
  const [vh, setVh] = useState(
    typeof window !== "undefined" ? window.innerHeight : 600,
  );

  useEffect(() => {
    const onResize = () => setVh(window.innerHeight);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const heightPx = useMemo(() => snapHeightPx(snap, vh), [snap, vh]);

  const cycleSnap = useCallback(() => {
    setSnap((s) => nextSnap(s));
  }, []);

  const dragRef = useRef<{
    pointerId: number;
    startY: number;
    startHeight: number;
  } | null>(null);

  const snapToNearest = useCallback(
    (px: number) => {
      const peek = 60;
      const half = snapHeightPx("half", vh);
      const full = snapHeightPx("full", vh);
      const pairs: [EditorDrawerSnap, number][] = [
        ["peek", peek],
        ["half", half],
        ["full", full],
      ];
      let best = pairs[0]!;
      let bestDist = Math.abs(px - best[1]);
      for (const p of pairs) {
        const dist = Math.abs(px - p[1]);
        if (dist < bestDist) {
          best = p;
          bestDist = dist;
        }
      }
      setSnap(best[0]);
    },
    [vh],
  );

  const onHandlePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      startHeight: heightPx,
    };
  };

  const onHandlePointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d || e.pointerId !== d.pointerId) return;
    const dy = d.startY - e.clientY;
    let next = d.startHeight + dy;
    next = Math.max(60, Math.min(Math.round(vh * 0.92), next));
    const shell = e.currentTarget.closest("[data-editor-drawer]");
    if (shell instanceof HTMLElement) {
      shell.style.height = `${next}px`;
    }
  };

  const onHandlePointerUp = (e: React.PointerEvent) => {
    dragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const shell = e.currentTarget.closest("[data-editor-drawer]");
    if (shell instanceof HTMLElement) {
      const h = shell.offsetHeight;
      shell.style.height = "";
      snapToNearest(h);
    }
  };

  const peekLabel =
    tab === "recipients" ? "Recipients" : "AI Suggest";

  return (
    <div
      data-editor-drawer
      className={cn(
        "fixed inset-x-0 bottom-0 z-40 flex flex-col border-t border-neutral-200 bg-white pb-safe shadow-[0_-8px_30px_rgba(0,0,0,0.08)] lg:hidden",
        className,
      )}
      style={{ height: heightPx }}
    >
      <button
        type="button"
        className="flex min-h-[48px] shrink-0 cursor-grab touch-manipulation items-center justify-center gap-2 border-b border-neutral-100 bg-neutral-50 px-3 py-2 active:cursor-grabbing"
        aria-label="Resize or expand panels"
        onClick={() => cycleSnap()}
        onPointerDown={onHandlePointerDown}
        onPointerMove={onHandlePointerMove}
        onPointerUp={onHandlePointerUp}
        onPointerCancel={onHandlePointerUp}
      >
        <span className="h-1 w-10 shrink-0 rounded-full bg-neutral-300" aria-hidden />
        <span className="text-xs font-semibold text-neutral-700">{peekLabel}</span>
        <span className="sr-only">Tap to cycle peek, half, and full height</span>
      </button>

      <div
        className={cn(
          "flex shrink-0 border-b border-neutral-100",
          snap === "peek" && "hidden",
        )}
        role="tablist"
        aria-label="Editor panels"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "recipients"}
          className={cn(
            "min-h-[48px] flex-1 px-3 py-2.5 text-sm font-semibold touch-manipulation",
            tab === "recipients"
              ? "border-b-2 border-brand-600 text-brand-800"
              : "text-neutral-600",
          )}
          onClick={() => {
            setTab("recipients");
            if (snap === "peek") setSnap("half");
          }}
        >
          Recipients
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "ai"}
          className={cn(
            "min-h-[48px] flex-1 px-3 py-2.5 text-sm font-semibold touch-manipulation",
            tab === "ai"
              ? "border-b-2 border-brand-600 text-brand-800"
              : "text-neutral-600",
          )}
          onClick={() => {
            setTab("ai");
            if (snap === "peek") setSnap("half");
          }}
        >
          AI Suggest
        </button>
      </div>

      <div
        className={cn(
          "min-h-0 flex-1 overflow-hidden",
          snap === "peek" && "hidden",
        )}
      >
        <div
          className={cn(
            "h-full overflow-y-auto",
            tab !== "recipients" && "hidden",
          )}
          role="tabpanel"
        >
          {recipientsPanel}
        </div>
        <div
          className={cn("h-full overflow-y-auto", tab !== "ai" && "hidden")}
          role="tabpanel"
        >
          {aiPanel}
        </div>
      </div>
    </div>
  );
}
