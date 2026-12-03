import type { ActionCtx, MutationCtx, QueryCtx } from "../_generated/server";
import { creatorIdentityForConvex } from "./creatorIdentity";

type AuthenticatedCtx = QueryCtx | MutationCtx | ActionCtx;

/** Creator id for mutations/queries that scoped data by former “signed-in email”. */
export async function requireUserEmail(
  ctx: AuthenticatedCtx,
): Promise<string> {
  void ctx;
  return creatorIdentityForConvex();
}
