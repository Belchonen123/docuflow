import { DraftClient } from "./DraftClient";
import { Suspense } from "react";

export default function DraftPage() {
  return (
    <Suspense
      fallback={
        <div className="px-4 py-24 text-center text-sm text-neutral-500">
          Loading draft workspace...
        </div>
      }
    >
      <DraftClient />
    </Suspense>
  );
}
