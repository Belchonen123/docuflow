"use client";

import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from "react";

const MAX_DEPTH = 50;

export type UndoCommand = {
  do: () => Promise<void>;
  undo: () => Promise<void>;
  label: string;
};

export type UndoStackContextValue = {
  push: (cmd: UndoCommand) => Promise<void>;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  canUndo: boolean;
  canRedo: boolean;
  clear: () => void;
  peekUndoLabel: string | null;
  peekRedoLabel: string | null;
  mutationBusy: boolean;
  isApplyingHistoryRef: MutableRefObject<boolean>;
};

export const UndoStackContext = createContext<UndoStackContextValue | null>(
  null,
);

export function UndoStackProvider({ children }: { children: ReactNode }) {
  const historyRef = useRef<UndoCommand[]>([]);
  const presentIndexRef = useRef(-1);
  const isApplyingHistoryRef = useRef(false);
  const [mutationBusy, setMutationBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const bump = useCallback(() => setTick((t) => t + 1), []);

  const trimToMax = useCallback(() => {
    let h = historyRef.current;
    let p = presentIndexRef.current;
    while (h.length > MAX_DEPTH) {
      h = h.slice(1);
      p = Math.max(-1, p - 1);
    }
    historyRef.current = h;
    presentIndexRef.current = p;
  }, []);

  const push = useCallback(
    async (cmd: UndoCommand) => {
      if (isApplyingHistoryRef.current) return;

      setMutationBusy(true);
      try {
        const sliced = historyRef.current.slice(
          0,
          presentIndexRef.current + 1,
        );
        historyRef.current = sliced;

        await cmd.do();

        historyRef.current = [...historyRef.current, cmd];
        presentIndexRef.current = historyRef.current.length - 1;
        trimToMax();
        bump();
      } finally {
        setMutationBusy(false);
      }
    },
    [bump, trimToMax],
  );

  const undo = useCallback(async () => {
    if (presentIndexRef.current < 0 || mutationBusy) return;

    setMutationBusy(true);
    isApplyingHistoryRef.current = true;
    try {
      const cmd = historyRef.current[presentIndexRef.current];
      if (!cmd) return;
      await cmd.undo();
      presentIndexRef.current -= 1;
      bump();
    } finally {
      isApplyingHistoryRef.current = false;
      setMutationBusy(false);
    }
  }, [bump, mutationBusy]);

  const redo = useCallback(async () => {
    if (
      presentIndexRef.current >= historyRef.current.length - 1 ||
      mutationBusy
    ) {
      return;
    }

    setMutationBusy(true);
    isApplyingHistoryRef.current = true;
    try {
      presentIndexRef.current += 1;
      const cmd = historyRef.current[presentIndexRef.current];
      if (!cmd) return;
      await cmd.do();
      bump();
    } finally {
      isApplyingHistoryRef.current = false;
      setMutationBusy(false);
    }
  }, [bump, mutationBusy]);

  const clear = useCallback(() => {
    historyRef.current = [];
    presentIndexRef.current = -1;
    bump();
  }, [bump]);

  const value = useMemo((): UndoStackContextValue => {
    const h = historyRef.current;
    const p = presentIndexRef.current;
    const canUndo = p >= 0;
    const canRedo = p < h.length - 1;
    const peekUndoLabel = canUndo ? h[p]?.label ?? null : null;
    const peekRedoLabel =
      canRedo && h[p + 1] ? h[p + 1]?.label ?? null : null;

    return {
      push,
      undo,
      redo,
      clear,
      canUndo,
      canRedo,
      peekUndoLabel,
      peekRedoLabel,
      mutationBusy,
      isApplyingHistoryRef,
    };
  }, [
    push,
    undo,
    redo,
    clear,
    mutationBusy,
    tick,
  ]);

  return createElement(UndoStackContext.Provider, { value }, children);
}

export function useUndoStack(): UndoStackContextValue {
  const ctx = useContext(UndoStackContext);
  if (!ctx) {
    throw new Error("useUndoStack must be used within UndoStackProvider");
  }
  return ctx;
}
