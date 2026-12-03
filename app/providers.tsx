"use client";

import { ToastProvider } from "@/app/components/ToastProvider";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import type { ReactNode } from "react";
import { useMemo } from "react";

function convexUrlOk(raw: string | undefined): raw is string {
  return (
    typeof raw === "string" &&
    raw.length > 0 &&
    raw.includes("://") &&
    /^https?:\/\//i.test(raw)
  );
}

export function ConvexClientProvider({
  children,
  convexUrl: convexUrlProp,
}: {
  children: ReactNode;
  /** From root layout server env — avoids client-only `process.env` edge cases */
  convexUrl?: string;
}) {
  const client = useMemo(() => {
    const url = convexUrlProp ?? process.env.NEXT_PUBLIC_CONVEX_URL;
    if (!convexUrlOk(url)) {
      return null;
    }
    return new ConvexReactClient(url);
    // convexUrlProp comes from SSR and is stable
  }, [convexUrlProp]);

  if (!client) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-neutral-800">
        <h1 className="text-xl font-semibold text-neutral-900">
          Convex URL missing
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-neutral-600">
          Add{" "}
          <code className="rounded bg-neutral-100 px-1.5 py-0.5 text-xs">
            NEXT_PUBLIC_CONVEX_URL=https://…convex.cloud
          </code>{" "}
          to <code className="rounded bg-neutral-100 px-1 py-0.5 text-xs">.env.local</code>
          (copy from the Convex dashboard or from{" "}
          <code className="rounded bg-neutral-100 px-1 py-0.5 text-xs">npx convex dev</code>
          ). Server-only <code className="rounded bg-neutral-100 px-1 py-0.5 text-xs">CONVEX_URL</code>{" "}
          is not enough for the browser — it must use the{" "}
          <span className="font-medium">NEXT_PUBLIC_</span> name.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-neutral-600">
          After changing env vars, run{" "}
          <code className="rounded bg-neutral-100 px-1.5 py-0.5 text-xs">
            npm run build
          </code>{" "}
          again so Next.js embeds them in the production bundle, then restart{" "}
          <code className="rounded bg-neutral-100 px-1 py-0.5 text-xs">
            next start
          </code>
          .
        </p>
      </div>
    );
  }

  return (
    <ConvexProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </ConvexProvider>
  );
}
