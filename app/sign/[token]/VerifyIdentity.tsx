"use client";

import { useToast } from "@/app/components/ToastProvider";
import { Button } from "@/app/components/ui/Button";
import { Input } from "@/app/components/ui/Input";
import { api } from "@/convex/_generated/api";
import { useMutation } from "convex/react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

const RESEND_COOLDOWN_SEC = 60;

type IvBundle = {
  needsVerification: boolean;
  locked: boolean;
  method: "none" | "sms" | "kba";
  attemptsRemaining: number;
  maskedPhone?: string;
  question?: string;
};

type Props = {
  token: string;
  documentTitle: string;
  creatorEmail: string;
  identityVerification: IvBundle;
};

const devBypassUi =
  typeof process !== "undefined" &&
  process.env.NEXT_PUBLIC_DEV_BYPASS_IDENTITY_VERIFICATION === "true";

export function VerifyIdentity({
  token,
  documentTitle,
  creatorEmail,
  identityVerification: iv,
}: Props) {
  const toast = useToast();
  const sendSms = useMutation(api.identityVerification.sendSmsCode);
  const verifySms = useMutation(api.identityVerification.verifySmsCode);
  const verifyKba = useMutation(api.identityVerification.verifyKbaAnswer);
  const devBypass = useMutation(api.identityVerification.devBypassVerification);

  const [smsBusy, setSmsBusy] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [digits, setDigits] = useState(["", "", "", "", "", ""]);
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  const [kbaAnswer, setKbaAnswer] = useState("");
  const [kbaBusy, setKbaBusy] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setInterval(() => {
      setCooldown((c) => (c <= 1 ? 0 : c - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [cooldown]);

  const mailtoHref = useMemo(() => {
    const subject = encodeURIComponent(`Signing: ${documentTitle}`);
    const body = encodeURIComponent(
      `Hi,\n\nI need help accessing my document "${documentTitle}".\n`,
    );
    return `mailto:${encodeURIComponent(creatorEmail)}?subject=${subject}&body=${body}`;
  }, [creatorEmail, documentTitle]);

  const handleSendSms = useCallback(async () => {
    setSmsBusy(true);
    try {
      await sendSms({ token });
      setCodeSent(true);
      setCooldown(RESEND_COOLDOWN_SEC);
      toast.success("Code sent.");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes("rate_limited")) {
        toast.error("Too many codes sent. Try again later.");
      } else if (msg.includes("sms_not_configured")) {
        toast.error("SMS is not configured.");
      } else if (msg.includes("locked")) {
        toast.error("Verification is locked.");
      } else {
        toast.error(msg || "Could not send code.");
      }
    } finally {
      setSmsBusy(false);
    }
  }, [sendSms, token, toast]);

  const smsBusyRef = useRef(false);

  const submitSmsDigits = useCallback(
    async (parts: string[]) => {
      const code = parts.join("");
      if (code.length !== 6 || smsBusyRef.current) return;
      smsBusyRef.current = true;
      try {
        const res = await verifySms({ token, code });
        if (res.status === "verified") {
          toast.success("Verified.");
          return;
        }
        if (res.status === "locked") {
          toast.error("Too many failed attempts.");
          return;
        }
        toast.error(
          `Incorrect code. ${res.remaining} attempt${res.remaining === 1 ? "" : "s"} remaining.`,
        );
        setDigits(["", "", "", "", "", ""]);
        inputRefs.current[0]?.focus();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Verification failed.");
      } finally {
        smsBusyRef.current = false;
      }
    },
    [token, toast, verifySms],
  );

  const handleDigitChange = (index: number, raw: string) => {
    const c = raw.replace(/\D/g, "").slice(-1);
    setDigits((prev) => {
      const next = [...prev];
      next[index] = c;
      const joined = next.join("");
      if (joined.length === 6) {
        queueMicrotask(() => void submitSmsDigits(next));
      }
      return next;
    });
    if (c && index < 5) {
      queueMicrotask(() => inputRefs.current[index + 1]?.focus());
    }
  };

  const onKbaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setKbaBusy(true);
    try {
      const res = await verifyKba({ token, answer: kbaAnswer });
      if (res.status === "verified") {
        toast.success("Verified.");
        return;
      }
      if (res.status === "locked") {
        toast.error("Too many failed attempts.");
        return;
      }
      toast.error(
        `Incorrect answer. ${res.remaining} attempt${res.remaining === 1 ? "" : "s"} remaining.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Verification failed.");
    } finally {
      setKbaBusy(false);
    }
  };

  const onBypass = async () => {
    try {
      await devBypass({ token });
      toast.success("Bypassed (dev).");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Bypass failed.");
    }
  };

  if (iv.locked) {
    return (
      <div className="mx-auto flex min-h-[100dvh] max-w-lg flex-col justify-center px-4 py-12">
        <h1 className="text-xl font-semibold text-neutral-900">
          Verification locked
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-neutral-600">
          Too many failed verification attempts. Contact the document sender to
          unlock signing for you.
        </p>
        <a
          href={mailtoHref}
          className="mt-6 inline-flex rounded-lg bg-blue-600 px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-blue-700"
        >
          Email document sender
        </a>
        <p className="mt-4 text-xs text-neutral-500">{creatorEmail}</p>
      </div>
    );
  }

  if (iv.method === "sms") {
    return (
      <div className="mx-auto flex min-h-[100dvh] max-w-md flex-col px-4 py-10">
        <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
          Verify identity
        </p>
        <h1 className="mt-1 text-xl font-semibold text-neutral-900">
          {documentTitle}
        </h1>
        <p className="mt-3 text-sm text-neutral-600">
          Enter the code we send to{" "}
          <span className="font-medium text-neutral-800">
            {iv.maskedPhone ?? "your phone"}
          </span>
          .
        </p>

        {devBypassUi ? (
          <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
            <p className="font-medium">Dev bypass active</p>
            <Button
              type="button"
              variant="secondary"
              className="mt-2"
              onClick={() => void onBypass()}
            >
              Bypass verification (dev only)
            </Button>
          </div>
        ) : null}

        <div className="mt-8 space-y-4">
          {!codeSent ? (
            <Button
              type="button"
              variant="primary"
              loading={smsBusy}
              onClick={() => void handleSendSms()}
            >
              Send code
            </Button>
          ) : (
            <>
              <p className="text-xs text-neutral-500">
                {cooldown > 0
                  ? `Resend in ${cooldown}s`
                  : (
                      <button
                        type="button"
                        className="font-medium text-blue-600 hover:underline"
                        onClick={() => void handleSendSms()}
                        disabled={smsBusy || cooldown > 0}
                      >
                        Resend code
                      </button>
                    )}
              </p>

              <div className="flex justify-center gap-2">
                {digits.map((d, i) => (
                  <input
                    key={i}
                    ref={(el) => {
                      inputRefs.current[i] = el;
                    }}
                    inputMode="numeric"
                    autoComplete={i === 0 ? "one-time-code" : "off"}
                    maxLength={1}
                    value={d}
                    onChange={(e) => handleDigitChange(i, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Backspace" && !d && i > 0) {
                        inputRefs.current[i - 1]?.focus();
                      }
                    }}
                    onPaste={(e) => {
                      const text = e.clipboardData.getData("text");
                      const only = text.replace(/\D/g, "").slice(0, 6);
                      if (only.length >= 6) {
                        e.preventDefault();
                        const parts = only.split("");
                        setDigits(parts);
                        queueMicrotask(() => void submitSmsDigits(parts));
                      }
                    }}
                    className="h-12 w-10 rounded-lg border border-neutral-300 text-center text-lg font-semibold outline-none focus:ring-2 focus:ring-blue-500"
                  />
                ))}
              </div>
              <p className="text-center text-xs text-neutral-500">
                {iv.attemptsRemaining} attempt
                {iv.attemptsRemaining === 1 ? "" : "s"} remaining
              </p>
            </>
          )}
        </div>
      </div>
    );
  }

  if (iv.method === "kba") {
    return (
      <div className="mx-auto flex min-h-[100dvh] max-w-md flex-col px-4 py-10">
        <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
          Verify identity
        </p>
        <h1 className="mt-1 text-xl font-semibold text-neutral-900">
          {documentTitle}
        </h1>

        {devBypassUi ? (
          <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
            <p className="font-medium">Dev bypass active</p>
            <Button
              type="button"
              variant="secondary"
              className="mt-2"
              onClick={() => void onBypass()}
            >
              Bypass verification (dev only)
            </Button>
          </div>
        ) : null}

        <form onSubmit={(e) => void onKbaSubmit(e)} className="mt-8 space-y-4">
          <p className="text-sm font-medium text-neutral-800">
            {iv.question ?? "Answer the security question"}
          </p>
          <Input
            label="Your answer"
            value={kbaAnswer}
            onChange={(e) => setKbaAnswer(e.target.value)}
            autoComplete="off"
          />
          <p className="text-xs text-neutral-500">
            {iv.attemptsRemaining} attempt
            {iv.attemptsRemaining === 1 ? "" : "s"} remaining
          </p>
          <Button type="submit" variant="primary" loading={kbaBusy}>
            Verify
          </Button>
        </form>
      </div>
    );
  }

  return null;
}
