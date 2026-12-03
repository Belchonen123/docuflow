"use client";

import { useEffect, useMemo, useRef } from "react";

/** Cmd on Apple platforms, Ctrl elsewhere — uses navigator.platform per spec. */
export function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Mac|iPhone|iPod|iPad/i.test(navigator.platform);
}

export function modKeyDown(e: KeyboardEvent): boolean {
  return isMacPlatform() ? e.metaKey : e.ctrlKey;
}

export function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName?.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  if (el.isContentEditable) return true;
  if (el.closest("[contenteditable=true]")) return true;
  return false;
}

type ParsedShortcut = {
  shift: boolean;
  alt: boolean;
  mod: boolean;
  /** Normalized key token for comparison */
  key: string;
};

const ARROW_KEYS: Record<string, string> = {
  arrowup: "ArrowUp",
  arrowdown: "ArrowDown",
  arrowleft: "ArrowLeft",
  arrowright: "ArrowRight",
};

const NAMED_KEYS: Record<string, string> = {
  delete: "Delete",
  backspace: "Backspace",
  escape: "Escape",
};

function normalizeKeyToken(token: string): string {
  const t = token.trim();
  const lower = t.toLowerCase();
  if (ARROW_KEYS[lower]) return ARROW_KEYS[lower];
  if (NAMED_KEYS[lower]) return NAMED_KEYS[lower];
  if (lower === "?") return "?";
  if (t.length === 1) return lower;
  return t;
}

export function parseShortcut(spec: string): ParsedShortcut {
  const parts = spec.split("+").map((p) => p.trim().toLowerCase());
  let shift = false;
  let alt = false;
  let mod = false;
  const keys: string[] = [];
  for (const p of parts) {
    if (p === "shift") shift = true;
    else if (p === "alt") alt = true;
    else if (p === "mod") mod = true;
    else if (p.length > 0) keys.push(p);
  }
  if (keys.length !== 1) {
    throw new Error(`Invalid shortcut string "${spec}" (expected exactly one key)`);
  }
  const key = normalizeKeyToken(keys[0]);
  return {
    shift: shift || key === "?",
    alt,
    mod,
    key,
  };
}

function eventKeyMatches(e: KeyboardEvent, expectedKey: string): boolean {
  if (expectedKey === "?") return e.key === "?";
  if (expectedKey.startsWith("Arrow"))
    return e.key === expectedKey;
  if (expectedKey.length === 1)
    return e.key.length === 1 && e.key.toLowerCase() === expectedKey;
  return e.key === expectedKey;
}

export function shortcutMatches(
  e: KeyboardEvent,
  p: ParsedShortcut,
): boolean {
  if (p.shift !== e.shiftKey) return false;
  if (p.alt !== e.altKey) return false;

  const mod = modKeyDown(e);
  if (p.mod !== mod) return false;

  if (!p.mod && !isMacPlatform() && e.metaKey) return false;
  if (!p.mod && isMacPlatform() && e.ctrlKey) return false;

  return eventKeyMatches(e, p.key);
}

export type KeyboardShortcutsMap = Record<string, () => void>;

export type UseKeyboardShortcutsOptions = {
  /** When false, no listener is attached */
  enabled?: boolean;
};

/**
 * Global keydown shortcuts. Map keys use `"mod+key"`, `"shift+mod+key"`, `"alt+key"`, `"ArrowUp"`, etc.
 * `"mod"` means ⌘ on Mac and Ctrl on Windows/Linux.
 */
export function useKeyboardShortcuts(
  map: KeyboardShortcutsMap,
  options?: UseKeyboardShortcutsOptions,
): void {
  const enabled = options?.enabled ?? true;
  const mapRef = useRef(map);
  mapRef.current = map;

  const keysSig = [...Object.keys(map)].sort().join("\u0001");
  const sortedSpecs = useMemo(() => {
    const m = mapRef.current;
    const specs = Object.keys(m).map((raw) => ({
      raw,
      parsed: parseShortcut(raw),
    }));
    specs.sort((a, b) => {
      const score = (p: ParsedShortcut) =>
        (p.mod ? 4 : 0) + (p.shift ? 2 : 0) + (p.alt ? 1 : 0);
      const ds = score(b.parsed) - score(a.parsed);
      if (ds !== 0) return ds;
      return b.raw.length - a.raw.length;
    });
    return specs;
  }, [keysSig]);

  useEffect(() => {
    if (!enabled) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableTarget(document.activeElement)) {
        return;
      }

      for (const { raw, parsed } of sortedSpecs) {
        if (!shortcutMatches(e, parsed)) continue;
        const fn = mapRef.current[raw];
        if (!fn) continue;
        e.preventDefault();
        e.stopPropagation();
        fn();
        return;
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [enabled, sortedSpecs]);
}
