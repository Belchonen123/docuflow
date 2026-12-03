/** Matches `/sign/*` shell bypass via AppShell pathname rules (not a route export). */

type Props = {
  params: { token: string };
  searchParams?: { documentId?: string };
};

export default function SignCompletePage({ params, searchParams }: Props) {
  const { token } = params;
  const documentId = searchParams?.documentId?.trim();

  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-neutral-50 px-4 py-10">
      <section className="w-full max-w-lg overflow-hidden rounded-2xl border border-neutral-200 bg-white text-center shadow-sm">
        <div className="bg-neutral-950 px-6 py-8 text-white">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-2xl font-semibold">
            ✓
          </div>
          <h1 className="mt-4 text-2xl font-semibold">
            You are done signing
          </h1>
          <p className="mt-2 text-sm leading-6 text-white/70">
            Your signature has been recorded and the sender can continue the
            envelope workflow.
          </p>
        </div>
        <div className="p-6">
          <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-left">
            <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
              What happens next
            </p>
            <ol className="mt-3 space-y-2 text-sm text-neutral-700">
              <li>1. The sender is notified.</li>
              <li>2. Remaining signers complete their fields.</li>
              <li>3. Everyone receives the completed PDF when finished.</li>
            </ol>
          </div>
          <div className="mt-5 grid gap-2 sm:grid-cols-2">
            <a
              href="/"
              className="rounded-lg bg-neutral-950 px-4 py-3 text-sm font-semibold text-white hover:bg-neutral-800"
            >
              Go home
            </a>
            {documentId ? (
              <a
                href={`/document/${encodeURIComponent(documentId)}`}
                className="rounded-lg border border-blue-300 bg-blue-50 px-4 py-3 text-sm font-semibold text-blue-900 hover:bg-blue-100"
              >
                View document
              </a>
            ) : (
              <a
                href="/verify"
                className="rounded-lg border border-neutral-300 bg-white px-4 py-3 text-sm font-semibold text-neutral-900 hover:bg-neutral-50"
              >
                Verify document
              </a>
            )}
          </div>
          <p className="mt-5 font-mono text-xs text-neutral-400">
            Reference: {token.slice(0, 12)}...
          </p>
        </div>
      </section>
    </main>
  );
}
