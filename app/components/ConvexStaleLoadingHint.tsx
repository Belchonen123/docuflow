"use client";

import { useConvexConnectionState } from "convex/react";
import { useEffect, useState } from "react";

const STALE_MS = 6000;

type Props = { active: boolean };

export function ConvexStaleLoadingHint({ active }: Props) {
  const { hasEverConnected, isWebSocketConnected, connectionRetries } =
    useConvexConnectionState();
  const [stale, setStale] = useState(false);

  useEffect(() => {
    if (!active) {
      setStale(false);
      return;
    }
    const id = window.setTimeout(() => setStale(true), STALE_MS);
    return () => window.clearTimeout(id);
  }, [active]);

  if (!active || !stale) return null;

  const offline = !hasEverConnected || connectionRetries >= 3;
  const dropped = hasEverConnected && !isWebSocketConnected;

  if (!offline && !dropped) return null;

  return (
    <div
      role="alert"
      className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-left text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100"
    >
      <p className="font-medium">Still connecting to Convex…</p>
      <p className="mt-2 text-amber-900/90 dark:text-amber-100/90">
        {offline
          ? "This page cannot reach your Convex backend. Run npx convex dev in the project folder, or confirm NEXT_PUBLIC_CONVEX_URL in .env.local matches your deployment, then restart the dev server."
          : "The live connection dropped. Check your network, then refresh the page."}
      </p>
    </div>
  );
}
