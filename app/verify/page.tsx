"use client";

import { useToast } from "@/app/components/ToastProvider";
import { UploadDropzone } from "@/app/components/UploadDropzone";
import { computeBufferHash } from "@/app/lib/hash";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import Link from "next/link";
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "convex/react";

function formatWhen(ms: number | undefined | null): string {
  if (ms == null) return "—";
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(ms));
}

function fmtHash(hex: string): string {
  const c = hex.replace(/\s/g, "").toLowerCase();
  const parts: string[] = [];
  for (let i = 0; i < c.length; i += 4) {
    parts.push(c.slice(i, i + 4));
  }
  return parts.join(" ");
}

type VerifySignerRow = {
  name: string;
  email: string;
  signedAt?: number;
  status: string;
};

function VerifyPageInner() {
  const toast = useToast();
  const searchParams = useSearchParams();

  const [documentHash, setDocumentHash] = useState<string | null>(null);
  const [hashBusy, setHashBusy] = useState(false);
  const [manualDocId, setManualDocId] = useState("");
  const [idSubmitted, setIdSubmitted] = useState<string | null>(null);

  useEffect(() => {
    const q = searchParams.get("id")?.trim();
    if (q) setManualDocId(q);
  }, [searchParams]);

  const resultByHash = useQuery(
    api.verify.verifyDocument,
    documentHash === null ? "skip" : { documentHash },
  );

  const idLookup = useQuery(
    api.verify.verifyLookupByDocumentId,
    idSubmitted ? { documentId: idSubmitted as Id<"documents"> } : "skip",
  );

  const onFile = useCallback(async (file: File) => {
    setHashBusy(true);
    setDocumentHash(null);
    try {
      const buf = await file.arrayBuffer();
      const hex = await computeBufferHash(buf);
      setDocumentHash(hex);
    } catch {
      toast.error("Could not read that file. Try another PDF.");
    } finally {
      setHashBusy(false);
    }
  }, [toast]);

  const clear = () => {
    setDocumentHash(null);
    setIdSubmitted(null);
  };

  const submitDocId = () => {
    const t = manualDocId.trim();
    if (!t) {
      toast.error("Enter a document ID.");
      return;
    }
    setIdSubmitted(t);
  };

  const verifiedByHash =
    resultByHash !== undefined &&
    resultByHash !== null &&
    resultByHash.found === true;

  const notVerifiedByHash =
    resultByHash !== undefined &&
    resultByHash !== null &&
    resultByHash.found === false;

  const lookupOk =
    idLookup !== undefined &&
    idLookup !== null &&
    idLookup.found === true;

  const lookupFail =
    idLookup !== undefined &&
    idLookup !== null &&
    idLookup.found === false;

  const hashMatchesExpected = useMemo(() => {
    if (!documentHash || !lookupOk || !idLookup || idLookup.found !== true) {
      return null;
    }
    return (
      documentHash.toLowerCase() === idLookup.signedDocumentHash.toLowerCase()
    );
  }, [documentHash, lookupOk, idLookup]);

  const hashVsRecord =
    documentHash && resultByHash?.found === true
      ? true
      : documentHash && lookupOk && hashMatchesExpected === true
        ? true
        : documentHash && lookupOk && hashMatchesExpected === false
          ? false
          : documentHash && notVerifiedByHash
            ? false
            : null;

  return (
    <div className="mx-auto flex min-h-screen max-w-2xl flex-col px-4 py-12">
      <div className="mb-8">
        <Link
          href="/"
          className="text-sm font-medium text-blue-600 hover:text-blue-700"
        >
          ← Home
        </Link>
      </div>

      <h1 className="text-2xl font-bold tracking-tight text-neutral-900">
        Verify a Signed Document
      </h1>
      <p className="mt-3 text-sm leading-relaxed text-neutral-600">
        Verification uses the SHA-256 fingerprint of the{" "}
        <strong>issued signed PDF</strong> (without certificate pages). If you
        downloaded the combined file that includes the certificate, upload the{" "}
        <strong>signed-only</strong> export for a hash match.
      </p>

      <section className="mt-10 rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-neutral-900">
          Look up by document ID
        </h2>
        <p className="mt-1 text-xs text-neutral-500">
          Paste the ID from your certificate or invitation link. Links like{" "}
          <code className="rounded bg-neutral-100 px-1">/verify?id=…</code>{" "}
          fill this automatically.
        </p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={manualDocId}
            onChange={(e) => setManualDocId(e.target.value)}
            placeholder="Document ID"
            className="min-w-0 flex-1 rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 outline-none ring-blue-500 focus:ring-2"
          />
          <button
            type="button"
            onClick={submitDocId}
            className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-800"
          >
            Look up
          </button>
        </div>

        {lookupOk && idLookup?.found === true ? (
          <div className="mt-4 rounded-lg border border-emerald-100 bg-emerald-50/80 px-4 py-3 text-sm text-emerald-950">
            <p className="font-semibold">{idLookup.title}</p>
            <p className="mt-1 text-xs text-emerald-900">
              Completed{" "}
              {idLookup.completedAt != null
                ? formatWhen(idLookup.completedAt)
                : "—"}
            </p>
            <p className="mt-2 font-mono text-[11px] text-emerald-950">
              Expected signed-file SHA-256:
              <br />
              {fmtHash(idLookup.signedDocumentHash)}
            </p>
            <ul className="mt-3 divide-y divide-emerald-100 border border-emerald-100 rounded-lg bg-white">
              {idLookup.signers.map((s: VerifySignerRow, i: number) => (
                <li key={`${s.email}-${i}`} className="px-3 py-2 text-xs">
                  <span className="font-medium text-neutral-900">{s.name}</span>
                  {s.signedAt ? (
                    <span className="ml-2 text-neutral-600">
                      · Signed {formatWhen(s.signedAt)}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
            {documentHash ? (
              <p className="mt-3 text-sm font-semibold">
                {hashMatchesExpected === true
                  ? "✓ Uploaded file matches this signed fingerprint."
                  : hashMatchesExpected === false
                    ? "✗ Uploaded file does not match the signed fingerprint on record."
                    : null}
              </p>
            ) : (
              <p className="mt-3 text-xs text-emerald-900">
                Upload the signed PDF below to compare fingerprints.
              </p>
            )}
          </div>
        ) : null}

        {lookupFail ? (
          <p className="mt-3 text-sm text-amber-800">
            No completed document found for that ID.
          </p>
        ) : null}
      </section>

      <div className="mt-10">
        <h2 className="text-sm font-semibold text-neutral-900">
          Upload a PDF
        </h2>
        <UploadDropzone onFile={(f) => void onFile(f)} />
        {(hashBusy || (documentHash !== null && resultByHash === undefined)) && (
          <p className="mt-4 text-center text-sm text-neutral-500">
            {hashBusy ? "Computing fingerprint…" : "Checking…"}
          </p>
        )}
      </div>

      {verifiedByHash && resultByHash?.found === true ? (
        <section className="mt-10 overflow-hidden rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white shadow-md">
          <div className="border-b border-emerald-100 bg-emerald-600/5 px-6 py-5">
            <div className="flex flex-wrap items-center gap-3">
              <span
                className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-600 text-2xl text-white shadow-inner"
                aria-hidden
              >
                ✓
              </span>
              <div>
                <p className="text-lg font-semibold text-emerald-950">
                  Verified — this document matches the signed copy on record
                </p>
                <p className="text-sm text-emerald-800">
                  This file&apos;s SHA-256 matches our stored signed PDF hash.
                </p>
              </div>
            </div>
          </div>
          <div className="space-y-6 px-6 py-6">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">
                Document title
              </p>
              <p className="mt-1 text-lg font-semibold text-neutral-900">
                {resultByHash.title}
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">
                  Status
                </p>
                <p className="mt-1 capitalize text-neutral-800">
                  {resultByHash.status.replace("_", " ")}
                </p>
              </div>
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">
                  Completed
                </p>
                <p className="mt-1 text-neutral-800">
                  {resultByHash.completedAt != null ? (
                    <time
                      dateTime={new Date(resultByHash.completedAt).toISOString()}
                    >
                      {formatWhen(resultByHash.completedAt)}
                    </time>
                  ) : (
                    "—"
                  )}
                </p>
              </div>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">
                Signers
              </p>
              <ul className="mt-3 divide-y divide-neutral-100 rounded-xl border border-neutral-100 bg-white">
                {resultByHash.signers.map((s: VerifySignerRow, i: number) => (
                  <li
                    key={`${s.email}-${i}`}
                    className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <p className="font-medium text-neutral-900">{s.name}</p>
                      <p className="text-sm text-neutral-600">{s.email}</p>
                    </div>
                    <div className="text-right text-sm">
                      <span
                        className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium capitalize ${
                          s.status === "signed"
                            ? "bg-emerald-100 text-emerald-900"
                            : "bg-neutral-100 text-neutral-700"
                        }`}
                      >
                        {s.status}
                      </span>
                      {s.signedAt ? (
                        <p className="mt-1 text-neutral-500">
                          Signed{" "}
                          <time
                            dateTime={new Date(s.signedAt).toISOString()}
                          >
                            {formatWhen(s.signedAt)}
                          </time>
                        </p>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      ) : null}

      {documentHash && hashVsRecord === false ? (
        <section className="mt-10 rounded-2xl border border-red-200 bg-red-50/90 px-6 py-6 shadow-sm">
          <div className="flex flex-wrap items-center gap-3">
            <span
              className="flex h-12 w-12 items-center justify-center rounded-full bg-red-600 text-2xl text-white"
              aria-hidden
            >
              ✕
            </span>
            <div>
              <h2 className="text-lg font-semibold text-red-950">
                This file does not match the signed copy on record
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-red-900">
                The SHA-256 we computed from your upload does not match the
                issued signed PDF. You may have uploaded an edited file, the
                combined certificate bundle, or a different document.
              </p>
            </div>
          </div>
        </section>
      ) : null}

      <p className="mt-10 text-xs leading-relaxed text-neutral-500">
        Verification confirms this file matches the signed PDF hash we store.
        It does not independently prove legal identity beyond what was captured
        at signing.
      </p>

      {(documentHash !== null ||
        verifiedByHash ||
        hashVsRecord === false ||
        lookupOk) && (
        <button
          type="button"
          onClick={clear}
          className="mt-6 self-start text-sm font-medium text-blue-600 hover:text-blue-700"
        >
          Clear and start over
        </button>
      )}
    </div>
  );
}

export default function VerifyPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-2xl px-4 py-16 text-center text-neutral-500">
          Loading…
        </div>
      }
    >
      <VerifyPageInner />
    </Suspense>
  );
}
