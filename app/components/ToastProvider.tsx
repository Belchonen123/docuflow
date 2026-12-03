"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

export type ToastApi = {
  success: (msg: string) => void;
  error: (msg: string) => void;
  info: (msg: string) => void;
  warning: (msg: string) => void;
};

type ToastKind = "success" | "error" | "info" | "warning";

type ToastItem = { id: string; kind: ToastKind; message: string };

const ToastContext = createContext<ToastApi | null>(null);

const ICONS: Record<ToastKind, string> = {
  success: "✓",
  error: "✕",
  info: "ⓘ",
  warning: "⚠",
};

const SKIN: Record<ToastKind, string> = {
  success:
    "border-emerald-200 bg-emerald-50 text-emerald-950 shadow-emerald-900/10",
  error: "border-red-200 bg-red-50 text-red-950 shadow-red-900/10",
  info: "border-blue-200 bg-blue-50 text-blue-950 shadow-blue-900/10",
  warning: "border-amber-200 bg-amber-50 text-amber-950 shadow-amber-900/10",
};

function ToastCard({
  toast,
  onDismiss,
}: {
  toast: ToastItem;
  onDismiss: () => void;
}) {
  const skin = SKIN[toast.kind];
  const icon = ICONS[toast.kind];

  return (
    <div
      role={toast.kind === "error" ? "alert" : "status"}
      className={`toast-enter pointer-events-auto flex max-w-[min(100vw-2rem,24rem)] items-start gap-2 rounded-lg border px-3 py-2.5 text-sm shadow-lg ${skin}`}
    >
      <span
        className="mt-0.5 shrink-0 font-semibold leading-none"
        aria-hidden
      >
        {icon}
      </span>
      <p className="min-w-0 flex-1 leading-snug">{toast.message}</p>
      <button
        type="button"
        onClick={onDismiss}
        className="-m-1 shrink-0 rounded p-1 text-base leading-none text-neutral-600 opacity-70 hover:bg-black/5 hover:opacity-100"
        aria-label="Dismiss"
      >
        ×
      </button>
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const idRef = useRef(0);
  /** Browser timer ids are numbers; avoids Node DOM vs @types/timer mismatch. */
  const timeoutsRef = useRef<Map<string, number>>(new Map());

  const dismiss = useCallback((id: string) => {
    const t = timeoutsRef.current.get(id);
    if (t !== undefined) {
      clearTimeout(t);
      timeoutsRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((x) => x.id !== id));
  }, []);

  const push = useCallback(
    (kind: ToastKind, message: string) => {
      const id = `toast-${Date.now()}-${++idRef.current}`;
      const durationMs = kind === "error" ? 6000 : 4000;
      const tid = window.setTimeout(() => dismiss(id), durationMs);
      timeoutsRef.current.set(id, tid);
      setToasts((prev) => [...prev, { id, kind, message }]);
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(
    () => ({
      success: (msg) => push("success", msg),
      error: (msg) => push("error", msg),
      info: (msg) => push("info", msg),
      warning: (msg) => push("warning", msg),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        className="pointer-events-none fixed bottom-4 left-1/2 z-[200] flex w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 flex-col gap-2 pb-safe md:bottom-4 md:left-auto md:right-4 md:w-full md:translate-x-0"
        aria-live="polite"
        aria-relevant="additions text"
      >
        {toasts.map((t) => (
          <ToastCard key={t.id} toast={t} onDismiss={() => dismiss(t.id)} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within ToastProvider");
  }
  return ctx;
}
