type Props = {
  params: { token: string };
};

export default function SigningDeclinedPage({ params }: Props) {
  return (
    <div className="mx-auto flex min-h-[80vh] max-w-lg flex-col justify-center px-4 py-16 text-center">
      <h1 className="text-2xl font-semibold text-neutral-900">
        You declined to sign
      </h1>
      <p className="mt-4 text-neutral-600">
        Your response has been recorded. The sender may follow up with you
        directly if needed.
      </p>
      <p className="mt-6 text-xs text-neutral-400">
        Reference: <span className="font-mono">{params.token.slice(0, 12)}…</span>
      </p>
    </div>
  );
}
