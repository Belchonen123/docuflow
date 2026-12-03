"use client";

import { useCallback, useRef, useState } from "react";

const MAX_BYTES = 20 * 1024 * 1024;

type Props = {
  onFile: (file: File) => void;
};

function looksLikePdf(file: File): boolean {
  const name = file.name.trim().toLowerCase();
  return file.type === "application/pdf" || name.endsWith(".pdf");
}

export function UploadDropzone({ onFile }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const validateAndEmit = useCallback(
    (file: File) => {
      setError(null);
      if (!looksLikePdf(file)) {
        setError("Only PDF files are allowed.");
        return;
      }
      if (file.size > MAX_BYTES) {
        setError("File must be 20 MB or smaller.");
        return;
      }
      onFile(file);
    },
    [onFile],
  );

  const onInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) validateAndEmit(file);
    e.target.value = "";
  };

  const handleDrop = (e: React.DragEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) validateAndEmit(file);
  };

  return (
    <div className="w-full">
      <button
        type="button"
        onDragEnter={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDragActive(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDragActive(false);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onDrop={handleDrop}
        onClick={() => inputRef.current?.click()}
        className={`group flex w-full cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-4 py-10 text-center transition-colors focus-ring sm:px-6 sm:py-16 ${
          dragActive
            ? "border-brand-500 bg-brand-50"
            : "border-neutral-300 bg-white hover:border-neutral-400 hover:bg-neutral-50"
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,application/pdf"
          className="hidden"
          onChange={onInputChange}
        />
        <span
          className={`flex h-14 w-14 items-center justify-center rounded-lg transition-colors ${
            dragActive
              ? "bg-brand-600 text-white"
              : "bg-neutral-100 text-neutral-700 group-hover:bg-neutral-200"
          }`}
          aria-hidden
        >
          <svg className="h-7 w-7" viewBox="0 0 24 24" fill="none">
            <path
              d="M12 5v10m0-10 4 4m-4-4-4 4M5 19h14"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        <p className="mt-5 text-base font-semibold text-neutral-950">
          Drop your PDF here
        </p>
        <p className="mt-1 text-sm text-neutral-600">
          or click to browse from your computer
        </p>
        <p className="mt-4 rounded-full bg-neutral-100 px-3 py-1 text-xs font-medium text-neutral-600">
          PDF only - max 20 MB
        </p>
      </button>
      {error ? (
        <p className="mt-3 text-center text-sm font-medium text-red-600" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
