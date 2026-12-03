import { query } from "./_generated/server";
import { creatorIdentityForConvex } from "./lib/creatorIdentity";

/** Creator identity for shell / dashboard (no separate sign-in). */
export const viewer = query({
  args: {},
  handler: async () => {
    return {
      email: creatorIdentityForConvex(),
      name: undefined as string | undefined,
    };
  },
});
