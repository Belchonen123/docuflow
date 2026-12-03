import type { ToastApi } from "@/app/components/ToastProvider";

type ToastPick = Pick<ToastApi, "success" | "error">;

/**
 * Awaits a Convex mutation/action promise; shows {@link ToastApi.error} on failure
 * and optional {@link ToastApi.success} after success.
 */
export async function withToast<T>(
  promise: Promise<T>,
  toast: ToastPick,
  options?: { successMsg?: string },
): Promise<T> {
  try {
    const result = await promise;
    if (options?.successMsg) {
      toast.success(options.successMsg);
    }
    return result;
  } catch (e) {
    const msg =
      e instanceof Error
        ? (e.message ?? "Something went wrong")
        : "Something went wrong";
    toast.error(msg);
    throw e;
  }
}
