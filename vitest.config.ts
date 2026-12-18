import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["convex/**/*.test.ts", "tests/pdf/**/*.test.mjs"],
    server: { deps: { inline: ["convex-test"] } },
    passWithNoTests: true,
  },
});
