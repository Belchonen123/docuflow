"use client";

import { api } from "@/convex/_generated/api";
import { useMutation } from "convex/react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

export default function StopRemindersPage() {
  const params = useParams();
  const token = typeof params.token === "string" ? params.token : "";
  const optOut = useMutation(api.reminders.optOutRemindersByToken);
  const [state, setState] = useState<"loading" | "done" | "error">("loading");

  useEffect(() => {
    if (!token.trim()) {
      setState("error");
      return;
    }
    let cancelled = false;
    void optOut({ token: token.trim() })
      .then(() => {
        if (!cancelled) setState("done");
      })
      .catch(() => {
        if (!cancelled) setState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [token, optOut]);

  return (
    <main className="mx-auto flex min-h-[60vh] max-w-lg flex-col justify-center px-4 py-16 text-center">
      {state === "loading" ? (
        <p className="text-neutral-600 dark:text-zinc-400">Updating your preferences…</p>
      ) : null}
      {state === "done" ? (
        <>
          <h1 className="text-xl font-semibold text-neutral-900 dark:text-zinc-100">
            Reminders stopped
          </h1>
          <p className="mt-4 text-neutral-600 dark:text-zinc-400">
            You won&apos;t receive more reminders for this document. To resume,
            contact the sender.
          </p>
          <Link
            href="/"
            className="mt-8 inline-block text-sm font-medium text-blue-600 hover:underline dark:text-blue-400"
          >
            Home
          </Link>
        </>
      ) : null}
      {state === "error" ? (
        <>
          <h1 className="text-xl font-semibold text-neutral-900 dark:text-zinc-100">
            Could not update preferences
          </h1>
          <p className="mt-4 text-neutral-600 dark:text-zinc-400">
            This link may be invalid or expired. Close this page or contact the sender if you
            still need help.
          </p>
          <Link
            href="/"
            className="mt-8 inline-block text-sm font-medium text-blue-600 hover:underline dark:text-blue-400"
          >
            Home
          </Link>
        </>
      ) : null}
    </main>
  );
}
